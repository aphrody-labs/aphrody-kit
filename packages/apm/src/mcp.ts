// MCP servers: apm.yml `dependencies.mcp` (registry names or self-defined servers) → each target's MCP config file.
// Registry entries come from the MCP registry (registry.modelcontextprotocol.io v0); npm packages run with bunx.
// apm only rewrites or removes the servers it wrote (recorded in apm.lock.yaml `mcp_servers`).
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { McpDecl } from "./manifest.ts";
import { get } from "./store.ts";
import { TARGETS, type McpFormat, type TargetName } from "./targets.ts";

export type Server =
  | {
      type: "stdio";
      command: string;
      args: string[];
      env: Record<string, string>;
    }
  | { type: "http" | "sse"; url: string; headers: Record<string, string> };

/** A registry server.json (the fields apm reads). */
export type RegistryServer = {
  name: string;
  description?: string;
  version?: string;
  repository?: { url?: string };
  packages?: {
    registryType?: string;
    registry_name?: string;
    identifier?: string;
    name?: string;
    version?: string;
    transport?: { type?: string };
    runtimeArguments?: { value?: string; default?: string }[];
    packageArguments?: {
      value?: string;
      default?: string;
      name?: string;
      type?: string;
    }[];
    environmentVariables?: {
      name: string;
      isRequired?: boolean;
      default?: string;
    }[];
  }[];
  remotes?: {
    type?: string;
    transport_type?: string;
    url: string;
    headers?: { name: string; value?: string }[];
  }[];
};

const registry = () => get("mcp-registry-url").replace(/\/$/, "");

async function getJson(url: string): Promise<any> {
  const r = await fetch(url, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}
const unwrap = (e: any): RegistryServer => (e?.server ?? e) as RegistryServer;

export async function search(
  query: string,
  limit = 20,
): Promise<RegistryServer[]> {
  const u = new URL(`${registry()}/v0/servers`);
  if (query) u.searchParams.set("search", query);
  u.searchParams.set("limit", String(limit));
  const j = await getJson(u.href);
  const seen = new Map<string, RegistryServer>();
  for (const e of j.servers ?? []) {
    const s = unwrap(e);
    if (!seen.has(s.name)) seen.set(s.name, s);
  }
  return [...seen.values()].slice(0, limit);
}

export async function show(
  name: string,
  version = "latest",
): Promise<RegistryServer> {
  return unwrap(
    await getJson(
      `${registry()}/v0/servers/${encodeURIComponent(name)}/versions/${encodeURIComponent(version)}`,
    ),
  );
}

/** `${VAR}` / `${env:VAR}` stay placeholders; legacy `<VAR>` becomes `${VAR}`. */
const placeholder = (v: string) =>
  v
    .replace(/^<([A-Z0-9_]+)>$/, "${$1}")
    .replace(/\$\{env:([A-Za-z0-9_]+)\}/g, "${$1}");
const mapValues = (o: Record<string, string> | undefined) =>
  Object.fromEntries(
    Object.entries(o ?? {}).map(([k, v]) => [k, placeholder(String(v))]),
  );

/** A registry server as a runnable config. Remotes win when the decl asks for http/sse or there is no package. */
export function fromRegistry(
  s: RegistryServer,
  decl: Exclude<McpDecl, string> | undefined,
): Server {
  const want = decl?.transport;
  const remote = s.remotes?.find((r) =>
    !want || want === "stdio"
      ? true
      : (r.type ?? r.transport_type)?.includes(
          want === "streamable-http" ? "http" : want,
        ),
  );
  const pkg = s.packages?.find(
    (p) =>
      !decl?.package || (p.registryType ?? p.registry_name) === decl.package,
  );
  if ((want && want !== "stdio" && remote) || (!pkg && remote)) {
    const headers = Object.fromEntries(
      (remote!.headers ?? []).map((h) => [
        h.name,
        h.value ?? `\${${h.name.toUpperCase().replaceAll("-", "_")}}`,
      ]),
    );
    return {
      type: (remote!.type ?? remote!.transport_type) === "sse" ? "sse" : "http",
      url: decl?.url ?? remote!.url,
      headers: { ...headers, ...mapValues(decl?.headers) },
    };
  }
  if (!pkg)
    throw new Error(`${s.name}: the registry entry has no package or remote`);
  const id = pkg.identifier ?? pkg.name!;
  const version = decl?.version ?? pkg.version;
  const vals = (
    a?: { value?: string; default?: string; name?: string; type?: string }[],
  ) =>
    (a ?? [])
      .flatMap((x) =>
        x.type === "named" && x.name
          ? [x.name, x.value ?? x.default ?? ""]
          : [x.value ?? x.default ?? ""],
      )
      .filter(Boolean);
  const env = Object.fromEntries(
    (pkg.environmentVariables ?? [])
      .filter((e) => e.isRequired || e.default !== undefined)
      .map((e) => [e.name, e.default ?? `\${${e.name}}`]),
  );
  const type = pkg.registryType ?? pkg.registry_name;
  const [command, args] =
    type === "pypi"
      ? [
          "uvx",
          [...vals(pkg.runtimeArguments), version ? `${id}==${version}` : id],
        ]
      : type === "oci" || type === "docker"
        ? [
            "docker",
            [
              "run",
              "-i",
              "--rm",
              ...vals(pkg.runtimeArguments),
              version && !id.includes(":") ? `${id}:${version}` : id,
            ],
          ]
        : [
            "bunx",
            [...vals(pkg.runtimeArguments), version ? `${id}@${version}` : id],
          ];
  return {
    type: "stdio",
    command,
    args: [...args, ...vals(pkg.packageArguments), ...(decl?.args ?? [])],
    env: { ...env, ...mapValues(decl?.env) },
  };
}

/** A self-defined server (`registry: false`), or one with an explicit command/url. */
export function fromDecl(d: Exclude<McpDecl, string>): Server {
  if (
    d.url ||
    d.transport === "http" ||
    d.transport === "sse" ||
    d.transport === "streamable-http"
  ) {
    if (!d.url) throw new Error(`mcp ${d.name}: ${d.transport} needs url`);
    return {
      type: d.transport === "sse" ? "sse" : "http",
      url: d.url,
      headers: mapValues(d.headers),
    };
  }
  if (!d.command)
    throw new Error(`mcp ${d.name}: needs command (stdio) or url (http)`);
  return {
    type: "stdio",
    command: d.command,
    args: (d.args ?? []).map(String),
    env: mapValues(d.env),
  };
}

export const isSelfDefined = (d: McpDecl) =>
  typeof d !== "string" && (d.registry === false || !!d.command || !!d.url);
/** Name the server gets in config files: the last segment of a registry name (`io.github.github/github-mcp-server` → `github-mcp-server`). */
export const serverKey = (d: McpDecl) => {
  const n = typeof d === "string" ? d : d.name;
  return isSelfDefined(d) ? n : n.split("/").at(-1)!;
};

export async function resolveServer(d: McpDecl): Promise<Server> {
  if (isSelfDefined(d)) return fromDecl(d as Exclude<McpDecl, string>);
  const name = typeof d === "string" ? d : d.name;
  return fromRegistry(
    await show(
      name,
      typeof d === "string" ? "latest" : (d.version ?? "latest"),
    ),
    typeof d === "string" ? undefined : d,
  );
}

// ---- config files ----

function toFormat(s: Server, f: McpFormat): unknown {
  if (f === "opencode")
    return s.type === "stdio"
      ? {
          type: "local",
          command: [s.command, ...s.args],
          ...(Object.keys(s.env).length && { environment: s.env }),
        }
      : {
          type: "remote",
          url: s.url,
          ...(Object.keys(s.headers).length && { headers: s.headers }),
        };
  if (s.type === "stdio")
    return {
      ...(f === "servers" && { type: "stdio" }),
      command: s.command,
      args: s.args,
      ...(Object.keys(s.env).length && { env: s.env }),
    };
  return {
    type: s.type,
    url: s.url,
    ...(Object.keys(s.headers).length && { headers: s.headers }),
  };
}

const jsonKey: Record<Exclude<McpFormat, "codex">, string> = {
  mcpServers: "mcpServers",
  servers: "servers",
  opencode: "mcp",
};

const tomlStr = (s: string) => JSON.stringify(s);
const tomlTable = (name: string, s: Server) => {
  const key = /^[A-Za-z0-9_-]+$/.test(name) ? name : tomlStr(name);
  if (s.type !== "stdio")
    return `[mcp_servers.${key}]\nurl = ${tomlStr(s.url)}\n`;
  const lines = [
    `[mcp_servers.${key}]`,
    `command = ${tomlStr(s.command)}`,
    `args = [${s.args.map(tomlStr).join(", ")}]`,
  ];
  if (Object.keys(s.env).length)
    lines.push(
      `env = { ${Object.entries(s.env)
        .map(
          ([k, v]) =>
            `${/^[A-Za-z0-9_-]+$/.test(k) ? k : tomlStr(k)} = ${tomlStr(v)}`,
        )
        .join(", ")} }`,
    );
  return `${lines.join("\n")}\n`;
};

/** Drop `[mcp_servers.<name>]` tables (and their subtables) for `names` from TOML text. */
function dropToml(text: string, names: Set<string>): string {
  const out: string[] = [];
  let skip = false;
  for (const line of text.split("\n")) {
    const h = /^\s*\[\[?\s*mcp_servers\.("?)([^\]".]+)\1/.exec(line);
    if (/^\s*\[/.test(line)) skip = !!h && names.has(h[2]!);
    if (!skip) out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n");
}

/**
 * Write `servers` into `file` (format `f`), removing `drop` (servers apm wrote before and no longer declares).
 * A server of the same name that apm did not write is kept unless `force`; returns the names written.
 */
export async function writeConfig(
  file: string,
  f: McpFormat,
  servers: Map<string, Server>,
  o: {
    owned: Set<string>;
    force?: boolean;
    warn: (m: string) => void;
    dryRun?: boolean;
  },
): Promise<string[]> {
  const written: string[] = [];
  const exists = existsSync(file);
  if (f === "codex") {
    let text = exists ? await Bun.file(file).text() : "";
    const current = exists
      ? ((Bun.TOML.parse(text) as { mcp_servers?: Record<string, unknown> })
          .mcp_servers ?? {})
      : {};
    const ours = new Set([...o.owned].filter((n) => n in current));
    for (const n of servers.keys()) {
      if (n in current && !o.owned.has(n) && !o.force)
        o.warn(`${file}: server ${n} exists and apm did not write it; kept`);
      else {
        ours.add(n);
        written.push(n);
      }
    }
    text = dropToml(text, ours).trimEnd();
    for (const n of written) text += `\n\n${tomlTable(n, servers.get(n)!)}`;
    if (!o.dryRun && (exists || written.length)) {
      await mkdir(dirname(file), { recursive: true });
      await Bun.write(file, `${text.trim()}\n`);
    }
    return written;
  }
  const doc = exists
    ? ((Bun.JSONC.parse(await Bun.file(file).text()) ?? {}) as Record<
        string,
        any
      >)
    : {};
  const k = jsonKey[f];
  const table: Record<string, unknown> = (doc[k] ??= {});
  for (const n of o.owned) if (!servers.has(n)) delete table[n];
  for (const [n, s] of servers) {
    if (n in table && !o.owned.has(n) && !o.force) {
      o.warn(`${file}: server ${n} exists and apm did not write it; kept`);
      continue;
    }
    table[n] = toFormat(s, f);
    written.push(n);
  }
  if (!o.dryRun && (exists || written.length)) {
    await mkdir(dirname(file), { recursive: true });
    await Bun.write(file, `${JSON.stringify(doc, null, 2)}\n`);
  }
  return written;
}

/** The MCP config file of a target at project or user scope. */
export function configFile(t: TargetName, root: string, user: boolean) {
  const tgt = TARGETS[t] as {
    mcp?: { file: string; format: McpFormat };
    userMcp?: { file: string; format: McpFormat };
  };
  const m = user ? (tgt.userMcp ?? tgt.mcp) : tgt.mcp;
  return m ? { file: join(root, m.file), format: m.format } : undefined;
}
