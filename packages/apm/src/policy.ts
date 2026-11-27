// Org policy (apm-policy.yml): discovered from the project's git remote (<owner>/.github → apm-policy.yml), or named
// with --policy (path, URL, owner/repo, `org`). Fetched policies are cached in the HTTP table for `cache.ttl` seconds.
// Rules checked at install, compile and audit: dependency allow/deny/require/max_depth, MCP allow/deny/transport/
// self_defined, compilation targets, manifest required fields and scripts, executables.
import { $, Glob } from "bun";
import { existsSync, statSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { authHeader, credential } from "./auth.ts";
import type { Manifest, McpDecl } from "./manifest.ts";
import { isSelfDefined, serverKey } from "./mcp.ts";
import { db } from "./store.ts";
import type { PolicyExecutables } from "./trust.ts";

export type Enforcement = "off" | "warn" | "block";
export type Policy = {
  name?: string;
  version?: string;
  extends?: string;
  enforcement?: Enforcement;
  fetch_failure?: "warn" | "block";
  cache?: { ttl?: number };
  dependencies?: {
    allow?: string[] | null;
    deny?: string[];
    require?: string[];
    max_depth?: number;
    require_pinned_constraint?: boolean;
  };
  mcp?: {
    allow?: string[] | null;
    deny?: string[];
    transport?: { allow?: string[] | null };
    self_defined?: "deny" | "warn" | "allow";
  };
  compilation?: {
    target?: { allow?: string[] | null; enforce?: string | null };
    strategy?: { enforce?: string | null };
    source_attribution?: boolean;
  };
  manifest?: {
    required_fields?: string[];
    scripts?: "allow" | "deny";
    content_types?: { allow?: string[] | null };
  };
  executables?: PolicyExecutables & { deny_all?: boolean; require?: string[] };
  /** Where it came from, and the extends chain (filled by the loader). */
  source?: string;
  chain?: string[];
  cached?: boolean;
  /** When the text was fetched (ms since epoch; a local file's mtime). */
  fetched_at?: number;
};

export type Violation = {
  rule: string;
  level: "warn" | "block";
  message: string;
};

const KNOWN = new Set([
  "name",
  "version",
  "extends",
  "enforcement",
  "fetch_failure",
  "cache",
  "dependencies",
  "mcp",
  "compilation",
  "manifest",
  "unmanaged_files",
  "registry_source",
  "bin_deploy",
  "executables",
  "marketplace",
]);

export function parsePolicy(
  text: string,
  source: string,
): { policy: Policy; warnings: string[] } {
  const raw = Bun.YAML.parse(text);
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Error(`${source}: policy must be a mapping`);
  const warnings = Object.keys(raw)
    .filter((k) => !KNOWN.has(k))
    .map((k) => `${source}: unknown key ${k}`);
  const p = raw as Policy;
  if (p.enforcement && !["off", "warn", "block"].includes(p.enforcement))
    throw new Error(`${source}: enforcement must be off|warn|block`);
  for (const [section, field] of [
    ["dependencies", "allow"],
    ["dependencies", "deny"],
    ["mcp", "allow"],
    ["mcp", "deny"],
  ] as const) {
    const v = (p[section] as Record<string, unknown> | undefined)?.[field];
    if (v !== undefined && v !== null && !Array.isArray(v))
      throw new Error(`${source}: ${section}.${field} must be a list`);
  }
  return { policy: { ...p, source }, warnings };
}

async function originOwner(
  root: string,
): Promise<{ host: string; owner: string } | undefined> {
  const r = await $`git -C ${root} remote get-url origin`.quiet().nothrow();
  if (r.exitCode) return;
  const url = r.stdout.toString().trim();
  const m =
    /^(?:https?:\/\/(?:[^@/]+@)?|git@|ssh:\/\/(?:[^@/]+@)?)([^/:]+)[/:]([^/]+)\//.exec(
      url,
    );
  return m ? { host: m[1]!.toLowerCase(), owner: m[2]! } : undefined;
}

type Fetched = { text?: string; cached: boolean; at: number };

async function cachedFetch(
  url: string,
  ttl: number,
  headers: Record<string, string>,
  noCache?: boolean,
): Promise<Fetched> {
  const row = db()
    .query<{ body: string; at: number }, [string]>(
      "SELECT body, at FROM http WHERE url = ?",
    )
    .get(url);
  if (row && !noCache && Date.now() - row.at < ttl * 1000)
    return { text: row.body || undefined, cached: true, at: row.at };
  const r = await fetch(url, { headers });
  const now = Date.now();
  if (r.status === 404) {
    db().run(
      "INSERT INTO http (url, body, at) VALUES (?, '', ?) ON CONFLICT(url) DO UPDATE SET body = '', at = excluded.at",
      [url, now],
    );
    return { cached: false, at: now };
  }
  if (!r.ok) {
    if (row?.body) return { text: row.body, cached: true, at: row.at }; // stale beats nothing
    throw new Error(`${url}: HTTP ${r.status}`);
  }
  const text = await r.text();
  db().run(
    "INSERT INTO http (url, body, at) VALUES (?, ?, ?) ON CONFLICT(url) DO UPDATE SET body = excluded.body, at = excluded.at",
    [url, text, now],
  );
  return { text, cached: false, at: now };
}

/** Text of a policy named by `source`, relative paths against `root`. */
async function fetchSource(
  source: string,
  root: string,
  noCache?: boolean,
): Promise<Fetched & { where: string }> {
  if (
    source.startsWith("./") ||
    source.startsWith("../") ||
    isAbsolute(source) ||
    source.endsWith(".yml") ||
    source.endsWith(".yaml")
  ) {
    const path = resolve(root, source);
    if (!existsSync(path)) {
      if (/^[\w.-]+\/[\w.-]+$/.test(source)) return fetchRepo(source, noCache);
      throw new Error(`policy ${source}: not found`);
    }
    return {
      text: await Bun.file(path).text(),
      where: path,
      cached: false,
      at: statSync(path).mtimeMs,
    };
  }
  if (/^https?:\/\//.test(source)) {
    const u = new URL(source);
    const r = await cachedFetch(
      source,
      3600,
      authHeader(u.host, await credential(u.host)),
      noCache,
    );
    return { ...r, where: `${u.origin}${u.pathname}` };
  }
  if (source === "org") {
    const o = await originOwner(root);
    if (!o) throw new Error("policy org: the project has no git remote");
    return fetchRepo(`${o.owner}/.github`, noCache, o.host);
  }
  return fetchRepo(source, noCache);
}

async function fetchRepo(repo: string, noCache?: boolean, host = "github.com") {
  const api =
    host === "github.com" ? "https://api.github.com" : `https://${host}/api/v3`;
  const url = `${api}/repos/${repo}/contents/apm-policy.yml`;
  const r = await cachedFetch(
    url,
    3600,
    {
      accept: "application/vnd.github.raw",
      ...authHeader(host, await credential(host)),
    },
    noCache,
  );
  return { ...r, where: `${host}/${repo}/apm-policy.yml` };
}

/** Merge a child policy over its parent: lists union (deny) or child-wins (allow), scalars child-wins, enforcement the stricter. */
function merge(parent: Policy, child: Policy): Policy {
  const order: Enforcement[] = ["off", "warn", "block"];
  const out: Policy = { ...parent, ...child };
  out.enforcement =
    order[
      Math.max(
        order.indexOf(parent.enforcement ?? "warn"),
        order.indexOf(child.enforcement ?? "warn"),
      )
    ];
  for (const s of [
    "dependencies",
    "mcp",
    "executables",
    "manifest",
    "compilation",
  ] as const) {
    const a = (parent[s] ?? {}) as Record<string, unknown>;
    const b = (child[s] ?? {}) as Record<string, unknown>;
    const m: Record<string, unknown> = { ...a, ...b };
    for (const k of ["deny", "require", "required_fields"])
      if (Array.isArray(a[k]) || Array.isArray(b[k]))
        m[k] = [
          ...new Set([
            ...((a[k] as string[]) ?? []),
            ...((b[k] as string[]) ?? []),
          ]),
        ];
    (out as Record<string, unknown>)[s] = m;
  }
  return out;
}

export type LoadOptions = {
  root: string;
  source?: string;
  noCache?: boolean;
  warnings?: string[];
};

/** The effective policy, or undefined when none applies. `source` "none" disables discovery. */
export async function loadPolicy(o: LoadOptions): Promise<Policy | undefined> {
  // AGENTKIT_APM_NO_POLICY turns off auto-discovery; an explicit source still loads
  if (o.source === "none" || (!o.source && Bun.env.AGENTKIT_APM_NO_POLICY))
    return undefined;
  const source = o.source ?? ((await originOwner(o.root)) ? "org" : undefined);
  if (!source) return undefined;
  let r: Awaited<ReturnType<typeof fetchSource>>;
  try {
    r = await fetchSource(source, o.root, o.noCache);
  } catch (e) {
    if (!o.source) return undefined; // auto-discovery offline: no opinion
    throw e;
  }
  if (!r.text) {
    if (o.source && o.source !== "org")
      throw new Error(`policy ${o.source}: not found`);
    return undefined;
  }
  const { policy, warnings } = parsePolicy(r.text, r.where);
  o.warnings?.push(...warnings);
  policy.cached = r.cached;
  policy.fetched_at = r.at;
  policy.chain = [r.where];
  if (policy.extends && policy.extends !== r.where) {
    const parent = await loadPolicy({
      ...o,
      source:
        policy.extends === "org" && source === "org" ? "none" : policy.extends,
    });
    if (parent)
      return {
        ...merge(parent, policy),
        source: r.where,
        chain: [r.where, ...(parent.chain ?? [])],
        cached: r.cached,
        fetched_at: r.at,
      };
  }
  return policy;
}

const match = (patterns: string[] | null | undefined, s: string) =>
  (patterns ?? []).some(
    (p) =>
      p === s ||
      new Glob(p).match(s) ||
      (!p.includes("/") && s.split("/").at(-1) === p),
  );

function level(p: Policy): "warn" | "block" | undefined {
  const e = p.enforcement ?? "warn";
  return e === "off" ? undefined : e;
}

/** Dependency rules over the resolved graph (keys and depths). */
export function dependencyViolations(
  p: Policy | undefined,
  nodes: { key: string; depth: number; dep: { ref?: string; kind: string } }[],
): Violation[] {
  const l = p && level(p);
  if (!p || !l) return [];
  const d = p.dependencies ?? {};
  const out: Violation[] = [];
  for (const n of nodes) {
    if (match(d.deny, n.key))
      out.push({
        rule: "dependencies.deny",
        level: l,
        message: `${n.key} is denied`,
      });
    else if (
      d.allow !== undefined &&
      d.allow !== null &&
      !match(d.allow, n.key)
    )
      out.push({
        rule: "dependencies.allow",
        level: l,
        message: `${n.key} is not in the allow list`,
      });
    if (d.max_depth !== undefined && n.depth > d.max_depth)
      out.push({
        rule: "dependencies.max_depth",
        level: l,
        message: `${n.key} is at depth ${n.depth} (max ${d.max_depth})`,
      });
    if (
      d.require_pinned_constraint &&
      n.depth === 1 &&
      n.dep.kind === "git" &&
      (!n.dep.ref || /^(main|master|HEAD|\*)$/.test(n.dep.ref))
    )
      out.push({
        rule: "dependencies.require_pinned_constraint",
        level: l,
        message: `${n.key} is not pinned to a tag or commit`,
      });
  }
  for (const r of d.require ?? [])
    if (!nodes.some((n) => n.key === r || match([r], n.key)))
      out.push({
        rule: "dependencies.require",
        level: l,
        message: `required package ${r} is not installed`,
      });
  return out;
}

export function mcpViolations(
  p: Policy | undefined,
  decls: McpDecl[],
): Violation[] {
  const l = p && level(p);
  if (!p || !l) return [];
  const m = p.mcp ?? {};
  const out: Violation[] = [];
  for (const d of decls) {
    const name = typeof d === "string" ? d : d.name;
    if (match(m.deny, name) || match(m.deny, serverKey(d)))
      out.push({
        rule: "mcp.deny",
        level: l,
        message: `MCP server ${name} is denied`,
      });
    else if (m.allow !== undefined && m.allow !== null && !match(m.allow, name))
      out.push({
        rule: "mcp.allow",
        level: l,
        message: `MCP server ${name} is not in the allow list`,
      });
    const transport =
      typeof d === "string"
        ? "stdio"
        : (d.transport ?? (d.url ? "streamable-http" : "stdio"));
    const t = transport === "http" ? "streamable-http" : transport;
    if (
      m.transport?.allow &&
      !m.transport.allow
        .map((x) => (x === "http" ? "streamable-http" : x))
        .includes(t)
    )
      out.push({
        rule: "mcp.transport",
        level: l,
        message: `MCP server ${name} uses ${t}`,
      });
    if (isSelfDefined(d) && m.self_defined && m.self_defined !== "allow")
      out.push({
        rule: "mcp.self_defined",
        level: m.self_defined === "deny" ? l : "warn",
        message: `MCP server ${name} is self-defined`,
      });
  }
  return out;
}

export function manifestViolations(
  p: Policy | undefined,
  mf: Manifest,
  targets: string[],
): Violation[] {
  const l = p && level(p);
  if (!p || !l) return [];
  const out: Violation[] = [];
  for (const f of p.manifest?.required_fields ?? [])
    if (mf[f] === undefined)
      out.push({
        rule: "manifest.required_fields",
        level: l,
        message: `apm.yml lacks ${f}`,
      });
  if (
    p.manifest?.scripts === "deny" &&
    mf.scripts &&
    Object.keys(mf.scripts).length
  )
    out.push({
      rule: "manifest.scripts",
      level: l,
      message: "apm.yml declares scripts",
    });
  const types = p.manifest?.content_types?.allow;
  if (types && mf.type && !types.includes(mf.type))
    out.push({
      rule: "manifest.content_types",
      level: l,
      message: `type ${mf.type} is not allowed`,
    });
  const allow = p.compilation?.target?.allow;
  if (allow)
    for (const t of targets)
      if (!allow.includes(t))
        out.push({
          rule: "compilation.target",
          level: l,
          message: `target ${t} is not allowed`,
        });
  const enforce = p.compilation?.target?.enforce;
  if (enforce && !targets.includes(enforce))
    out.push({
      rule: "compilation.target.enforce",
      level: l,
      message: `target ${enforce} is required`,
    });
  const strategy = p.compilation?.strategy?.enforce;
  if (strategy && (mf.compilation?.strategy ?? "distributed") !== strategy)
    out.push({
      rule: "compilation.strategy",
      level: l,
      message: `compilation strategy must be ${strategy}`,
    });
  return out;
}
