// Deploy primitives into target harness directories, returning every path written (relative to the root, a skill
// directory once with a trailing `/`). Files apm did not write are never overwritten without `force`.
import { existsSync, readdirSync, rmdirSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  files,
  frontmatter,
  withFrontmatter,
  type Primitive,
} from "./primitives.ts";
import { TARGETS, type Target, type TargetName } from "./targets.ts";

export type DeployOptions = {
  root: string;
  targets: TargetName[];
  /** Paths apm owns (from the previous lock): overwritten freely. */
  owned: Set<string>;
  /** Paths already claimed in this run by a higher-priority package (local content first). */
  claimed: Map<string, string>;
  owner: string;
  force?: boolean;
  dryRun?: boolean;
  /** Skill subset (`skills:` on the dependency); `*` or undefined = all. */
  skills?: string[];
  /** Package type: `instructions` deploys no skills; `skill` no instructions; `prompts` only prompts. */
  type?: string;
  warn: (msg: string) => void;
};

const applyTo = (meta: Record<string, unknown>) =>
  meta.applyTo === undefined
    ? undefined
    : String(meta.applyTo)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

/** The files one primitive becomes for one target: relative path → bytes, or a directory copy. */
async function render(
  p: Primitive,
  t: TargetName,
): Promise<{ path: string; data?: string; dir?: string } | undefined> {
  const tgt: Target = TARGETS[t];
  switch (p.kind) {
    case "skill":
      return tgt.skills
        ? { path: `${tgt.skills}/${p.name}/`, dir: p.path }
        : undefined;
    case "agent": {
      if (!tgt.agents) return;
      const { meta, body } = frontmatter(await Bun.file(p.path).text());
      const out =
        t === "claude" || t === "opencode" || t === "cursor"
          ? { name: p.name, ...meta, description: meta.description ?? p.name }
          : meta;
      return {
        path: `${tgt.agents.dir}/${p.name}${tgt.agents.ext}`,
        data: withFrontmatter(out, body),
      };
    }
    case "prompt":
    case "command": {
      if (!tgt.commands) return;
      return {
        path: `${tgt.commands.dir}/${p.name}${tgt.commands.ext}`,
        data: await Bun.file(p.path).text(),
      };
    }
    case "instruction": {
      if (!tgt.instructions) return; // compiled into the target's context file instead (`compile`)
      const { meta, body } = frontmatter(await Bun.file(p.path).text());
      const globs = applyTo(meta);
      const out =
        t === "claude"
          ? {
              description: meta.description,
              paths:
                globs && !globs.includes("**") && !globs.includes("**/*")
                  ? globs
                  : undefined,
            }
          : t === "cursor"
            ? {
                description: meta.description,
                globs: globs?.join(","),
                alwaysApply:
                  !globs || globs.includes("**") || globs.includes("**/*"),
              }
            : meta;
      return {
        path: `${tgt.instructions.dir}/${p.name}${tgt.instructions.ext}`,
        data: withFrontmatter(out, body),
      };
    }
    case "chatmode":
      return t === "copilot"
        ? {
            path: `.github/chatmodes/${p.name}.chatmode.md`,
            data: await Bun.file(p.path).text(),
          }
        : undefined;
    default:
      return; // context → compile; hooks → hooks.ts
  }
}

function wanted(p: Primitive, o: DeployOptions): boolean {
  if (
    p.kind === "skill" &&
    o.skills &&
    !o.skills.includes("*") &&
    !o.skills.includes(p.name)
  )
    return false;
  if (o.type === "instructions")
    return p.kind === "instruction" || p.kind === "context";
  if (o.type === "skill") return p.kind === "skill" || p.kind === "agent";
  if (o.type === "prompts") return p.kind === "prompt" || p.kind === "command";
  return true;
}

export async function deploy(
  prims: Primitive[],
  o: DeployOptions,
): Promise<string[]> {
  const written: string[] = [];
  for (const p of prims) {
    if (!wanted(p, o)) continue;
    for (const t of o.targets) {
      const r = await render(p, t);
      if (!r) continue;
      const prev = o.claimed.get(r.path);
      if (prev && prev !== o.owner) {
        o.warn(`${r.path}: kept ${prev}'s copy; ${o.owner} ships one too`);
        continue;
      }
      const abs = join(o.root, r.path);
      if (existsSync(abs) && !o.owned.has(r.path) && !prev && !o.force) {
        o.warn(
          `${r.path}: exists and apm did not write it; skipped (--force overwrites)`,
        );
        continue;
      }
      o.claimed.set(r.path, o.owner);
      written.push(r.path);
      if (o.dryRun) continue;
      if (r.dir) {
        await rm(abs, { recursive: true, force: true });
        for (const f of await files(p)) {
          await mkdir(dirname(join(abs, f)), { recursive: true });
          await Bun.write(join(abs, f), Bun.file(join(r.dir, f)));
        }
      } else {
        await mkdir(dirname(abs), { recursive: true });
        await Bun.write(abs, r.data!);
      }
    }
  }
  return written;
}

/** Remove deployed paths (files, or skill directories ending in `/`) and the empty directories they leave. */
export async function undeploy(
  root: string,
  paths: Iterable<string>,
  dryRun = false,
): Promise<string[]> {
  const removed: string[] = [];
  for (const rel of paths) {
    const abs = join(root, rel);
    if (!existsSync(abs)) continue;
    removed.push(rel);
    if (dryRun) continue;
    await rm(abs, { recursive: true, force: true });
    // prune empty parents up to the root
    for (
      let d = dirname(abs.replace(/\/$/, ""));
      d.startsWith(root) && d !== root;
      d = dirname(d)
    ) {
      try {
        if (readdirSync(d).length) break;
        rmdirSync(d);
      } catch {
        break;
      }
    }
  }
  return removed;
}
