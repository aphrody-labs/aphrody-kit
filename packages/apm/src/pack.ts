// Distribution: `pack` builds a Claude Code plugin (default), a portable Agent Plugin, or a legacy apm bundle from
// apm.yml, plus marketplace.json when apm.yml has a `marketplace:` block, all through packages/plugin's generator;
// `bundleDep` turns a packed bundle back into something `install` deploys; `unpack` deploys a legacy apm bundle;
// `publish` uploads a flat archive to a REST registry (experimental).
import { Glob } from "bun";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import {
  pluginManifest,
  pluginTree,
  writeMarketplace,
  writeTree,
} from "../../plugin/src/marketplace.ts";
import { block, buildCatalog, checkVersions, outputs } from "./authoring.ts";
import { deploy } from "./deploy.ts";
import { readLock } from "./lockfile.ts";
import {
  LOCKFILE,
  MANIFEST,
  MODULES,
  requireManifest,
  type Manifest,
} from "./manifest.ts";
import { fromDecl, isSelfDefined, serverKey } from "./mcp.ts";
import { discover, isFile, type Primitive } from "./primitives.ts";
import { flag, get, stored } from "./store.ts";
import { resolveTargets, type TargetName } from "./targets.ts";

export const AGENT_PLUGIN_SCHEMA =
  "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json";
export const AGENT_MCP_SCHEMA =
  "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json";
export type Format = "plugin" | "agent-plugin" | "apm";

export function parseFormat(f?: string): Format {
  if (!f || ["plugin", "claude", "claude-plugin"].includes(f)) return "plugin";
  if (f === "agent-plugin" || f === "apm") return f;
  throw new Error(
    `--format ${f}: expected plugin, claude, claude-plugin, agent-plugin or apm`,
  );
}

export type PackOptions = {
  out?: string;
  format?: Format;
  archive?: boolean;
  dryRun?: boolean;
  marketplaceOnly?: boolean;
  checkVersions?: boolean;
  offline?: boolean;
  includePrerelease?: boolean;
};

export type PackResult = {
  bundle?: string;
  archive?: string;
  files: string[];
  marketplace: string[];
  skipped: string[];
  warnings: string[];
};

/** True when apm.yml asks for a bundle: a `dependencies:` mapping, even an empty one. */
export const wantsBundle = (m: Manifest) =>
  m.dependencies !== undefined &&
  m.dependencies !== null &&
  typeof m.dependencies === "object";

/** What the package ships: its own primitives, then its installed (non-dev) dependencies'. */
async function contents(root: string): Promise<Primitive[]> {
  const prims = await discover(root);
  for (const d of (await readLock(root))?.dependencies ?? []) {
    if (d.dev) continue;
    const dir = join(root, MODULES, d.install_path);
    if (!existsSync(dir))
      throw new Error(
        `${d.key} is locked but not installed (agentkit apm install)`,
      );
    const want =
      d.skills && !d.skills.includes("*") ? new Set(d.skills) : undefined;
    prims.push(
      ...(await discover(dir)).filter(
        (p) => p.kind !== "skill" || !want || want.has(p.name),
      ),
    );
  }
  return prims;
}

/** The project's self-defined MCP servers (registry servers are the consumer's to resolve). */
function mcpServers(m: Manifest, warnings: string[]) {
  const servers: Record<string, unknown> = {};
  for (const d of m.dependencies?.mcp ?? []) {
    if (!isSelfDefined(d)) {
      warnings.push(
        `mcp ${serverKey(d)}: registry server not bundled (consumers add it with agentkit apm install --mcp ${typeof d === "string" ? d : d.name})`,
      );
      continue;
    }
    const s = fromDecl(d as Exclude<typeof d, string>);
    servers[serverKey(d)] =
      s.type === "stdio"
        ? {
            command: s.command,
            args: s.args,
            ...(Object.keys(s.env).length && { env: s.env }),
          }
        : {
            type: s.type,
            url: s.url,
            ...(Object.keys(s.headers).length && { headers: s.headers }),
          };
  }
  return servers;
}

/** Files of a legacy apm bundle: manifest, lock, .apm/ and the docs next to them. */
async function apmFiles(root: string): Promise<Map<string, Uint8Array>> {
  const tree = new Map<string, Uint8Array>();
  for (const f of [MANIFEST, LOCKFILE, "README.md", "CHANGELOG.md"])
    if (existsSync(join(root, f)))
      tree.set(f, await Bun.file(join(root, f)).bytes());
  for (const f of readdirSync(root))
    if (/^(LICENSE|COPYING|NOTICE)/.test(f) && isFile(join(root, f)))
      tree.set(f, await Bun.file(join(root, f)).bytes());
  if (existsSync(join(root, ".apm")))
    for await (const rel of new Glob("**/*").scan({
      cwd: join(root, ".apm"),
      dot: true,
      onlyFiles: true,
    }))
      tree.set(
        `.apm/${rel.replaceAll("\\", "/")}`,
        await Bun.file(join(root, ".apm", rel)).bytes(),
      );
  return tree;
}

/** The bundle tree for `format`. */
export async function bundleTree(
  root: string,
  m: Manifest,
  format: Format,
  warnings: string[],
) {
  if (format === "apm")
    return { tree: await apmFiles(root), skipped: [] as string[] };
  const { tree, skipped } = await pluginTree(await contents(root), {
    mcpServers: format === "plugin" ? mcpServers(m, warnings) : undefined,
  });
  const meta = {
    name: m.name,
    version: m.version,
    description: m.description,
    author: m.author ? { name: m.author } : undefined,
    license: m.license,
  };
  if (format === "plugin")
    tree.set(".claude-plugin/plugin.json", pluginManifest(meta));
  else {
    const extra = [...tree.keys()].filter(
      (k) => !k.startsWith("skills/") && k !== ".mcp.json",
    );
    if (extra.length)
      throw new Error(
        `--format agent-plugin carries skills and MCP only; this package also has ${extra.join(", ")}`,
      );
    tree.delete(".mcp.json");
    tree.set(
      "plugin.json",
      `${JSON.stringify({ $schema: AGENT_PLUGIN_SCHEMA, ...JSON.parse(pluginManifest(meta)) }, null, 2)}\n`,
    );
    tree.set(
      "mcp.json",
      `${JSON.stringify({ $schema: AGENT_MCP_SCHEMA, mcpServers: mcpServers(m, warnings) }, null, 2)}\n`,
    );
  }
  return { tree, skipped: skipped.map((s) => `${s.kind} ${s.name}: ${s.why}`) };
}

export async function pack(
  root: string,
  o: PackOptions = {},
): Promise<PackResult> {
  const m = await requireManifest(root);
  const r: PackResult = {
    files: [],
    marketplace: [],
    skipped: [],
    warnings: [],
  };
  const b = block(m);
  if (!b && !wantsBundle(m))
    throw new Error(
      "nothing to pack: add `dependencies: {}` (a bundle) or a `marketplace:` block (agentkit apm marketplace init)",
    );
  if (o.checkVersions) {
    const problems = await checkVersions(m, root);
    if (problems.length)
      throw new Error(
        `version gate (${b?.versioning?.strategy}):\n  ${problems.join("\n  ")}`,
      );
  }
  if (wantsBundle(m) && !o.marketplaceOnly) {
    const format = o.format ?? "plugin";
    const { tree, skipped } = await bundleTree(root, m, format, r.warnings);
    r.skipped = skipped;
    r.files = [...tree.keys()].sort();
    const out = resolve(root, o.out ?? "build");
    if (o.archive) {
      r.archive = join(out, `${m.name}-${m.version}.tar.gz`);
      if (!o.dryRun) {
        await mkdir(out, { recursive: true });
        await Bun.Archive.write(
          r.archive,
          Object.fromEntries([...tree].map(([k, v]) => [`${m.name}/${k}`, v])),
          {
            compress: "gzip",
          },
        );
      }
    } else {
      r.bundle = join(out, m.name);
      if (!o.dryRun) {
        await rm(r.bundle, { recursive: true, force: true });
        await writeTree(r.bundle, tree);
      }
    }
  }
  if (b) {
    const { catalog, errors } = await buildCatalog(m, {
      offline: o.offline,
      includePrerelease: o.includePrerelease,
    });
    if (errors.length)
      throw new Error(`marketplace:\n  ${errors.join("\n  ")}`);
    for (const out of outputs(b)) {
      if (!o.dryRun) await writeMarketplace(root, catalog, out.path);
      r.marketplace.push(out.path);
    }
  }
  return r;
}

/** The root of an extracted bundle: the directory itself, or its one top-level directory. */
function bundleRoot(dir: string): string {
  const has = (d: string) =>
    [MANIFEST, "plugin.json", ".claude-plugin/plugin.json"].some((f) =>
      existsSync(join(d, f)),
    );
  if (has(dir)) return dir;
  const entries = readdirSync(dir, { withFileTypes: true });
  if (
    entries.length === 1 &&
    entries[0]!.isDirectory() &&
    has(join(dir, entries[0]!.name))
  )
    return join(dir, entries[0]!.name);
  throw new Error(`${dir}: not a bundle (no apm.yml or plugin.json)`);
}
const isPluginDir = (d: string) =>
  existsSync(join(d, "plugin.json")) ||
  existsSync(join(d, ".claude-plugin/plugin.json"));
const isArchive = (p: string) => /\.(tar\.gz|tgz)$/.test(p);

async function extract(archive: string, dest: string) {
  await rm(dest, { recursive: true, force: true });
  await mkdir(dest, { recursive: true });
  await new Bun.Archive(await Bun.file(archive).bytes()).extract(dest);
  return bundleRoot(dest);
}

/**
 * A plugin bundle `spec` (a directory with plugin.json or .claude-plugin/plugin.json, or a .tar.gz of one) as a local
 * dependency path: directories as they are, archives extracted under .apm/bundles/<name>/ (committed with the
 * project's own content, so a clone restores it; apm_modules/ is gitignored). Undefined when `spec` is not a bundle
 * (an ordinary package path or reference).
 */
export async function bundleDep(
  spec: string,
  root: string,
): Promise<string | undefined> {
  const abs = resolve(spec);
  if (!existsSync(abs)) return undefined;
  if (!isFile(abs)) return isPluginDir(abs) ? abs : undefined;
  if (!isArchive(abs)) return undefined;
  const name = basename(abs).replace(/\.(tar\.gz|tgz)$/, "");
  const dir = await extract(abs, join(root, ".apm", "bundles", name));
  if (!isPluginDir(dir) && !existsSync(join(dir, MANIFEST)))
    throw new Error(`${spec}: archive holds no plugin.json or apm.yml`);
  return dir;
}

/** Deploy a legacy `--format apm` bundle into `out` (deprecated; plugin bundles go through install). */
export async function unpack(
  bundle: string,
  o: {
    out: string;
    targets?: TargetName[];
    dryRun?: boolean;
    force?: boolean;
    warn: (m: string) => void;
  },
) {
  const abs = resolve(bundle);
  let tmp: string | undefined;
  let dir = abs;
  if (isFile(abs)) {
    if (!isArchive(abs))
      throw new Error(`${bundle}: expected a directory or .tar.gz`);
    tmp = await mkdtemp(join(tmpdir(), "apm-unpack-"));
    dir = await extract(abs, tmp);
  } else dir = bundleRoot(abs);
  try {
    if (isPluginDir(dir))
      throw new Error(
        `${bundle} is a plugin bundle: agentkit apm install ${bundle}`,
      );
    const m = await requireManifest(dir);
    if (m.dependencies?.mcp?.length)
      throw new Error(
        `${bundle} declares MCP servers: install it as a package instead`,
      );
    const prims = await discover(dir, { apmOnly: true });
    if (prims.some((p) => p.kind === "hook"))
      throw new Error(`${bundle} ships hooks: install it as a package instead`);
    const { targets } = resolveTargets({
      cli: o.targets,
      root: o.out,
      fallback: get("target"),
    });
    return await deploy(prims, {
      root: o.out,
      targets,
      owned: new Set(),
      claimed: new Map(),
      owner: m.name,
      dryRun: o.dryRun,
      force: o.force,
      warn: o.warn,
    });
  } finally {
    if (tmp) await rm(tmp, { recursive: true, force: true });
  }
}

// ---- publish ----

/** Registries from apm.yml `registries:` ({name: url | {url}}) and `config set registry.<name>.url`. */
export function registries(m: Manifest): Map<string, string> {
  const out = new Map<string, string>();
  for (const [name, v] of Object.entries(
    (m.registries ?? {}) as Record<string, string | { url?: string }>,
  )) {
    const url = typeof v === "string" ? v : v?.url;
    if (url) out.set(name, url);
  }
  for (const { key, value } of stored()) {
    const hit = /^registry\.([^.]+)\.url$/.exec(key);
    if (hit) out.set(hit[1]!, value);
  }
  return out;
}

async function registryToken(name: string): Promise<string | undefined> {
  const up = name.toUpperCase().replaceAll(/[^A-Z0-9]/g, "_");
  for (const v of [
    `AGENTKIT_APM_REGISTRY_${up}_TOKEN`,
    `APM_REGISTRY_TOKEN_${up}`,
  ])
    if (Bun.env[v]?.trim()) return Bun.env[v]!.trim();
  try {
    return (
      (await Bun.secrets.get({
        service: "agentkit-apm",
        name: `registry:${name}`,
      })) ?? undefined
    );
  } catch {
    return undefined;
  }
}

export type PublishOptions = {
  pkg: string;
  registry?: string;
  archive?: string;
  dryRun?: boolean;
};

/** Upload a flat archive (apm.yml + .apm/ + docs) as `pkg` (owner/repo) at apm.yml's version. */
export async function publish(root: string, o: PublishOptions) {
  if (!flag("registries"))
    throw new Error(
      "publish is experimental: agentkit apm experimental enable registries",
    );
  const m = await requireManifest(root);
  const segs = o.pkg.split("/").filter(Boolean);
  if (segs.length < 2)
    throw new Error(`--package ${o.pkg}: expected OWNER/REPO`);
  const all = registries(m);
  if (!all.size)
    throw new Error(
      "no registries (apm.yml registries:, or agentkit apm config set registry.<name>.url URL)",
    );
  const name =
    o.registry ??
    (all.size === 1
      ? [...all.keys()][0]!
      : get("default-registry") || undefined);
  if (!name)
    throw new Error(
      `several registries (${[...all.keys()].join(", ")}): pass --registry`,
    );
  const base = all.get(name);
  if (!base)
    throw new Error(`no registry ${name} (have ${[...all.keys()].join(", ")})`);
  if (!o.archive && !existsSync(join(root, ".apm")))
    throw new Error("nothing to publish: no .apm/ (or pass --archive)");
  const body = o.archive
    ? await Bun.file(resolve(o.archive)).bytes()
    : await new Bun.Archive(Object.fromEntries(await apmFiles(root)), {
        compress: "gzip",
      }).bytes();
  const url = `${base.replace(/\/$/, "")}/v1/packages/${segs.slice(0, -1).map(encodeURIComponent).join("/")}/${encodeURIComponent(segs.at(-1)!)}/versions/${encodeURIComponent(m.version)}`;
  if (o.dryRun)
    return { url, bytes: body.byteLength, registry: name, published: false };
  const token = await registryToken(name);
  const r = await fetch(url, {
    method: "PUT",
    body,
    headers: {
      "content-type": "application/gzip",
      ...(token && { authorization: `Bearer ${token}` }),
    },
  });
  if (!r.ok) {
    const why =
      {
        401: "unauthorized (set AGENTKIT_APM_REGISTRY_<NAME>_TOKEN)",
        403: "forbidden",
        409: `version ${m.version} already published`,
        422: "rejected by the registry",
      }[r.status] ?? `HTTP ${r.status}`;
    throw new Error(
      `${name}: ${why}${r.status === 422 ? `: ${(await r.text()).slice(0, 500)}` : ""}`,
    );
  }
  return { url, bytes: body.byteLength, registry: name, published: true };
}
