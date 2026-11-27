// A package's primitives: what an installed (or local) package ships, found by layout. APM layout (.apm/<kind>/…),
// a skill package (root SKILL.md), skill collections and Claude plugins (skills/<n>/SKILL.md, agents/, commands/,
// hooks/hooks.json, .mcp.json, .claude-plugin/plugin.json), or one primitive file.
import { Glob } from "bun";
import { existsSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";

export type Kind =
  | "instruction"
  | "agent"
  | "prompt"
  | "skill"
  | "context"
  | "chatmode"
  | "command"
  | "hook";

export type Primitive = {
  kind: Kind;
  /** Name the harness sees: skill directory, agent/command file stem. */
  name: string;
  /** Absolute path: the file, or the skill directory. */
  path: string;
  /** Frontmatter (empty when none). */
  meta: Record<string, unknown>;
};

const FRONT = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
/** Split `---` YAML frontmatter from a markdown body (malformed frontmatter reads as none). */
export function frontmatter(text: string): {
  meta: Record<string, unknown>;
  body: string;
} {
  const m = FRONT.exec(text);
  if (!m) return { meta: {}, body: text };
  try {
    const meta = Bun.YAML.parse(m[1]!);
    return {
      meta:
        meta && typeof meta === "object" && !Array.isArray(meta)
          ? (meta as Record<string, unknown>)
          : {},
      body: m[2]!,
    };
  } catch {
    return { meta: {}, body: text };
  }
}

export function withFrontmatter(
  meta: Record<string, unknown>,
  body: string,
): string {
  const keys = Object.entries(meta).filter(([, v]) => v !== undefined);
  if (!keys.length) return body;
  return `---\n${Bun.YAML.stringify(Object.fromEntries(keys), null, 2).trimEnd()}\n---\n\n${body.trimStart()}`;
}

/** `foo.agent.md` → `foo`, `bar.md` → `bar`. */
export const stem = (file: string) =>
  basename(file).replace(
    /(\.(agent|prompt|instructions|chatmode|context))?\.(md|mdc)$/,
    "",
  );

const SUFFIX: [RegExp, Kind][] = [
  [/\.instructions\.md$/, "instruction"],
  [/\.agent\.md$/, "agent"],
  [/\.prompt\.md$/, "prompt"],
  [/\.chatmode\.md$/, "chatmode"],
  [/\.context\.md$/, "context"],
];
export const kindOf = (file: string): Kind | undefined =>
  SUFFIX.find(([re]) => re.test(file))?.[1];

async function scan(dir: string, pattern: string): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for await (const rel of new Glob(pattern).scan({
    cwd: dir,
    dot: true,
    onlyFiles: true,
  }))
    out.push(rel);
  return out.sort();
}

async function read(path: string): Promise<Record<string, unknown>> {
  return frontmatter(await Bun.file(path).text()).meta;
}

async function skillsIn(dir: string, out: Primitive[]) {
  for (const rel of await scan(dir, "*/SKILL.md")) {
    const path = join(dir, rel.split("/")[0]!);
    out.push({
      kind: "skill",
      name: basename(path),
      path,
      meta: await read(join(path, "SKILL.md")),
    });
  }
}

async function filesIn(
  dir: string,
  pattern: string,
  kind: Kind | ((rel: string) => Kind | undefined),
  out: Primitive[],
) {
  for (const rel of await scan(dir, pattern)) {
    const k = typeof kind === "function" ? kind(rel) : kind;
    if (!k) continue;
    const path = join(dir, rel);
    out.push({
      kind: k,
      name: k === "hook" ? basename(rel, ".json") : stem(rel),
      path,
      meta: k === "hook" ? {} : await read(path),
    });
  }
}

/** Every primitive `dir` ships (`apmOnly`: only its .apm/ tree, for a project's own content). `dir` may be one file. */
export async function discover(
  dir: string,
  o: { apmOnly?: boolean } = {},
): Promise<Primitive[]> {
  const out: Primitive[] = [];
  if (existsSync(dir) && statSync(dir).isFile()) {
    const k = kindOf(dir);
    if (k)
      out.push({ kind: k, name: stem(dir), path: dir, meta: await read(dir) });
    return out;
  }
  // APM layout
  const apm = join(dir, ".apm");
  await filesIn(
    join(apm, "instructions"),
    "**/*.md",
    (r) => kindOf(r) ?? "instruction",
    out,
  );
  await filesIn(join(apm, "agents"), "**/*.md", "agent", out);
  await filesIn(join(apm, "prompts"), "**/*.md", "prompt", out);
  await filesIn(join(apm, "chatmodes"), "**/*.md", "chatmode", out);
  await filesIn(join(apm, "context"), "**/*.md", "context", out);
  await filesIn(join(apm, "commands"), "**/*.md", "command", out);
  await filesIn(join(apm, "hooks"), "*.json", "hook", out);
  await skillsIn(join(apm, "skills"), out);
  if (o.apmOnly) return out;
  // skill package: the directory is the skill
  if (existsSync(join(dir, "SKILL.md"))) {
    const meta = await read(join(dir, "SKILL.md"));
    out.push({
      kind: "skill",
      name: String(meta.name ?? basename(dir)),
      path: dir,
      meta,
    });
  }
  // skill collections and Claude plugins
  await skillsIn(join(dir, "skills"), out);
  await filesIn(join(dir, "agents"), "*.md", "agent", out);
  await filesIn(join(dir, "commands"), "*.md", "command", out);
  if (existsSync(join(dir, "hooks/hooks.json")))
    out.push({
      kind: "hook",
      name: basename(dir),
      path: join(dir, "hooks/hooks.json"),
      meta: {},
    });
  // the same primitive found twice (a skill package that also lists .apm/skills/<self>) is one
  const seen = new Set<string>();
  return out.filter((p) => {
    const k = `${p.kind}:${p.name}`;
    return !seen.has(k) && (seen.add(k), true);
  });
}

/** Files a primitive consists of, relative to its own root (a skill's whole directory, minus apm/package metadata). */
export async function files(p: Primitive): Promise<string[]> {
  if (p.kind !== "skill") return [basename(p.path)];
  const all = await scan(p.path, "**/*");
  const nested = new Set(
    (await scan(p.path, "**/SKILL.md"))
      .filter((r) => r !== "SKILL.md")
      .map((r) => r.slice(0, -"/SKILL.md".length)),
  );
  // a package root that is also a skill: its plugin-layout dirs are primitives of their own
  const pkgRoot = existsSync(join(p.path, "apm.yml"));
  return all.filter(
    (r) =>
      !/^(apm\.yml|apm\.lock\.yaml|\.apm\/|apm_modules\/|\.git\/|node_modules\/|\.claude-plugin\/|plugin\.json$)/.test(
        r,
      ) &&
      !(pkgRoot && /^(skills|agents|commands|hooks)\//.test(r)) &&
      // a skill package's own .apm/skills/* and skills/* are their own primitives
      ![...nested].some((n) => r.startsWith(`${n}/`)),
  );
}

/** The package's MCP servers (Claude plugin `.mcp.json`). */
export async function pluginMcp(dir: string): Promise<Record<string, unknown>> {
  const f = Bun.file(join(dir, ".mcp.json"));
  if (!(await f.exists())) return {};
  const j = (await f.json()) as { mcpServers?: Record<string, unknown> };
  return j.mcpServers ?? {};
}

export const rel = (root: string, p: string) =>
  relative(root, p).replaceAll("\\", "/");
export const isFile = (p: string) => existsSync(p) && statSync(p).isFile();
