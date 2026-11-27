// `run`, `preview`, `list`: apm.yml `scripts`. A script naming a `*.prompt.md` gets the prompt compiled first
// (`${input:name}` from `-p name=value`, defaults from frontmatter `input:`) into .apm/compiled/<name>.md. When the
// script starts with a runtime (claude, codex, copilot, gemini, llm) the compiled text is passed as the prompt
// argument; any other command gets the compiled file's path in place of the prompt's. `run <prompt>` without a script
// of that name runs the prompt on the active runtime.
import { $ } from "bun";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import { readLock } from "./lockfile.ts";
import { MODULES, readManifest } from "./manifest.ts";
import { discover, frontmatter, stem } from "./primitives.ts";
import { active, isRuntime, RUNTIMES, type RuntimeName } from "./runtime.ts";

export type Prepared =
  | {
      kind: "argv";
      argv: string[];
      env: Record<string, string>;
      compiled: Compiled[];
    }
  | {
      kind: "shell";
      command: string;
      env: Record<string, string>;
      compiled: Compiled[];
    };
export type Compiled = { source: string; path: string; content: string };

/** Split a command line into words (single/double quotes and backslash escapes). */
export function words(s: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q: string | undefined;
  let any = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (q) {
      if (c === q) q = undefined;
      else if (c === "\\" && q === '"' && i + 1 < s.length) cur += s[++i];
      else cur += c;
    } else if (c === "'" || c === '"') ((q = c), (any = true));
    else if (c === "\\" && i + 1 < s.length) cur += s[++i];
    else if (/\s/.test(c)) {
      if (cur || any) out.push(cur);
      cur = "";
      any = false;
    } else cur += c;
  }
  if (q) throw new Error(`unterminated ${q} in: ${s}`);
  if (cur || any) out.push(cur);
  return out;
}

/** Inputs a prompt declares: `input: [a, b]`, `input: {a: desc}`, or `[{name, default, required}]`. */
type Input = { name: string; default?: string; required: boolean };
function inputs(meta: Record<string, unknown>): Input[] {
  const raw = meta.input ?? meta.inputs;
  if (!raw) return [];
  if (Array.isArray(raw))
    return raw.flatMap((x): Input[] => {
      if (typeof x === "string") return [{ name: x, required: true }];
      if (x && typeof x === "object") {
        const o = x as Record<string, unknown>;
        if (typeof o.name === "string")
          return [
            {
              name: o.name,
              default: o.default === undefined ? undefined : String(o.default),
              required: o.required !== false && o.default === undefined,
            },
          ];
        return Object.keys(o).map((name) => ({ name, required: true }));
      }
      return [];
    });
  if (typeof raw === "object")
    return Object.entries(raw).map(([name, v]) => {
      const d =
        v && typeof v === "object"
          ? (v as Record<string, unknown>).default
          : undefined;
      return {
        name,
        default: d === undefined ? undefined : String(d),
        required: d === undefined,
      };
    });
  return [];
}

export async function compilePrompt(
  root: string,
  path: string,
  params: Record<string, string>,
): Promise<Compiled> {
  const { meta, body } = frontmatter(await Bun.file(path).text());
  const values: Record<string, string> = {};
  const missing: string[] = [];
  for (const i of inputs(meta)) {
    if (params[i.name] !== undefined) values[i.name] = params[i.name]!;
    else if (i.default !== undefined) values[i.name] = i.default;
    else if (i.required) missing.push(i.name);
  }
  for (const [k, v] of Object.entries(params)) values[k] ??= v;
  const content = body.replace(
    /\$\{input:([A-Za-z0-9_.-]+)\}/g,
    (all, n: string) => {
      if (values[n] !== undefined) return values[n]!;
      if (!missing.includes(n)) missing.push(n);
      return all;
    },
  );
  if (missing.length)
    throw new Error(
      `${relative(root, path)}: missing parameter(s) ${missing.join(", ")} (pass -p name=value)`,
    );
  const out = join(root, ".apm", "compiled", `${stem(path)}.md`);
  await mkdir(join(root, ".apm", "compiled"), { recursive: true });
  await Bun.write(out, content.trimStart());
  return { source: path, path: out, content: content.trimStart() };
}

/** A prompt by path (relative to the project) or name, in the project's .apm/ or an installed package. */
export async function findPrompt(
  root: string,
  ref: string,
): Promise<string | undefined> {
  const direct = resolve(root, ref);
  if (existsSync(direct) && ref.endsWith(".md")) return direct;
  const name = stem(basename(ref));
  const dirs = [
    root,
    ...((await readLock(root))?.dependencies ?? []).map((d) =>
      join(root, MODULES, d.install_path),
    ),
  ];
  for (const d of dirs) {
    if (!existsSync(d)) continue;
    const hit = (await discover(d, { apmOnly: d === root })).find(
      (p) => p.kind === "prompt" && p.name === name,
    );
    if (hit) return hit.path;
  }
}

const ENV = /^[A-Za-z_][A-Za-z0-9_]*=/;
const PROMPT =
  /(?:^|\s)(?:"([^"]+\.prompt\.md)"|'([^']+\.prompt\.md)'|(\S+\.prompt\.md))(?=\s|$)/g;

/** What a script command becomes after compiling the prompts it names. */
export async function prepare(
  root: string,
  command: string,
  params: Record<string, string>,
): Promise<Prepared> {
  const refs = [...command.matchAll(PROMPT)].map((m) => m[1] ?? m[2] ?? m[3]!);
  const compiled: Compiled[] = [];
  for (const r of refs) {
    const path = await findPrompt(root, r);
    if (!path) throw new Error(`${r}: no such prompt`);
    compiled.push(await compilePrompt(root, path, params));
  }
  const w = words(command);
  const env: Record<string, string> = {};
  while (w.length && ENV.test(w[0]!)) {
    const [k, ...v] = w.shift()!.split("=");
    env[k!] = v.join("=");
  }
  if (refs.length === 1 && w.length && isRuntime(w[0]!)) {
    const i = w.findIndex((x) => x === refs[0]);
    if (i > 0) {
      const args = [...w.slice(1, i), ...w.slice(i + 1)];
      return {
        kind: "argv",
        argv: RUNTIMES[w[0] as RuntimeName].argv(args, compiled[0]!.content),
        env,
        compiled,
      };
    }
  }
  let shell = command;
  refs.forEach(
    (r, n) =>
      (shell = shell.replace(
        r,
        relative(root, compiled[n]!.path).replaceAll("\\", "/"),
      )),
  );
  return { kind: "shell", command: shell, env: {}, compiled };
}

/** The script `name` (default `start`), or the prompt `name` on the active runtime. */
export async function resolveScript(
  root: string,
  name: string | undefined,
  params: Record<string, string>,
): Promise<{ name: string; command: string; prepared: Prepared }> {
  const m = await readManifest(root);
  const scripts = m?.scripts ?? {};
  const n = name ?? "start";
  if (scripts[n] !== undefined)
    return {
      name: n,
      command: scripts[n]!,
      prepared: await prepare(root, scripts[n]!, params),
    };
  const prompt = await findPrompt(root, n);
  if (prompt) {
    const rt = active();
    if (!rt)
      throw new Error(
        "no agent runtime installed (agentkit apm runtime setup claude)",
      );
    const c = await compilePrompt(root, prompt, params);
    return {
      name: n,
      command: `${rt} ${relative(root, prompt)}`,
      prepared: {
        kind: "argv",
        argv: RUNTIMES[rt].argv([], c.content),
        env: {},
        compiled: [c],
      },
    };
  }
  const have = Object.keys(scripts);
  throw new Error(
    `no script ${n}${have.length ? ` (scripts: ${have.join(", ")})` : " (apm.yml has no scripts)"}`,
  );
}

export async function execute(root: string, p: Prepared): Promise<number> {
  if (p.kind === "argv") {
    const bin = Bun.which(p.argv[0]!);
    if (!bin)
      throw new Error(
        `${p.argv[0]} is not installed (agentkit apm runtime setup ${p.argv[0]})`,
      );
    return Bun.spawn([bin, ...p.argv.slice(1)], {
      cwd: root,
      env: { ...process.env, ...p.env },
      stdio: ["inherit", "inherit", "inherit"],
    }).exited;
  }
  const r = await $`${{ raw: p.command }}`
    .cwd(root)
    .env({ ...process.env, ...p.env } as Record<string, string>)
    .nothrow();
  return r.exitCode;
}

/** `-p name=value` list → map. */
export function params(list: string[]): Record<string, string> {
  return Object.fromEntries(
    list.map((s) => {
      const i = s.indexOf("=");
      if (i < 1) throw new Error(`-p ${s}: expected name=value`);
      return [s.slice(0, i), s.slice(i + 1)];
    }),
  );
}
