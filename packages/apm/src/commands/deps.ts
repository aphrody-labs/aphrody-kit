// Project and dependency commands: init, install, uninstall, update, prune, lock, deps, outdated, view, find,
// export-patch, targets.
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import {
  confirm,
  DRY,
  GLOBAL,
  JSON_OPT,
  str,
  strs,
  table,
  TARGET,
  UsageError,
  VERBOSE,
  YES,
  type Cmd,
  type Ctx,
} from "../command.ts";
import { tags, refs } from "../git.ts";
import {
  install,
  orphans,
  scope,
  type InstallOptions,
  type Report,
} from "../install.ts";
import { hashFile, readLock, type Lock, type LockedDep } from "../lockfile.ts";
import {
  addDep,
  deps,
  manifestTargets,
  MODULES,
  nameOf,
  readManifest,
  removeDeps,
  requireManifest,
  writeManifest,
  type Manifest,
  type McpDecl,
} from "../manifest.ts";
import { plugin } from "../marketplace.ts";
import { bundleDep } from "../pack.ts";
import { runLifecycle } from "../lifecycle.ts";
import { discover, files as primFiles } from "../primitives.ts";
import { display, key, parseDep, type Dep } from "../ref.ts";
import { get } from "../store.ts";
import {
  detect,
  parseTargets,
  resolveTargets,
  TARGETS,
  type TargetName,
} from "../targets.ts";

const short = (sha?: string) => sha?.slice(0, 7) ?? "";

function printReport(c: Ctx, r: Report, verb = "Installed") {
  const v = c.values.verbose;
  const dry = c.values["dry-run"] ? " (dry run)" : "";
  for (const n of r.nodes) {
    const prev = r.previous?.dependencies.find((d) => d.key === n.key);
    const change = !prev
      ? "+"
      : prev.resolved_commit !== n.remote?.sha
        ? "~"
        : " ";
    if (v || change !== " ")
      c.out(
        `${change} ${n.key}${n.remote ? ` ${n.remote.ref}@${short(n.remote.sha)}` : ""}${n.depth > 1 ? ` (via ${n.parent})` : ""}`,
      );
  }
  // (an --only mcp run carries the previous graph over unresolved: nothing was removed)
  if (r.lock.dependencies !== r.previous?.dependencies)
    for (const d of r.previous?.dependencies ?? [])
      if (!r.nodes.some((n) => n.key === d.key)) c.out(`- ${d.key}`);
  if (r.removed.length) {
    c.out(`Cleaned ${r.removed.length} stale deployed file(s):`);
    for (const p of r.removed) c.out(`  ${p}`);
  }
  if (v) for (const p of r.deployed) c.out(`  ${p}`);
  for (const s of r.skipped) c.err(`skipped ${s.what} of ${s.key}: ${s.why}`);
  c.out(
    `${verb} ${r.nodes.length} package(s), ${r.deployed.length} file(s), ${r.mcp.length} MCP server(s) → ${r.targets.join(", ")}${dry}`,
  );
}

const common = (c: Ctx): InstallOptions => ({
  scope: scope(!!c.values.global),
  targets: parseTargets(str(c.values.target)),
  dryRun: !!c.values["dry-run"],
  force: !!c.values.force,
  policy: str(c.values.policy),
  trustTransitiveMcp: !!c.values["trust-transitive-mcp"],
});

const kv = (list: string[], what: string) =>
  Object.fromEntries(
    list.map((s) => {
      const i = s.indexOf("=");
      if (i < 1) throw new UsageError(`${what} ${s}: expected KEY=VALUE`);
      return [s.slice(0, i), s.slice(i + 1)];
    }),
  );

/** `--mcp NAME` (and `mcp install`): the declaration the flags describe. */
export function mcpFromFlags(c: Ctx, name: string): McpDecl {
  const env = kv(strs(c.values.env), "--env");
  const headers = kv(strs(c.values.header), "--header");
  const url = str(c.values.url);
  const transport = str(c.values.transport) as Exclude<
    McpDecl,
    string
  >["transport"];
  if (c.rest.length)
    return {
      name,
      registry: false,
      transport: "stdio",
      command: c.rest[0]!,
      args: c.rest.slice(1),
      ...(Object.keys(env).length && { env }),
    };
  if (url)
    return {
      name,
      registry: false,
      transport: transport ?? "streamable-http",
      url,
      ...(Object.keys(headers).length && { headers }),
    };
  const version = str(c.values["mcp-version"]);
  const targets = parseTargets(str(c.values.target));
  if (
    !transport &&
    !version &&
    !Object.keys(env).length &&
    !Object.keys(headers).length
  )
    return name;
  return {
    name,
    ...(transport && { transport }),
    ...(version && { version }),
    ...(Object.keys(env).length && { env }),
    ...(Object.keys(headers).length && { headers }),
    ...(targets && { targets }),
  };
}

/** Declarations for `install PKGS` (object form when --skill/--alias asks for it). */
function declare(spec: string, c: Ctx, root: string): Dep {
  const d = parseDep(spec, root);
  const skills = strs(c.values.skill);
  const alias = str(c.values.alias);
  if (!skills.length && !alias) return d;
  const base =
    d.kind === "local"
      ? { path: d.local }
      : d.kind === "marketplace"
        ? {
            name: d.name,
            marketplace: d.marketplace,
            ...(d.ref && { ref: d.ref }),
          }
        : {
            git: display({ ...d, ref: undefined, path: undefined }),
            ...(d.path && { path: d.path }),
            ...(d.ref && { ref: d.ref }),
          };
  return parseDep(
    { ...base, ...(skills.length && { skills }), ...(alias && { alias }) },
    root,
  );
}

const INSTALL_OPTS = {
  global: GLOBAL,
  target: TARGET,
  dev: {
    type: "boolean",
    short: "D",
    help: "Add to devDependencies (excluded from bundles)",
  },
  "dry-run": DRY,
  force: {
    type: "boolean",
    short: "f",
    help: "Overwrite files and MCP entries apm did not write",
  },
  frozen: {
    type: "boolean",
    help: "Install exactly apm.lock.yaml; fail if apm.yml disagrees (CI)",
  },
  update: { type: "boolean", help: "Deprecated: use `agentkit apm update`" },
  refresh: {
    type: "boolean",
    help: "Re-resolve mutable refs (branches, HEAD) from upstream",
  },
  only: { type: "string", arg: "apm|mcp", help: "Run one phase only" },
  prod: { type: "boolean", help: "Skip devDependencies" },
  skill: {
    type: "string",
    multiple: true,
    arg: "NAME",
    help: "Deploy only this skill of the package (`*` for all)",
  },
  alias: {
    type: "string",
    arg: "NAME",
    help: "Install directory name under apm_modules/",
  },
  mcp: {
    type: "string",
    arg: "NAME",
    help: "Add an MCP server (registry name, or self-defined with --url or -- CMD...)",
  },
  transport: {
    type: "string",
    arg: "T",
    help: "MCP transport: stdio, sse, http, streamable-http",
  },
  url: { type: "string", help: "MCP server URL (self-defined remote server)" },
  env: {
    type: "string",
    multiple: true,
    arg: "K=V",
    help: "MCP server environment variable",
  },
  header: {
    type: "string",
    multiple: true,
    arg: "K=V",
    help: "MCP server HTTP header",
  },
  "mcp-version": {
    type: "string",
    arg: "V",
    help: "MCP registry server version",
  },
  "trust-transitive-mcp": {
    type: "boolean",
    help: "Deploy self-defined MCP servers declared by dependencies",
  },
  policy: {
    type: "string",
    arg: "SOURCE",
    help: "Policy file, URL, owner/repo, `org`, or `none`",
  },
  verbose: VERBOSE,
} satisfies Cmd["options"];

export async function runInstall(c: Ctx): Promise<number> {
  const o = common(c);
  const root = o.scope.root;
  if (c.values.update)
    c.err("--update is deprecated: use `agentkit apm update`");
  let m = await readManifest(root);
  const specs = c.positionals;
  const mcpName = str(c.values.mcp);
  let changed = false;
  if (!m && (specs.length || mcpName)) {
    if (!o.dryRun) await mkdir(root, { recursive: true });
    m = {
      name: nameOf(root),
      version: "0.1.0",
      dependencies: { apm: [], mcp: [] },
    };
    changed = true;
  }
  if (!m)
    throw new Error(
      `no apm.yml in ${root} (agentkit apm init, or agentkit apm install <pkg>)`,
    );
  for (const s of specs) {
    // a plugin bundle (dir or .tar.gz from `pack`) installs as a local package
    const bundle = await bundleDep(s, root);
    const rel = bundle && relative(root, bundle).replaceAll("\\", "/");
    const d = declare(
      rel === undefined ? s : rel.startsWith("../") ? rel : `./${rel}`,
      c,
      root,
    );
    if (addDep(m, d, !!c.values.dev)) changed = true;
    else c.out(`${display(d)}: already in apm.yml`);
  }
  if (mcpName) {
    const decl = mcpFromFlags(c, mcpName);
    const block = (m[c.values.dev ? "devDependencies" : "dependencies"] ??= {});
    const list = (block.mcp ??= []);
    const i = list.findIndex(
      (x) => (typeof x === "string" ? x : x.name) === mcpName,
    );
    if (i >= 0 && JSON.stringify(list[i]) === JSON.stringify(decl))
      c.out(`${mcpName}: already in apm.yml`);
    else {
      if (i >= 0) list[i] = decl;
      else list.push(decl);
      changed = true;
    }
  }
  const only = str(c.values.only);
  if (only && only !== "apm" && only !== "mcp")
    throw new UsageError("--only takes apm or mcp");
  if (!o.dryRun) await runLifecycle(root, "pre-install", { packages: specs });
  const r = await install({
    ...o,
    manifest: m,
    frozen: !!c.values.frozen,
    update: !!(c.values.refresh || c.values.update),
    only: only as "apm" | "mcp" | undefined,
    prod: !!c.values.prod,
  });
  if (changed && !o.dryRun) await writeManifest(root, m);
  if (!o.dryRun)
    await runLifecycle(root, "post-install", {
      packages: r.nodes.map((n) => n.key),
    });
  printReport(c, r);
  return 0;
}

/** Declared dependencies that `spec` names: key, display form, declared path, `_local/x`, alias, repo. */
function matching(m: Manifest, root: string, spec: string): Dep[] {
  const s = spec.split("#", 1)[0]!;
  return deps(m, root).filter((d) => {
    const names = [
      key(d),
      display({ ...d, ref: undefined }),
      d.local,
      d.alias,
      d.repo,
      d.kind === "marketplace" ? `${d.name}@${d.marketplace}` : undefined,
      d.abs && resolve(root, s) === d.abs ? s : undefined,
    ];
    return names.some((n) => n && n.toLowerCase() === s.toLowerCase());
  });
}

async function runUninstall(c: Ctx): Promise<number> {
  const o = common(c);
  const m = await requireManifest(o.scope.root);
  if (!c.positionals.length) throw new UsageError("name at least one package");
  const gone: Dep[] = [];
  for (const spec of c.positionals) {
    const hits = matching(m, o.scope.root, spec);
    if (!hits.length) throw new Error(`${spec}: not in apm.yml`);
    if (hits.length > 1)
      throw new Error(
        `${spec}: names ${hits.map(display).join(", ")}; use the exact declaration`,
      );
    const k = key(hits[0]!);
    gone.push(...removeDeps(m, o.scope.root, (d) => key(d) === k));
  }
  // MCP servers can be uninstalled by name too
  for (const spec of c.positionals)
    for (const section of ["dependencies", "devDependencies"] as const) {
      const list = m[section]?.mcp;
      if (list)
        m[section]!.mcp = list.filter(
          (x) => (typeof x === "string" ? x : x.name) !== spec,
        );
    }
  if (!o.dryRun)
    await runLifecycle(o.scope.root, "pre-uninstall", {
      packages: c.positionals,
    });
  const r = await install({ ...o, manifest: m });
  if (!o.dryRun) {
    await writeManifest(o.scope.root, m);
    await runLifecycle(o.scope.root, "post-uninstall", {
      packages: c.positionals,
    });
  }
  c.out(`Removed ${gone.map(display).join(", ")}`);
  printReport(c, r, "Kept");
  return 0;
}

type Plan = {
  added: string[];
  updated: string[];
  removed: string[];
  unchanged: string[];
};
function plan(prev: Lock | undefined, next: Report["nodes"]): Plan {
  const p: Plan = { added: [], updated: [], removed: [], unchanged: [] };
  for (const n of next) {
    const old = prev?.dependencies.find((d) => d.key === n.key);
    if (!old)
      p.added.push(`${n.key} ${n.remote ? short(n.remote.sha) : ""}`.trim());
    else if (old.resolved_commit !== n.remote?.sha)
      p.updated.push(
        `${n.key} ${short(old.resolved_commit)} → ${short(n.remote?.sha)}`,
      );
    else p.unchanged.push(n.key);
  }
  for (const d of prev?.dependencies ?? [])
    if (!next.some((n) => n.key === d.key)) p.removed.push(d.key);
  return p;
}

async function runUpdate(c: Ctx): Promise<number> {
  const o = common(c);
  const m = await requireManifest(o.scope.root);
  const only = c.positionals.length
    ? new Set(
        c.positionals.flatMap((s) => {
          const hits = matching(m, o.scope.root, s);
          if (!hits.length) throw new Error(`${s}: not in apm.yml`);
          return hits.map(key);
        }),
      )
    : true;
  const preview = await install({
    ...o,
    manifest: m,
    update: only,
    dryRun: true,
  });
  const p = plan(preview.previous, preview.nodes);
  for (const [label, list] of Object.entries(p))
    if (list.length && (label !== "unchanged" || c.values.verbose))
      c.out(`${label}:\n${list.map((l) => `  ${l}`).join("\n")}`);
  if (!p.added.length && !p.updated.length && !p.removed.length) {
    c.out("Everything is up to date");
    if (o.dryRun) return 0;
  }
  if (o.dryRun) return 0;
  if (
    !c.values.yes &&
    process.stdin.isTTY &&
    (p.updated.length || p.removed.length) &&
    !confirm("Apply these changes?")
  )
    return 1;
  await runLifecycle(o.scope.root, "pre-update", { packages: c.positionals });
  printReport(c, await install({ ...o, manifest: m, update: only }), "Updated");
  await runLifecycle(o.scope.root, "post-update", { packages: c.positionals });
  return 0;
}

async function runPrune(c: Ctx): Promise<number> {
  const root = scope(!!c.values.global).root;
  const lock = await readLock(root);
  const list = await orphans(root, lock);
  for (const p of list) {
    c.out(
      `${c.values["dry-run"] ? "would remove" : "removed"} ${MODULES}/${p}`,
    );
    if (!c.values["dry-run"])
      await rm(join(root, MODULES, p), { recursive: true, force: true });
  }
  if (!list.length) c.out("Nothing to prune");
  return 0;
}

// ---- lock ----

function purl(d: LockedDep): string {
  if (d.source === "local")
    return `pkg:generic/${encodeURIComponent(d.key.replace(/^_local\//, ""))}`;
  const repo = d.repo_url
    .replace(/^https?:\/\/[^/]+\//, "")
    .replace(/\.git$/, "");
  const sub = d.virtual_path ? `#${d.virtual_path}` : "";
  if (!d.host)
    return `pkg:github/${repo.toLowerCase()}@${d.resolved_commit}${sub}`;
  return `pkg:generic/${encodeURIComponent(repo.split("/").at(-1)!)}@${d.resolved_commit}?vcs_url=${encodeURIComponent(`git+${d.repo_url}`)}${sub}`;
}

export function sbom(
  lock: Lock,
  m: Manifest | undefined,
  format: string,
): string {
  if (format === "spdx")
    return JSON.stringify(
      {
        spdxVersion: "SPDX-2.3",
        dataLicense: "CC0-1.0",
        SPDXID: "SPDXRef-DOCUMENT",
        name: m?.name ?? "apm-project",
        documentNamespace: `https://agentkit.local/spdx/${m?.name ?? "project"}-${Bun.randomUUIDv7()}`,
        creationInfo: {
          created: new Date().toISOString(),
          creators: ["Tool: agentkit-apm"],
        },
        packages: lock.dependencies.map((d, i) => ({
          SPDXID: `SPDXRef-Package-${i}`,
          name: d.name ?? d.key,
          versionInfo: d.version ?? d.resolved_commit ?? "",
          downloadLocation: d.source === "local" ? "NOASSERTION" : d.repo_url,
          licenseDeclared: "NOASSERTION",
          externalRefs: [
            {
              referenceCategory: "PACKAGE-MANAGER",
              referenceType: "purl",
              referenceLocator: purl(d),
            },
          ],
          ...(d.content_hash && {
            checksums: [
              {
                algorithm: "SHA256",
                checksumValue: d.content_hash.replace(/^sha256:/, ""),
              },
            ],
          }),
        })),
      },
      null,
      2,
    );
  const components = lock.dependencies.map((d) => ({
    type: "library",
    "bom-ref": d.key,
    name: d.name ?? d.key,
    version: d.version ?? short(d.resolved_commit),
    purl: purl(d),
    ...(d.content_hash && {
      hashes: [
        { alg: "SHA-256", content: d.content_hash.replace(/^sha256:/, "") },
      ],
    }),
    properties: [
      { name: "apm:depth", value: String(d.depth) },
      ...(d.resolved_ref ? [{ name: "apm:ref", value: d.resolved_ref }] : []),
    ],
  }));
  if (format === "json")
    return JSON.stringify(
      lock.dependencies.map((d) => ({
        key: d.key,
        purl: purl(d),
        commit: d.resolved_commit,
        hash: d.content_hash,
        depth: d.depth,
      })),
      null,
      2,
    );
  return JSON.stringify(
    {
      bomFormat: "CycloneDX",
      specVersion: "1.6",
      version: 1,
      metadata: {
        tools: [{ name: "agentkit-apm" }],
        component: {
          type: "application",
          name: m?.name ?? "apm-project",
          version: m?.version,
        },
      },
      components,
      dependencies: lock.dependencies.map((d) => ({
        ref: d.key,
        dependsOn: lock.dependencies
          .filter((x) => x.resolved_by === d.key)
          .map((x) => x.key),
      })),
    },
    null,
    2,
  );
}

// ---- deps ----

async function lockOrDie(root: string) {
  const lock = await readLock(root);
  if (!lock) throw new Error("no apm.lock.yaml (agentkit apm install)");
  return lock;
}

async function depsList(c: Ctx) {
  const root = scope(!!c.values.global).root;
  const lock = await lockOrDie(root);
  const m = await readManifest(root);
  const declared = new Set(m ? deps(m, root).map(key) : []);
  if (c.values.json) return c.out(JSON.stringify(lock.dependencies, null, 2));
  const rows = lock.dependencies.map((d) => [
    d.key,
    d.resolved_ref ?? (d.source === "local" ? "local" : ""),
    short(d.resolved_commit),
    d.depth === 1
      ? declared.has(d.key)
        ? "direct"
        : "orphan"
      : `via ${d.resolved_by}`,
    d.dev ? "dev" : "",
    String(d.deployed_files.length),
    existsSync(join(root, MODULES, d.install_path)) ? "" : "missing",
  ]);
  c.out(
    table(rows, ["PACKAGE", "REF", "COMMIT", "SOURCE", "", "FILES", ""]) ||
      "No dependencies",
  );
}

function treeLines(
  lock: Lock,
  parent: string | undefined,
  prefix: string,
  seen: Set<string>,
): string[] {
  const kids = lock.dependencies.filter((d) =>
    parent ? d.resolved_by === parent : d.depth === 1,
  );
  return kids.flatMap((d, i) => {
    const last = i === kids.length - 1;
    const line = `${prefix}${last ? "└── " : "├── "}${d.key}${d.resolved_commit ? ` @${short(d.resolved_commit)}` : ""}${seen.has(d.key) ? " (circular)" : ""}`;
    if (seen.has(d.key)) return [line];
    return [
      line,
      ...treeLines(
        lock,
        d.key,
        `${prefix}${last ? "    " : "│   "}`,
        new Set([...seen, d.key]),
      ),
    ];
  });
}

/** The chain from a direct dependency down to `spec` (each package records the one that pulled it in). */
export function why(lock: Lock, spec: string): string[] {
  let d = lock.dependencies.find(
    (x) => x.key === spec || x.name === spec || x.key.endsWith(`/${spec}`),
  );
  if (!d) throw new Error(`${spec}: not installed`);
  const chain = [d.key];
  while (d.resolved_by && !chain.includes(d.resolved_by)) {
    const parent: LockedDep | undefined = lock.dependencies.find(
      (x) => x.key === d!.resolved_by,
    );
    if (!parent) break;
    chain.unshift(parent.key);
    d = parent;
  }
  return chain;
}

// ---- view / find ----

async function viewPkg(c: Ctx): Promise<number> {
  const file = str(c.values.file);
  const root = scope(!!c.values.global).root;
  if (file) return viewFile(c, root, file);
  const [spec, field] = c.positionals;
  if (!spec) throw new UsageError("name a package (or --file PATH)");
  const d0 = parseDep(spec, root);
  if (d0.kind === "marketplace") {
    const p = await plugin(d0.name!, d0.marketplace!);
    c.out(
      field ? JSON.stringify(p[field] ?? null) : JSON.stringify(p, null, 2),
    );
    return 0;
  }
  const lock = await readLock(root);
  const locked = lock?.dependencies.find(
    (d) => d.key === key(d0) || d.key === spec || d.name === spec,
  );
  if (
    field === "versions" ||
    field === "refs" ||
    (!locked && d0.kind === "git")
  ) {
    const all = await refs(d0);
    const versions = (await tags(d0))
      .filter((t) => Bun.semver.satisfies(t.replace(/^v/, ""), "*"))
      .sort((a, b) =>
        Bun.semver.order(b.replace(/^v/, ""), a.replace(/^v/, "")),
      );
    if (field === "versions")
      return (c.out(versions.join("\n") || "(no semver tags)"), 0);
    c.out(
      `${key(d0)}\n  HEAD ${short(all.get("HEAD"))}\n  branches: ${[
        ...all.keys(),
      ]
        .filter((k) => k.startsWith("refs/heads/"))
        .map((k) => k.slice(11))
        .join(", ")}\n  tags: ${versions.slice(0, 20).join(", ") || "none"}`,
    );
    return 0;
  }
  if (!locked) throw new Error(`${spec}: not installed`);
  const m = await readManifest(join(root, MODULES, locked.install_path)).catch(
    () => undefined,
  );
  const info: Record<string, unknown> = {
    ...locked,
    description: m?.description,
    author: m?.author,
    license: m?.license,
  };
  if (field)
    return (
      c.out(
        typeof info[field] === "object"
          ? JSON.stringify(info[field], null, 2)
          : String(info[field] ?? ""),
      ),
      0
    );
  if (c.values.json) return (c.out(JSON.stringify(info, null, 2)), 0);
  c.out(
    table(
      Object.entries(info)
        .filter(
          ([k, v]) =>
            v !== undefined && k !== "deployed_files" && k !== "hooks",
        )
        .map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v)]),
    ),
  );
  c.out(
    `deployed_files:\n${locked.deployed_files.map((f) => `  ${f}`).join("\n")}`,
  );
  return 0;
}

async function fileStatus(
  deployRoot: string,
  lock: Lock,
  path: string,
): Promise<string> {
  const abs = join(deployRoot, path);
  if (!existsSync(abs)) return "missing";
  const want = lock.file_hashes?.[path];
  if (!want) return "unverifiable";
  return (await hashFile(abs)) === want ? "matches" : "modified";
}

/** Deployed paths that cover `path` (the path itself, or a skill directory holding it). */
const owners = (lock: Lock, path: string) => {
  const p = path.replace(/^\.\//, "");
  const hit = (f: string) =>
    f === p || (f.endsWith("/") && p.startsWith(f)) || f === `${p}/`;
  return [
    ...lock.dependencies
      .filter((d) => d.deployed_files.some(hit))
      .map((d) => ({
        key: d.key,
        ref: d.resolved_ref,
        commit: d.resolved_commit,
      })),
    ...((lock.local_deployed_files ?? []).some(hit)
      ? [{ key: ".", ref: undefined, commit: undefined }]
      : []),
  ];
};

async function viewFile(c: Ctx, root: string, path: string): Promise<number> {
  const s = scope(!!c.values.global);
  const lock = await readLock(root);
  if (!lock) {
    c.err("no apm.lock.yaml");
    return 2;
  }
  const rel = relative(s.deployRoot, resolve(path)).replaceAll("\\", "/");
  const who = owners(lock, rel);
  if (!who.length) {
    c.out(`${rel}: not deployed by apm`);
    return 1;
  }
  const status = await fileStatus(s.deployRoot, lock, rel);
  if (c.values.json)
    c.out(JSON.stringify({ path: rel, owners: who, status }, null, 2));
  else
    c.out(
      `${rel}  ${status}\n${who.map((w) => `  ${w.key}${w.ref ? ` ${w.ref}@${short(w.commit)}` : ""}`).join("\n")}`,
    );
  return 0;
}

async function runFind(c: Ctx): Promise<number> {
  const s = scope(!!c.values.global);
  const lock = await lockOrDie(s.root);
  const [path] = c.positionals;
  if (!path) throw new UsageError("name a deployed path");
  const rel = relative(s.deployRoot, resolve(path)).replaceAll("\\", "/");
  const who = owners(lock, rel);
  if (!who.length) {
    c.out(`${rel}: no package deployed it`);
    return 1;
  }
  for (const w of who)
    c.out(`${w.key}${w.ref ? ` ${w.ref}@${short(w.commit)}` : ""}`);
  return 0;
}

// ---- outdated ----

async function runOutdated(c: Ctx): Promise<number> {
  const root = scope(!!c.values.global).root;
  const lock = await lockOrDie(root);
  const rows: string[][] = [];
  const json: unknown[] = [];
  for (const d of lock.dependencies) {
    if (d.source === "local" || !d.resolved_commit) continue;
    if (!c.values.all && d.depth > 1) continue;
    const dep = parseDep(
      d.repo_url.startsWith("file:") || d.repo_url.includes("://")
        ? d.repo_url
        : d.key,
    );
    let all: Map<string, string>;
    try {
      all = await refs(dep);
    } catch (e) {
      rows.push([
        d.key,
        d.resolved_ref ?? "",
        short(d.resolved_commit),
        "?",
        "?",
        (e as Error).message.split("\n")[0]!,
      ]);
      continue;
    }
    const semverTags = [...all.keys()]
      .filter((k) => k.startsWith("refs/tags/"))
      .map((k) => k.slice(10))
      .filter((t) => /^v?\d+\.\d+\.\d+/.test(t))
      .sort((a, b) =>
        Bun.semver.order(b.replace(/^v/, ""), a.replace(/^v/, "")),
      );
    const latest = semverTags[0] ?? "";
    const ref = d.resolved_ref ?? "HEAD";
    const isTag = all.has(`refs/tags/${ref}`);
    const upstream =
      ref === "HEAD"
        ? all.get("HEAD")
        : (all.get(`refs/heads/${ref}`) ?? all.get(`refs/tags/${ref}`));
    let status = "up to date";
    if (
      isTag &&
      latest &&
      latest !== ref &&
      Bun.semver.order(latest.replace(/^v/, ""), ref.replace(/^v/, "")) > 0
    )
      status = "newer tag";
    else if (!isTag && upstream && upstream !== d.resolved_commit)
      status = "behind";
    else if (/^[0-9a-f]{7,40}$/.test(ref)) status = "pinned";
    json.push({
      package: d.key,
      ref,
      current: d.resolved_commit,
      upstream,
      latest,
      status,
    });
    if (status !== "up to date" || c.values.verbose)
      rows.push([
        d.key,
        ref,
        short(d.resolved_commit),
        isTag ? latest || ref : short(upstream),
        latest,
        status,
      ]);
  }
  if (c.values.json) return (c.out(JSON.stringify(json, null, 2)), 0);
  c.out(
    rows.length
      ? table(rows, ["PACKAGE", "REF", "CURRENT", "WANTED", "LATEST", "STATUS"])
      : "All dependencies are up to date",
  );
  return 0;
}

// ---- export-patch ----

async function runExportPatch(c: Ctx): Promise<number> {
  const s = scope(!!c.values.global);
  const lock = await lockOrDie(s.root);
  const outDir = resolve(str(c.values.output) ?? "patches");
  const only = c.positionals.length ? new Set(c.positionals) : undefined;
  let count = 0;
  for (const d of lock.dependencies) {
    if (only && !only.has(d.key) && !only.has(d.name ?? "")) continue;
    const pkgDir = join(s.root, MODULES, d.install_path);
    if (!existsSync(pkgDir)) continue;
    const prims = await discover(pkgDir);
    const patches: string[] = [];
    const skipped: string[] = [];
    for (const f of d.deployed_files) {
      if (f.endsWith("/")) {
        const name = basename(f.slice(0, -1));
        const skill = prims.find((p) => p.kind === "skill" && p.name === name);
        if (!skill) continue;
        for (const rel of await primFiles(skill)) {
          const deployedFile = join(s.deployRoot, f, rel);
          const src = join(skill.path, rel);
          const a = existsSync(src) ? await Bun.file(src).text() : "";
          const b = existsSync(deployedFile)
            ? await Bun.file(deployedFile).text()
            : "";
          if (a === b) continue;
          const srcRel = relative(pkgDir, src).replaceAll("\\", "/");
          patches.push(
            Bun.diff.createPatch(a, b, {
              oldFileName: `a/${d.virtual_path ? `${d.virtual_path}/` : ""}${srcRel}`,
              newFileName: `b/${d.virtual_path ? `${d.virtual_path}/` : ""}${srcRel}`,
            }),
          );
        }
        continue;
      }
      const cmd = prims.find(
        (p) =>
          (p.kind === "prompt" || p.kind === "command") &&
          f.endsWith(
            `/${p.name}${f.endsWith(".prompt.md") ? ".prompt.md" : ".md"}`,
          ) &&
          !f.includes("/agents/") &&
          !f.includes("/rules/") &&
          !f.includes("/instructions/"),
      );
      if (!cmd) {
        skipped.push(`${f} (transformed on deploy)`);
        continue;
      }
      const a = await Bun.file(cmd.path).text();
      const b = existsSync(join(s.deployRoot, f))
        ? await Bun.file(join(s.deployRoot, f)).text()
        : "";
      if (a === b) continue;
      const srcRel = relative(pkgDir, cmd.path).replaceAll("\\", "/");
      patches.push(
        Bun.diff.createPatch(a, b, {
          oldFileName: `a/${srcRel}`,
          newFileName: `b/${srcRel}`,
        }),
      );
    }
    for (const sk of skipped) if (c.values.verbose) c.err(`skipped ${sk}`);
    if (!patches.length) continue;
    const name = `${d.key.replaceAll("/", "-")}@${d.resolved_ref ?? short(d.content_hash.replace("sha256:", ""))}.patch`;
    const header = `# agentkit apm export-patch\n# package: ${d.key}\n# base: ${d.resolved_commit ?? d.content_hash}\n`;
    if (c.values["dry-run"]) c.out(`${header}${patches.join("")}`);
    else {
      await mkdir(outDir, { recursive: true });
      await Bun.write(join(outDir, name), `${header}${patches.join("")}`);
      c.out(`${join(relative(process.cwd(), outDir) || ".", name)}`);
    }
    count++;
  }
  if (!count) c.out("No local edits to apm-managed files");
  return 0;
}

// ---- init / targets ----

async function runInit(c: Ctx): Promise<number> {
  const [name] = c.positionals;
  if (
    name !== undefined &&
    (!name.trim() || /[\\/]/.test(name) || name === "..")
  )
    throw new UsageError(
      `project name ${JSON.stringify(name)}: no path separators`,
    );
  const root = name ? resolve(name) : process.cwd();
  if (c.values.discover) return discoverContent(c, root);
  if (existsSync(join(root, "apm.yml")) && !c.values.force) {
    c.out(`${join(root, "apm.yml")} exists (--force replaces it)`);
    return 1;
  }
  await mkdir(root, { recursive: true });
  const detected = detect(root);
  const m: Manifest = {
    name: name ?? nameOf(root),
    version: "0.1.0",
    description: str(c.values.description) ?? "",
    ...(detected.length && { targets: detected }),
    scripts: {},
    dependencies: { apm: [], mcp: [] },
  };
  await writeManifest(root, m);
  const { gitignore } = await import("../install.ts");
  await gitignore(root);
  c.out(
    `Created ${relative(process.cwd(), join(root, "apm.yml")) || "apm.yml"}${detected.length ? ` (targets: ${detected.join(", ")})` : ""}`,
  );
  return 0;
}

/** `init --discover`: agent content already in the project, by target (read-only). */
async function discoverContent(c: Ctx, root: string): Promise<number> {
  const rows: string[][] = [];
  for (const [t, def] of Object.entries(TARGETS) as [
    TargetName,
    (typeof TARGETS)[TargetName],
  ][]) {
    const dirs = [
      def.skills,
      "agents" in def ? def.agents.dir : undefined,
      "commands" in def ? def.commands.dir : undefined,
      "instructions" in def ? def.instructions.dir : undefined,
    ].filter(Boolean) as string[];
    for (const d of dirs) {
      const abs = join(root, d);
      if (!existsSync(abs)) continue;
      const n = [...new Bun.Glob("*").scanSync({ cwd: abs, onlyFiles: false })]
        .length;
      if (n) rows.push([t, d, String(n)]);
    }
    if (existsSync(join(root, def.context)))
      rows.push([t, def.context, "context (stays in place)"]);
  }
  const own = await discover(root, { apmOnly: true });
  if (own.length) rows.push(["apm", ".apm/", `${own.length} primitive(s)`]);
  c.out(
    rows.length
      ? table(rows, ["TARGET", "PATH", "ENTRIES"])
      : "No agent content found",
  );
  return 0;
}

async function runTargets(c: Ctx): Promise<number> {
  const s = scope(!!c.values.global);
  const m = await readManifest(s.root).catch(() => undefined);
  const r = resolveTargets({
    cli: parseTargets(str(c.values.target)),
    manifest: m ? manifestTargets(m) : undefined,
    root: s.deployRoot,
    fallback: get("target"),
  });
  if (c.values.json) return (c.out(JSON.stringify(r)), 0);
  c.out(`targets: ${r.targets.join(", ")} (${r.source})`);
  const rows = (Object.keys(TARGETS) as TargetName[]).map((t) => {
    const hits = TARGETS[t].detect.filter((p) =>
      existsSync(join(s.deployRoot, p)),
    );
    return [r.targets.includes(t) ? "*" : " ", t, hits.join(", ") || "-"];
  });
  c.out(table(rows, ["", "TARGET", "SIGNALS"]));
  return 0;
}

export const commands: Record<string, Cmd> = {
  init: {
    summary:
      "Create apm.yml (in NAME/ when given); --discover lists the agent content already in the project",
    args: "[NAME]",
    options: {
      discover: {
        type: "boolean",
        help: "Report existing agent content; write nothing",
      },
      description: { type: "string", help: "Package description" },
      force: {
        type: "boolean",
        short: "f",
        help: "Replace an existing apm.yml",
      },
      yes: YES,
    },
    run: runInit,
  },
  install: {
    summary:
      "Install apm.yml's packages and MCP servers (adding PKGS first) and deploy them to the targets",
    args: "[PKGS...] [-- MCP_COMMAND...]",
    notes:
      "PKGS: owner/repo[/path][#ref], host/owner/repo, https:// or git@ URLs, ./local/path, a single .agent.md/.prompt.md/.instructions.md, or plugin@marketplace. Locked commits are reused; --refresh re-resolves branches. Files apm did not write are kept unless --force. A dependency's hooks and self-defined MCP servers deploy once approved (`agentkit apm approve`).",
    options: INSTALL_OPTS,
    run: runInstall,
  },
  uninstall: {
    summary:
      "Remove packages (or MCP servers) from apm.yml and everything they deployed",
    args: "PKGS...",
    options: {
      global: GLOBAL,
      target: TARGET,
      "dry-run": DRY,
      verbose: VERBOSE,
    },
    aliases: ["remove", "rm"],
    run: runUninstall,
  },
  update: {
    summary:
      "Re-resolve dependency refs upstream and reinstall; prints the added/updated/removed plan first",
    args: "[PKGS...]",
    options: {
      global: GLOBAL,
      target: TARGET,
      "dry-run": DRY,
      yes: YES,
      force: INSTALL_OPTS.force,
      verbose: VERBOSE,
    },
    run: runUpdate,
  },
  prune: {
    summary: "Remove apm_modules/ packages apm.lock.yaml no longer references",
    options: { global: GLOBAL, "dry-run": DRY },
    run: runPrune,
  },
  lock: {
    summary: "Resolve apm.yml and write apm.lock.yaml without deploying",
    options: {
      global: GLOBAL,
      update: { type: "boolean", help: "Re-resolve mutable refs" },
    },
    async run(c) {
      const o = common(c);
      const r = await install({
        ...o,
        lockOnly: true,
        update: !!c.values.update,
        only: "apm",
      });
      c.out(`Locked ${r.lock.dependencies.length} package(s)`);
    },
    sub: {
      export: {
        summary:
          "Export an SBOM of apm.lock.yaml (CycloneDX 1.6, SPDX 2.3 or JSON); no resolution or network",
        options: {
          global: GLOBAL,
          format: {
            type: "string",
            short: "f",
            arg: "cyclonedx|spdx|json",
            help: "Output format (default cyclonedx)",
          },
          output: {
            type: "string",
            short: "o",
            arg: "PATH",
            help: "Write to a file",
          },
        },
        async run(c) {
          const root = scope(!!c.values.global).root;
          const text = sbom(
            await lockOrDie(root),
            await readManifest(root),
            str(c.values.format) ?? "cyclonedx",
          );
          const o = str(c.values.output);
          if (o) await Bun.write(o, `${text}\n`);
          else c.out(text);
        },
      },
    },
  },
  deps: {
    summary: "Inspect installed dependencies",
    default: "list",
    sub: {
      list: {
        summary:
          "List locked packages: ref, commit, how each got in, files deployed",
        options: { global: GLOBAL, json: JSON_OPT },
        run: depsList,
      },
      tree: {
        summary: "Show the resolved dependency tree",
        options: { global: GLOBAL },
        async run(c) {
          const lock = await lockOrDie(scope(!!c.values.global).root);
          const m = await readManifest(scope(!!c.values.global).root);
          c.out(
            [m?.name ?? ".", ...treeLines(lock, undefined, "", new Set())].join(
              "\n",
            ),
          );
        },
      },
      why: {
        summary:
          "Explain why a package is installed (the chain from a direct dependency)",
        args: "PKG",
        options: { global: GLOBAL },
        async run(c) {
          const [spec] = c.positionals;
          if (!spec) throw new UsageError("name a package");
          const lock = await lockOrDie(scope(!!c.values.global).root);
          c.out(why(lock, spec).join(" → "));
        },
      },
      info: {
        summary: "Package details (alias of view)",
        args: "PKG [FIELD]",
        options: { global: GLOBAL, json: JSON_OPT },
        run: viewPkg,
      },
      clean: {
        summary:
          "Delete apm_modules/ (apm.yml, the lock and deployed files stay; install restores it)",
        options: { global: GLOBAL, yes: YES },
        async run(c) {
          const root = scope(!!c.values.global).root;
          await rm(join(root, MODULES), { recursive: true, force: true });
          c.out(`Removed ${MODULES}/`);
        },
      },
      update: {
        summary: "Deprecated: use `agentkit apm update`",
        args: "[PKGS...]",
        options: { global: GLOBAL, yes: YES, "dry-run": DRY },
        async run(c) {
          c.err("deps update is deprecated: use `agentkit apm update`");
          return runUpdate(c);
        },
      },
    },
  },
  outdated: {
    summary: "Read-only upstream check: newer tags, moved branches",
    options: {
      global: GLOBAL,
      all: { type: "boolean", help: "Include transitive dependencies" },
      json: JSON_OPT,
      verbose: VERBOSE,
    },
    run: runOutdated,
  },
  view: {
    summary:
      "Package details, a FIELD of them, git refs/versions, or plugin@marketplace info; --file shows who deployed a file",
    args: "PKG [FIELD]",
    options: {
      global: GLOBAL,
      file: {
        type: "string",
        arg: "PATH",
        help: "Owners and status of one deployed file",
      },
      json: JSON_OPT,
    },
    run: viewPkg,
  },
  find: {
    summary: "Trace a deployed file back to the package(s) that deployed it",
    args: "PATH",
    options: { global: GLOBAL },
    run: runFind,
  },
  "export-patch": {
    summary:
      "Export local edits to apm-deployed files as git-apply patches against their packages (patches/<pkg>@<ref>.patch)",
    args: "[PKGS...]",
    options: {
      global: GLOBAL,
      output: {
        type: "string",
        short: "o",
        arg: "DIR",
        help: "Output directory (default patches/)",
      },
      "dry-run": { type: "boolean", help: "Print the patches instead" },
      verbose: VERBOSE,
    },
    run: runExportPatch,
  },
  targets: {
    summary:
      "Show the targets this project deploys to and the signals behind them",
    options: { global: GLOBAL, target: TARGET, json: JSON_OPT },
    run: runTargets,
  },
};
