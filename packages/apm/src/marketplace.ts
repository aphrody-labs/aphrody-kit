// Marketplaces (consumer side): Claude Code marketplace.json catalogs registered by name (bun:sqlite), fetched from a
// git repository (`.claude-plugin/marketplace.json`, or `marketplace.json` at the root) or a hosted JSON URL, and
// `plugin@marketplace` resolved to the git or local source the installer fetches.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkout, resolveRef } from "./git.ts";
import { readManifest } from "./manifest.ts";
import { isFile } from "./primitives.ts";
import { parseDep, type Dep } from "./ref.ts";
import { db } from "./store.ts";

export type PluginSource =
  | string
  | {
      source: "github";
      repo: string;
      ref?: string;
      sha?: string;
      path?: string;
    }
  | {
      source: "url" | "git";
      url: string;
      ref?: string;
      sha?: string;
      path?: string;
    }
  | {
      source: "git-subdir";
      url: string;
      path: string;
      ref?: string;
      sha?: string;
    };

export type PluginEntry = {
  name: string;
  source: PluginSource;
  description?: string;
  version?: string;
  author?: { name?: string } | string;
  keywords?: string[];
  [k: string]: unknown;
};

export type Catalog = {
  name: string;
  owner?: { name?: string; email?: string; url?: string };
  metadata?: { description?: string; version?: string; pluginRoot?: string };
  plugins: PluginEntry[];
};

export type Registered = {
  name: string;
  source: string;
  ref?: string;
  url?: string;
  added_at: number;
  fetched_at?: number;
  data?: string;
};

export const CATALOG_PATHS = [
  ".claude-plugin/marketplace.json",
  "marketplace.json",
  ".github/plugin/marketplace.json",
  ".agents/plugins/marketplace.json",
];

export const list = () =>
  db().query<Registered, []>("SELECT * FROM marketplaces ORDER BY name").all();
export const lookup = (name: string) =>
  db()
    .query<Registered, [string]>("SELECT * FROM marketplaces WHERE name = ?")
    .get(name) ?? undefined;
export const remove = (name: string) =>
  db().run("DELETE FROM marketplaces WHERE name = ?", [name]).changes > 0;

/** Validation problems of a catalog (empty = valid). */
export function problems(c: unknown): string[] {
  const out: string[] = [];
  if (!c || typeof c !== "object") return ["not a JSON object"];
  const o = c as Catalog;
  if (typeof o.name !== "string" || !o.name) out.push("name: required");
  if (!Array.isArray(o.plugins)) return [...out, "plugins: expected a list"];
  const seen = new Set<string>();
  o.plugins.forEach((p, i) => {
    if (!p || typeof p !== "object")
      return out.push(`plugins[${i}]: expected an object`);
    if (typeof p.name !== "string" || !p.name)
      out.push(`plugins[${i}].name: required`);
    else if (seen.has(p.name))
      out.push(`plugins[${i}].name: duplicate ${p.name}`);
    else seen.add(p.name);
    const s = p.source;
    if (typeof s === "string") return;
    if (!s || typeof s !== "object") out.push(`plugins[${i}].source: required`);
    else if (s.source === "github" && typeof s.repo !== "string")
      out.push(`plugins[${i}].source.repo: required`);
    else if (
      (s.source === "url" || s.source === "git" || s.source === "git-subdir") &&
      typeof s.url !== "string"
    )
      out.push(`plugins[${i}].source.url: required`);
    else if (!["github", "url", "git", "git-subdir"].includes(s.source))
      out.push(`plugins[${i}].source.source: unknown ${s.source}`);
  });
  return out;
}

/**
 * Where a marketplace source lives: a hosted JSON URL, a local directory, a local file (a marketplace.json, or an
 * apm.yml whose `marketplace:` block is read live on every use), or a git dependency.
 */
function locate(
  source: string,
): { url: string } | { dir: string; file?: string } | { dep: Dep } {
  if (/^https?:\/\/.+\.json(\?.*)?$/.test(source)) return { url: source };
  const d = parseDep(
    source.startsWith("file://") &&
      !source.endsWith(".git") &&
      existsSync(source.slice(7))
      ? source.slice(7)
      : source,
  );
  if (d.kind === "local")
    return isFile(d.abs!)
      ? { dir: dirname(d.abs!), file: d.abs! }
      : { dir: d.abs! };
  if (d.kind !== "git")
    throw new Error(
      `marketplace source ${source}: expected owner/repo, a git URL, a .json URL or a path`,
    );
  return { dep: d };
}

/** A registered source read live from a local apm.yml (browse/update/install reread it). */
export const isLive = (source: string) =>
  /\.ya?ml$/.test(source) && !/^https?:/.test(source);

/** Fetch a marketplace's catalog (and the directory it came from, for relative plugin sources). */
export async function fetchCatalog(
  source: string,
  ref?: string,
): Promise<{ catalog: Catalog; root?: string; dep?: Dep & { sha?: string } }> {
  const where = locate(source);
  if ("url" in where) {
    const r = await fetch(where.url);
    if (!r.ok) throw new Error(`${where.url}: HTTP ${r.status}`);
    return { catalog: (await r.json()) as Catalog };
  }
  if ("file" in where && where.file) {
    if (/\.json$/.test(where.file))
      return {
        catalog: (await Bun.file(where.file).json()) as Catalog,
        root: where.dir,
      };
    const { buildCatalog } = await import("./authoring.ts");
    const m = await readManifest(where.dir);
    if (!m) throw new Error(`${where.file}: not an apm.yml`);
    const { catalog, errors } = await buildCatalog(m, { offline: true });
    if (errors.length) throw new Error(`${where.file}: ${errors.join("; ")}`);
    return { catalog: catalog as unknown as Catalog, root: where.dir };
  }
  let root: string;
  let dep: (Dep & { sha?: string }) | undefined;
  if ("dir" in where) root = where.dir;
  else {
    dep = { ...where.dep, ref: ref ?? where.dep.ref };
    const co = await checkout(dep, await resolveRef(dep));
    dep.sha = co.sha;
    root = dep.path ? join(co.dir, dep.path) : co.dir;
  }
  const hit = CATALOG_PATHS.map((p) => join(root, p)).find(existsSync);
  if (!hit)
    throw new Error(
      `${source}: no marketplace.json (looked in ${CATALOG_PATHS.join(", ")})`,
    );
  return { catalog: (await Bun.file(hit).json()) as Catalog, root, dep };
}

export async function add(
  source: string,
  o: { name?: string; ref?: string } = {},
): Promise<{ name: string; catalog: Catalog; warnings: string[] }> {
  const [src, hashRef] =
    source.includes("#") && !/^https?:.+\.json/.test(source)
      ? source.split("#")
      : [source, undefined];
  const ref = o.ref ?? hashRef;
  const { catalog } = await fetchCatalog(src!, ref);
  const name = o.name ?? catalog.name;
  if (!name || !/^[A-Za-z0-9._-]+$/.test(name))
    throw new Error(
      `marketplace name ${name}: expected [A-Za-z0-9._-]+ (pass --name)`,
    );
  const now = Date.now();
  db().run(
    "INSERT INTO marketplaces (name, source, ref, added_at, fetched_at, data) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(name) DO UPDATE SET source = excluded.source, ref = excluded.ref, fetched_at = excluded.fetched_at, data = excluded.data",
    [name, src!, ref ?? null, now, now, JSON.stringify(catalog)],
  );
  return { name, catalog, warnings: problems(catalog) };
}

/** Refetch one or every marketplace; a failure keeps the last catalog and is reported. */
export async function update(
  name?: string,
): Promise<{ name: string; ok: boolean; error?: string; plugins?: number }[]> {
  const rows = name ? [lookup(name) ?? missing(name)] : list();
  const out = [];
  for (const m of rows) {
    try {
      const { catalog } = await fetchCatalog(m.source, m.ref);
      db().run(
        "UPDATE marketplaces SET fetched_at = ?, data = ? WHERE name = ?",
        [Date.now(), JSON.stringify(catalog), m.name],
      );
      out.push({
        name: m.name,
        ok: true,
        plugins: catalog.plugins?.length ?? 0,
      });
    } catch (e) {
      out.push({ name: m.name, ok: false, error: (e as Error).message });
    }
  }
  return out;
}

function missing(name: string): never {
  throw new Error(
    `no marketplace ${name} (agentkit apm marketplace add <source>)`,
  );
}

/** The cached catalog of a registered marketplace (fetched on first use). */
export async function catalog(name: string): Promise<Catalog> {
  const m = lookup(name) ?? missing(name);
  if (isLive(m.source)) {
    const r = await update(name);
    if (!r[0]?.ok) throw new Error(`${name}: ${r[0]?.error}`);
    return JSON.parse(lookup(name)!.data!) as Catalog;
  }
  if (m.data) return JSON.parse(m.data) as Catalog;
  await update(name);
  return JSON.parse(lookup(name)!.data!) as Catalog;
}

export async function plugin(
  name: string,
  market: string,
): Promise<PluginEntry> {
  const c = await catalog(market);
  const p = c.plugins.find((x) => x.name === name);
  if (!p)
    throw new Error(
      `${name}@${market}: no such plugin (agentkit apm marketplace browse ${market})`,
    );
  return p;
}

/** `name@market` → the git or local dependency its source names (the marketplace's own repo for relative sources). */
export async function resolvePlugin(d: Dep): Promise<Dep> {
  const m = lookup(d.marketplace!) ?? missing(d.marketplace!);
  const c = await catalog(d.marketplace!);
  const p = c.plugins.find((x) => x.name === d.name);
  if (!p) throw new Error(`${d.name}@${d.marketplace}: no such plugin`);
  const extra = {
    alias: d.alias ?? d.name,
    skills: d.skills,
    targets: d.targets,
    decl: d.decl,
  };
  const s = p.source;
  if (typeof s === "string") {
    if (s.startsWith("./") || s.startsWith("../") || !s.includes("/")) {
      // relative to the marketplace repository (and its pluginRoot)
      const base =
        c.metadata?.pluginRoot && !s.startsWith("./")
          ? `${c.metadata.pluginRoot.replace(/^\.\//, "")}/${s}`
          : s.replace(/^\.\//, "");
      const where = locate(m.source);
      if ("dir" in where)
        return { ...parseDep(join(where.dir, base)), ...extra, kind: "local" };
      if ("url" in where)
        throw new Error(
          `${d.name}@${d.marketplace}: relative source ${s} in a URL-hosted catalog`,
        );
      const sub = [where.dep.path, base]
        .filter(Boolean)
        .join("/")
        .replace(/\/$/, "");
      return {
        ...where.dep,
        path: sub || undefined,
        ref: d.ref ?? m.ref ?? where.dep.ref,
        ...extra,
      };
    }
    return { ...parseDep(s), ...extra, ref: d.ref ?? parseDep(s).ref };
  }
  if (s.source === "github")
    return {
      ...parseDep(s.repo),
      path: s.path,
      ref: d.ref ?? s.sha ?? s.ref,
      ...extra,
    };
  return {
    ...parseDep(s.url),
    path: s.path,
    ref: d.ref ?? s.sha ?? s.ref,
    ...extra,
  };
}

/** Plugins whose name, description or keywords contain `query` (every registered marketplace unless `market`). */
export async function searchPlugins(query: string, market?: string) {
  const q = query.toLowerCase();
  const out: (PluginEntry & { marketplace: string })[] = [];
  for (const m of market ? [lookup(market) ?? missing(market)] : list()) {
    const c = await catalog(m.name);
    for (const p of c.plugins)
      if (
        !q ||
        [p.name, p.description ?? "", ...(p.keywords ?? [])].some((s) =>
          s.toLowerCase().includes(q),
        )
      )
        out.push({ ...p, marketplace: m.name });
  }
  return out;
}
