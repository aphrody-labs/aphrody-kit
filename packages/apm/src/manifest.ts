// apm.yml: read, validate and write the manifest. Unknown top-level keys are kept as they are on rewrite.
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parseDep, type Dep, display, same } from "./ref.ts";
import { TARGETS, type TargetName } from "./targets.ts";

export const MANIFEST = "apm.yml";
export const LOCKFILE = "apm.lock.yaml";
export const MODULES = "apm_modules";

export type McpDecl =
  | string
  | {
      name: string;
      registry?: boolean | string;
      transport?: "stdio" | "sse" | "http" | "streamable-http";
      command?: string;
      args?: string[];
      env?: Record<string, string>;
      url?: string;
      headers?: Record<string, string>;
      version?: string;
      package?: string;
      tools?: string[];
      targets?: string[];
    };

export type Deps = {
  apm?: (string | Record<string, unknown>)[];
  mcp?: McpDecl[];
};

export type Manifest = {
  name: string;
  version: string;
  description?: string;
  author?: string;
  license?: string;
  type?: "instructions" | "skill" | "hybrid" | "prompts";
  targets?: string[];
  target?: string | string[];
  default_host?: string;
  scripts?: Record<string, string>;
  dependencies?: Deps;
  devDependencies?: Deps;
  compilation?: {
    strategy?: "distributed" | "single-file";
    output?: string;
    chatmode?: string;
    resolve_links?: boolean;
    source_attribution?: boolean;
  };
  executables?: { allow?: string[]; deny?: string[] };
  lifecycle?: Record<string, string | string[]>;
  marketplace?: MarketplaceBlock;
  /** Package registries `publish` uploads to (experimental `registries` flag). */
  registries?: Record<string, string | { url: string }>;
  [k: string]: unknown;
};

export type MarketplaceBlock = {
  name?: string;
  description?: string;
  version?: string;
  owner: { name: string; email?: string; url?: string };
  versioning?: { strategy?: "lockstep" | "tag_pattern" | "per_package" };
  build?: { tagPattern?: string };
  metadata?: Record<string, unknown>;
  /** Extra outputs: `claude` (.claude-plugin/marketplace.json) and `copilot` (.github/plugin/marketplace.json). */
  outputs?: Record<string, { path?: string } | null>;
  pluginRoot?: string;
  packages?: MarketplacePackage[];
};
export type MarketplacePackage = {
  name: string;
  description?: string;
  source: string;
  version?: string;
  ref?: string;
  subdir?: string;
  tag_pattern?: string;
  include_prerelease?: boolean;
  [k: string]: unknown;
};

export class ManifestError extends Error {}

const TYPES = new Set(["instructions", "skill", "hybrid", "prompts"]);

/** The targets a manifest names (`targets:` wins over legacy `target:`), or undefined to auto-detect. */
export function manifestTargets(
  m: Pick<Manifest, "targets" | "target">,
): TargetName[] | undefined {
  const raw = m.targets ?? m.target;
  if (raw === undefined || raw === null) return undefined;
  const list = [raw]
    .flat()
    .flatMap((t) => String(t).split(","))
    .map((t) => t.trim())
    .filter(Boolean);
  if (!list.length)
    throw new ManifestError("targets: empty; remove the field to auto-detect");
  if (list.includes("all")) {
    if (list.length > 1) throw new ManifestError("targets: use `all` alone");
    return Object.keys(TARGETS) as TargetName[];
  }
  for (const t of list)
    if (!(t in TARGETS))
      throw new ManifestError(
        `targets: unknown target ${t} (expected ${Object.keys(TARGETS).join(", ")} or all)`,
      );
  return [...new Set(list)] as TargetName[];
}

export function validate(m: unknown, where = MANIFEST): Manifest {
  if (!m || typeof m !== "object" || Array.isArray(m))
    throw new ManifestError(`${where}: expected a mapping`);
  const o = m as Manifest;
  if (typeof o.name !== "string" || !o.name.trim())
    throw new ManifestError(`${where}: name is required`);
  if (o.version === undefined || o.version === null)
    throw new ManifestError(`${where}: version is required`);
  o.version = String(o.version);
  if (o.type !== undefined && !TYPES.has(o.type))
    throw new ManifestError(
      `${where}: type ${o.type} is not one of ${[...TYPES].join("|")}`,
    );
  manifestTargets(o);
  for (const section of ["dependencies", "devDependencies"] as const) {
    const d = o[section];
    if (d === undefined || d === null) continue;
    if (typeof d !== "object" || Array.isArray(d))
      throw new ManifestError(`${where}: ${section} must be a mapping`);
    for (const k of ["apm", "mcp"] as const)
      if (d[k] !== undefined && d[k] !== null && !Array.isArray(d[k]))
        throw new ManifestError(`${where}: ${section}.${k} must be a list`);
  }
  if (
    o.scripts !== undefined &&
    (typeof o.scripts !== "object" || Array.isArray(o.scripts))
  )
    throw new ManifestError(`${where}: scripts must be a mapping`);
  return o;
}

export async function readManifest(dir: string): Promise<Manifest | undefined> {
  const f = Bun.file(join(dir, MANIFEST));
  if (!(await f.exists())) return undefined;
  let data: unknown;
  try {
    data = Bun.YAML.parse(await f.text());
  } catch (e) {
    throw new ManifestError(`${join(dir, MANIFEST)}: ${(e as Error).message}`);
  }
  return validate(data, join(dir, MANIFEST));
}

export async function requireManifest(dir: string): Promise<Manifest> {
  const m = await readManifest(dir);
  if (!m)
    throw new ManifestError(
      `no ${MANIFEST} in ${dir} (run \`agentkit apm init\`)`,
    );
  return m;
}

const ORDER = [
  "name",
  "version",
  "description",
  "author",
  "license",
  "type",
  "targets",
  "target",
  "default_host",
  "scripts",
  "dependencies",
  "devDependencies",
  "compilation",
  "executables",
  "lifecycle",
  "marketplace",
  "registries",
];

export function stringify(m: Manifest): string {
  const out: Record<string, unknown> = {};
  for (const k of ORDER) if (m[k] !== undefined) out[k] = m[k];
  for (const k of Object.keys(m))
    if (!(k in out) && m[k] !== undefined) out[k] = m[k];
  return `${Bun.YAML.stringify(out, null, 2).trimEnd()}\n`;
}

export async function writeManifest(dir: string, m: Manifest) {
  const path = join(dir, MANIFEST);
  const text = stringify(validate(m, path));
  const f = Bun.file(path);
  if ((await f.exists()) && (await f.text()) === text) return false;
  await Bun.write(path, text);
  return true;
}

/** The declared APM dependencies (dev ones too unless `prod`), parsed with `dir` as the local-path anchor. */
export function deps(
  m: Manifest,
  dir: string,
  o: { dev?: boolean; prod?: boolean } = {},
): (Dep & { dev?: boolean })[] {
  const pick = (d: Deps | undefined, dev: boolean) =>
    (d?.apm ?? []).map((decl) =>
      Object.assign(parseDep(decl, dir), dev ? { dev: true } : {}),
    );
  return [
    ...(o.dev ? [] : pick(m.dependencies, false)),
    ...(o.prod ? [] : pick(m.devDependencies, true)),
  ];
}

/** Add or replace a declaration (same identity ⇒ replaced in place). Returns false when nothing changed. */
export function addDep(m: Manifest, d: Dep, dev = false): boolean {
  const section = dev ? "devDependencies" : "dependencies";
  const block = (m[section] ??= {});
  const list = (block.apm ??= []);
  const decl = typeof d.decl === "string" ? display(d) : d.decl;
  const i = list.findIndex((x) => {
    try {
      return same(parseDep(x), d);
    } catch {
      return false;
    }
  });
  if (i >= 0) {
    if (JSON.stringify(list[i]) === JSON.stringify(decl)) return false;
    list[i] = decl;
    return true;
  }
  list.push(decl);
  return true;
}

/** Remove declarations matching `pred` from both sections. Returns the removed ones. */
export function removeDeps(
  m: Manifest,
  dir: string,
  pred: (d: Dep) => boolean,
): Dep[] {
  const removed: Dep[] = [];
  for (const section of ["dependencies", "devDependencies"] as const) {
    const list = m[section]?.apm;
    if (!list) continue;
    m[section]!.apm = list.filter((x) => {
      const d = parseDep(x, dir);
      if (!pred(d)) return true;
      removed.push(d);
      return false;
    });
  }
  return removed;
}

export const mcpName = (d: McpDecl) => (typeof d === "string" ? d : d.name);

/** The nearest directory at or above `from` that holds an apm.yml (else `from`). */
export function projectRoot(from = process.cwd()): string {
  for (let d = from; ; d = dirname(d)) {
    if (existsSync(join(d, MANIFEST))) return d;
    if (dirname(d) === d) return from;
  }
}

/** A valid package name derived from a directory. */
export const nameOf = (dir: string) =>
  basename(dir).replace(/[^A-Za-z0-9._-]+/g, "-") || "my-project";
