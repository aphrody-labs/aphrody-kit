// Dependency references: the string and object forms of apm.yml `dependencies.apm`, parsed into one shape with an
// identity key (apm.lock.yaml), an install directory (apm_modules/…) and a clone URL.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

export const DEFAULT_HOST = () => Bun.env.GITHUB_HOST?.trim() || "github.com";

export type Dep = {
  kind: "git" | "local" | "marketplace";
  /** The declaration as written in apm.yml (string or object), kept for rewrites. */
  decl: string | Record<string, unknown>;
  /** git: host ("" for file:// URLs) and repository path (`owner/repo`, GitLab subgroups included). */
  host?: string;
  repo?: string;
  /** git: clone URL. */
  url?: string;
  /** git: subdirectory or file inside the repository (a virtual package). */
  path?: string;
  ref?: string;
  /** local: the path as declared, and absolute (resolved against the declaring package). */
  local?: string;
  abs?: string;
  alias?: string;
  skills?: string[];
  targets?: string[];
  /** marketplace: plugin name, marketplace name, version range. */
  name?: string;
  marketplace?: string;
  version?: string;
};

const SHA = /^[0-9a-f]{7,40}$/i;
export const isSha = (ref?: string) => !!ref && SHA.test(ref);
const FILE_PRIMITIVE = /\.(agent|instructions|prompt|chatmode|context)\.md$/;
export const isFilePrimitive = (p?: string) => !!p && FILE_PRIMITIVE.test(p);

const isLocal = (s: string) =>
  /^(\.{1,2}([/\\]|$)|[/\\]|~[/\\]|[A-Za-z]:[/\\])/.test(s);
const OBJECT_KEYS: Record<string, string[]> = {
  git: [
    "git",
    "path",
    "ref",
    "alias",
    "skills",
    "targets",
    "type",
    "allow_insecure",
  ],
  path: ["path", "alias", "skills", "targets"],
  marketplace: [
    "name",
    "marketplace",
    "version",
    "ref",
    "alias",
    "skills",
    "targets",
  ],
};

function splitRef(s: string): [string, string | undefined] {
  const i = s.lastIndexOf("#");
  return i < 0 ? [s, undefined] : [s.slice(0, i), s.slice(i + 1) || undefined];
}

/** `host/a/b/c` → repository and virtual path. GitHub-like hosts have `owner/repo`; others keep every segment. */
function splitRepo(
  host: string,
  segments: string[],
): { repo: string; path?: string } {
  const ado = segments.indexOf("_git");
  if (ado > 0)
    return {
      repo: segments.slice(0, ado + 2).join("/"),
      path: segments.slice(ado + 2).join("/") || undefined,
    };
  const twoPart =
    host === "github.com" ||
    host.endsWith(".ghe.com") ||
    host === DEFAULT_HOST() ||
    host === "";
  if (twoPart || segments.length <= 2) {
    const rest = segments.slice(2).filter((s) => s !== "tree" && s !== "blob");
    return {
      repo: segments.slice(0, 2).join("/"),
      path: rest.join("/") || undefined,
    };
  }
  // GitLab-style subgroups: a primitive file or a known package dir at the end is a virtual path
  const last = segments.at(-1)!;
  if (isFilePrimitive(last))
    return { repo: segments.slice(0, -1).join("/"), path: last };
  return { repo: segments.join("/") };
}

function gitUrl(host: string, repo: string): string {
  return host === "" ? `file:///${repo}` : `https://${host}/${repo}.git`;
}

/** Parse one `dependencies.apm` entry. `base` anchors local paths (the declaring package's directory). */
export function parseDep(decl: unknown, base = process.cwd()): Dep {
  if (typeof decl === "string") return parseString(decl.trim(), base);
  if (!decl || typeof decl !== "object" || Array.isArray(decl))
    throw new Error(
      `dependency ${JSON.stringify(decl)}: expected a string or a mapping`,
    );
  const o = decl as Record<string, unknown>;
  // `path` is the local form's source, and a subdirectory selector inside `git`
  const form = ["git", "marketplace"].filter((k) => o[k] !== undefined);
  if (
    form.length > 1 ||
    (!form.length && o.path === undefined) ||
    (o.marketplace !== undefined && o.path !== undefined)
  )
    throw new Error(
      `dependency ${JSON.stringify(o)}: set exactly one of git, path, marketplace`,
    );
  const kind = form[0] ?? "path";
  const allowed = new Set(
    kind === "git"
      ? OBJECT_KEYS.git
      : kind === "path"
        ? OBJECT_KEYS.path
        : OBJECT_KEYS.marketplace,
  );
  for (const k of Object.keys(o))
    if (!allowed.has(k) && !/^x-[a-z][a-z0-9-]*$/.test(k)) {
      if (k === "version" && kind === "git")
        throw new Error(
          `dependency ${o.git}: use ref: for a branch, tag or commit`,
        );
      throw new Error(`dependency ${JSON.stringify(o)}: unknown field ${k}`);
    }
  const extra = {
    alias: str(o.alias),
    skills: list(o.skills),
    targets: list(o.targets),
  };
  if (
    extra.alias !== undefined &&
    (!/^[a-zA-Z0-9._-]+$/.test(extra.alias) ||
      extra.alias === "." ||
      extra.alias === "..")
  )
    throw new Error(
      `dependency alias ${extra.alias}: expected [a-zA-Z0-9._-]+`,
    );
  if (extra.skills?.includes("*") && extra.skills.length > 1)
    throw new Error(`skills: "*" stands alone`);
  if (kind === "path")
    return { ...parseString(String(o.path), base), decl: o, ...defined(extra) };
  if (kind === "marketplace")
    return {
      kind: "marketplace",
      decl: o,
      name: String(o.name ?? ""),
      marketplace: String(o.marketplace),
      version: str(o.version),
      ref: str(o.ref),
      ...defined(extra),
    };
  const d = parseString(String(o.git), base);
  if (d.kind !== "git")
    throw new Error(`dependency git: ${o.git}: not a git source`);
  return {
    ...d,
    decl: o,
    path: str(o.path) ?? d.path,
    ref: str(o.ref) ?? d.ref,
    ...defined(extra),
  };
}

const str = (v: unknown) =>
  v === undefined || v === null ? undefined : String(v);
const list = (v: unknown) =>
  v === undefined ? undefined : [v].flat().map(String);
// string scans, not /x+$/ or /#.*$/ regexes: those backtrack quadratically on long runs of the character (ReDoS)
const before = (s: string, c: string) => {
  const i = s.indexOf(c);
  return i < 0 ? s : s.slice(0, i);
};
const trimSlashes = (s: string) => {
  let e = s.length;
  while (e > 0 && s[e - 1] === "/") e--;
  return s.slice(0, e);
};
const defined = <T extends object>(o: T) =>
  Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined),
  ) as Partial<T>;

function parseString(s: string, base: string): Dep {
  if (!s) throw new Error("empty dependency");
  const norm = s.replaceAll("\\", "/");
  if (isLocal(s)) {
    const expanded = norm.startsWith("~/")
      ? `${homedir()}${norm.slice(1)}`
      : norm;
    return {
      kind: "local",
      decl: s,
      local: norm,
      abs: isAbsolute(expanded) ? expanded : resolve(base, expanded),
    };
  }
  const [body, ref] = splitRef(s);
  // name@marketplace
  const m = /^([A-Za-z0-9._-]+)@([A-Za-z0-9._-]+)$/.exec(body);
  if (m)
    return { kind: "marketplace", decl: s, name: m[1], marketplace: m[2], ref };
  // file:// URLs (tests, local mirrors)
  if (body.startsWith("file://")) {
    // the repository is the nearest directory up the path that is one (a .git entry, or bare); the rest is a subpath
    const full = trimSlashes(body.slice("file://".length));
    let repoPath = full;
    for (let p = full; p && p !== "/"; p = dirname(p))
      if (
        existsSync(join(p, ".git")) ||
        (existsSync(join(p, "HEAD")) && existsSync(join(p, "objects")))
      ) {
        repoPath = p;
        break;
      }
    const sub = full.slice(repoPath.length).replace(/^\/+/, "");
    return {
      kind: "git",
      decl: s,
      host: "",
      repo: repoPath.replace(/\.git$/, "").replace(/^\/+/, ""),
      url: `file://${repoPath}`,
      path: sub || undefined,
      ref,
    };
  }
  // https://host/path(.git)
  let u = /^(https?):\/\/([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(body);
  if (u) {
    const host = u[2]!.toLowerCase();
    const { repo, path } = splitRepo(host, u[3]!.split("/"));
    return {
      kind: "git",
      decl: s,
      host,
      repo,
      path,
      url: `${u[1]}://${u[2]}/${repo}.git`,
      ref,
    };
  }
  // ssh://user@host[:port]/path, user@host:path
  u =
    /^ssh:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?$/.exec(body) ??
    /^[^@/\s]+@([^:/]+):(.+?)(?:\.git)?$/.exec(body);
  if (u) {
    const host = u[1]!.toLowerCase();
    const { repo, path } = splitRepo(host, u[2]!.split("/"));
    return {
      kind: "git",
      decl: s,
      host,
      repo,
      path,
      url: before(body, "#"),
      ref,
    };
  }
  // shorthand: owner/repo[/sub], host.tld/owner/repo[/sub]
  const seg = body.split("/").filter(Boolean);
  if (seg.length < 2)
    throw new Error(
      `dependency ${s}: expected owner/repo, a URL, a local path or name@marketplace`,
    );
  const explicit = seg[0]!.includes(".") && seg.length >= 3;
  const host = explicit ? seg.shift()!.toLowerCase() : DEFAULT_HOST();
  const { repo, path } = splitRepo(host, seg);
  return {
    kind: "git",
    decl: s,
    host,
    repo,
    path,
    url: gitUrl(host, repo),
    ref,
  };
}

/** The lockfile identity: `owner/repo[/path]`, `host/owner/repo[/path]` off github.com, `_local/<name>` for local. */
export function key(d: Dep): string {
  if (d.kind === "local") return `_local/${d.alias ?? basename(d.abs!)}`;
  if (d.kind === "marketplace") return `${d.name}@${d.marketplace}`;
  const host = d.host === "github.com" ? "" : d.host ? `${d.host}/` : "file/";
  return `${host}${d.repo!.toLowerCase()}${d.path ? `/${d.path}` : ""}`;
}

/** Where the package lands under apm_modules/ (relative): the alias, else `owner/repo[/path]` without the host. */
export function installDir(d: Dep): string {
  if (d.alias) return d.alias;
  if (d.kind === "local") return `_local/${basename(d.abs!)}`;
  if (d.kind === "marketplace") return d.name!;
  const path =
    d.path && !isFilePrimitive(d.path)
      ? `/${d.path}`
      : d.path
        ? `/${before(basename(d.path), ".")}`
        : "";
  // file:// repositories (mirrors, tests) have no owner: the directory name stands in
  return `${d.host === "" ? basename(d.repo!) : d.repo}${path}`;
}

/** The short display form: what `apm install` writes into apm.yml for a git dependency. */
export function display(d: Dep): string {
  if (d.kind === "local") return d.local!;
  if (d.kind === "marketplace")
    return `${d.name}@${d.marketplace}${d.ref ? `#${d.ref}` : ""}`;
  const host =
    d.host === DEFAULT_HOST() ? "" : d.host === "" ? "file:///" : `${d.host}/`;
  return `${host}${d.repo}${d.path ? `/${d.path}` : ""}${d.ref ? `#${d.ref}` : ""}`;
}

/** Same package, ignoring the ref: used to find a declaration to replace or remove. */
export const same = (a: Dep, b: Dep) =>
  key(a) === key(b) || (!!a.alias && a.alias === b.alias);
