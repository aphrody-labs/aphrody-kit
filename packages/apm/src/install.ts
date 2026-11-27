// The install pipeline shared by install, uninstall, update, lock and prune: resolve apm.yml's graph (locked commits
// reused unless updating), materialize each package into apm_modules/, deploy primitives and hooks to the targets,
// write MCP configs, remove what an earlier install deployed and no longer should, and write apm.lock.yaml.
import { Glob } from "bun";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, rm } from "node:fs/promises";
import {
  basename,
  dirname,
  join,
  normalize,
  relative,
  resolve,
} from "node:path";
import { home, logger } from "../../core/src/index.ts";
import { deploy, undeploy } from "./deploy.ts";
import { checkout, resolveRef, type Remote } from "./git.ts";
import { applyHooks, readHooks, type HookGroups } from "./hooks.ts";
import {
  deployed,
  emptyLock,
  hashTree,
  readLock,
  writeLock,
  hashFile,
  type Lock,
  type LockedDep,
} from "./lockfile.ts";
import {
  deps,
  manifestTargets,
  MODULES,
  readManifest,
  type Manifest,
  type McpDecl,
} from "./manifest.ts";
import { resolvePlugin } from "./marketplace.ts";
import {
  configFile,
  isSelfDefined,
  resolveServer,
  serverKey,
  writeConfig,
  type Server,
} from "./mcp.ts";
import {
  loadPolicy,
  dependencyViolations,
  mcpViolations,
  type Policy,
} from "./policy.ts";
import { discover, isFile, type Primitive } from "./primitives.ts";
import { installDir, isFilePrimitive, key, type Dep } from "./ref.ts";
import { get, userRoot } from "./store.ts";
import { resolveTargets, type TargetName } from "./targets.ts";
import { decide } from "./trust.ts";

export const log = logger("apm");

/** Where a command works: the manifest/lock/apm_modules root and the root deployments go under. */
export type Scope = { root: string; deployRoot: string; user: boolean };
export function scope(global: boolean, cwd = process.cwd()): Scope {
  if (global) return { root: userRoot(), deployRoot: home(), user: true };
  return { root: cwd, deployRoot: cwd, user: false };
}

export type Node = {
  dep: Dep;
  key: string;
  depth: number;
  parent?: string;
  dev?: boolean;
  /** Source directory (or file) the package was materialized from. */
  src: string;
  /** apm_modules/<install_path> */
  installPath: string;
  remote?: Remote;
  manifest?: Manifest;
  marketplace?: string;
};

export type InstallOptions = {
  scope: Scope;
  targets?: TargetName[];
  /** Re-resolve mutable refs (all, or these keys). */
  update?: boolean | Set<string>;
  frozen?: boolean;
  dryRun?: boolean;
  force?: boolean;
  /** Skip deployment (lock only). */
  lockOnly?: boolean;
  /** Only the apm or only the mcp phase. */
  only?: "apm" | "mcp";
  prod?: boolean;
  trustTransitiveMcp?: boolean;
  policy?: string;
  /** Manifest to use instead of reading apm.yml (install of new packages, uninstall). */
  manifest?: Manifest;
};

export type Report = {
  targets: TargetName[];
  nodes: Node[];
  lock: Lock;
  previous?: Lock;
  deployed: string[];
  removed: string[];
  mcp: string[];
  warnings: string[];
  skipped: { key: string; what: string; why: string }[];
};

class InstallError extends Error {}

/** A git package's local `path:` children resolve inside the same repository at the same commit. */
function childOf(parent: Node, child: Dep, repoRoot: string): Dep {
  if (child.kind !== "local" || parent.dep.kind !== "git") return child;
  const abs = resolve(parent.src, child.local!);
  const rel = relative(repoRoot, abs).replaceAll("\\", "/");
  if (rel.startsWith("..") || resolve(repoRoot, rel) !== abs)
    throw new InstallError(
      `${parent.key}: ${child.local} leaves the repository`,
    );
  return {
    ...parent.dep,
    decl: child.decl,
    path: rel || undefined,
    alias: child.alias,
    skills: child.skills,
    targets: child.targets,
  };
}

async function materialize(node: Node, root: string, dryRun?: boolean) {
  const dest = join(root, MODULES, node.installPath);
  if (dryRun) return dest;
  await rm(dest, { recursive: true, force: true });
  await mkdir(dirname(dest), { recursive: true });
  if (isFile(node.src)) {
    await mkdir(dest, { recursive: true });
    await cp(node.src, join(dest, basename(node.src)));
  } else
    await cp(node.src, dest, {
      recursive: true,
      filter: (s) =>
        !/[\\/](\.git|apm_modules|node_modules)([\\/]|$)/.test(
          s.slice(node.src.length),
        ),
    });
  return dest;
}

/** Resolve the dependency graph breadth first (direct dependencies win), materializing each package. */
export async function resolveGraph(
  m: Manifest,
  o: InstallOptions,
  previous: Lock | undefined,
  warnings: string[],
): Promise<Node[]> {
  const { root } = o.scope;
  const queue: {
    dep: Dep & { dev?: boolean };
    depth: number;
    parent?: Node;
    repoRoot?: string;
  }[] = deps(m, root, {
    prod: o.prod,
  }).map((dep) => ({ dep, depth: 1 }));
  const nodes = new Map<string, Node>();
  const paths = new Map<string, string>();
  const repoRoots = new Map<string, string>();
  while (queue.length) {
    const { dep: declared, depth, parent } = queue.shift()!;
    let dep: Dep = declared;
    let marketplace: string | undefined;
    if (dep.kind === "marketplace") {
      marketplace = `${dep.name}@${dep.marketplace}`;
      const locked = previous?.dependencies.find(
        (d) => d.marketplace === marketplace,
      );
      dep =
        locked && !wantsUpdate(o, locked.key) && !o.frozen
          ? {
              ...(await resolvePlugin(dep)),
              ref: locked.resolved_commit ?? undefined,
            }
          : await resolvePlugin(dep);
    }
    if (parent) dep = childOf(parent, dep, repoRoots.get(parent.key)!);
    const k = key(dep);
    if (nodes.has(k)) continue;
    const installPath = installDir(dep);
    const clash = paths.get(installPath.toLowerCase());
    if (clash)
      throw new InstallError(
        `${k} and ${clash} both install to ${MODULES}/${installPath}; set alias: on one of them`,
      );
    paths.set(installPath.toLowerCase(), k);
    const node: Node = {
      dep,
      key: k,
      depth,
      parent: parent?.key,
      dev: declared.dev ?? (parent ? nodes.get(parent.key)?.dev : undefined),
      src: "",
      installPath,
      marketplace,
    };
    if (dep.kind === "git") {
      const locked = previous?.dependencies.find((d) => d.key === k);
      const sameRef =
        locked?.resolved_commit &&
        (locked.resolved_ref ?? "HEAD") === (dep.ref ?? "HEAD");
      if (o.frozen && !sameRef)
        throw new InstallError(
          `--frozen: ${k}${dep.ref ? `#${dep.ref}` : ""} is not in ${"apm.lock.yaml"} at that ref (run agentkit apm install)`,
        );
      node.remote =
        parent?.remote &&
        parent.dep.kind === "git" &&
        parent.dep.url === dep.url &&
        parent.dep.ref === dep.ref
          ? parent.remote
          : sameRef && !wantsUpdate(o, k)
            ? { sha: locked!.resolved_commit!, ref: dep.ref ?? "HEAD" }
            : await resolveRef(dep);
      const co = await checkout(dep, node.remote);
      node.remote = { ...node.remote, sha: co.sha };
      repoRoots.set(k, co.dir);
      node.src = dep.path ? join(co.dir, dep.path) : co.dir;
      if (!existsSync(node.src))
        throw new InstallError(
          `${k}: ${dep.path} does not exist at ${co.sha.slice(0, 7)}`,
        );
    } else {
      node.src = dep.abs!;
      repoRoots.set(k, dep.abs!);
      if (!existsSync(node.src))
        throw new InstallError(`${k}: ${dep.local} does not exist`);
      if (isFile(node.src) && !isFilePrimitive(node.src))
        throw new InstallError(
          `${k}: a file dependency must be an .agent.md, .instructions.md or .prompt.md`,
        );
    }
    if (!isFile(node.src))
      node.manifest = await readManifest(node.src).catch(
        (e) => (warnings.push(`${k}: ${(e as Error).message}`), undefined),
      );
    nodes.set(k, node);
    if (node.manifest)
      for (const child of deps(node.manifest, node.src, { prod: true }))
        queue.push({ dep: child, depth: depth + 1, parent: node });
  }
  return [...nodes.values()];
}

const wantsUpdate = (o: InstallOptions, k: string) =>
  o.update instanceof Set ? o.update.has(k) : !!o.update;

/** MCP declarations: the project's (trusted) and every package's (self-defined ones need approval). */
function mcpDecls(
  m: Manifest,
  nodes: Node[],
  o: InstallOptions,
  policy: Policy | undefined,
  report: Report,
) {
  const out = new Map<string, { decl: McpDecl; from: string }>();
  const own = [
    ...(m.dependencies?.mcp ?? []),
    ...(o.prod ? [] : (m.devDependencies?.mcp ?? [])),
  ];
  for (const d of own) out.set(serverKey(d), { decl: d, from: "." });
  for (const n of nodes)
    for (const d of n.manifest?.dependencies?.mcp ?? []) {
      const k = serverKey(d);
      if (out.has(k)) continue;
      if (
        isSelfDefined(d) &&
        !o.trustTransitiveMcp &&
        !decide(n.key, n.manifest?.name, m, policy?.executables).allowed
      ) {
        report.skipped.push({
          key: n.key,
          what: `mcp ${k}`,
          why: `self-defined server from a dependency: agentkit apm approve ${n.key}`,
        });
        continue;
      }
      out.set(k, { decl: d, from: n.key });
    }
  return out;
}

const targetsOf = (d: McpDecl) =>
  typeof d === "string" ? undefined : d.targets;

export async function install(o: InstallOptions): Promise<Report> {
  const { root, deployRoot } = o.scope;
  const m = o.manifest ?? (await readManifest(root));
  if (!m) throw new InstallError(`no apm.yml in ${root} (agentkit apm init)`);
  const previous = await readLock(root);
  if (o.frozen && !previous && deps(m, root).length)
    throw new InstallError("--frozen: no apm.lock.yaml");
  const { targets } = resolveTargets({
    cli: o.targets,
    manifest: manifestTargets(m),
    root: deployRoot,
    fallback: get("target"),
  });
  const report: Report = {
    targets,
    nodes: [],
    lock: emptyLock(),
    previous,
    deployed: [],
    removed: [],
    mcp: [],
    warnings: [],
    skipped: [],
  };
  const warn = (msg: string) => (report.warnings.push(msg), log.warn(msg));
  const policy = o.scope.user
    ? undefined
    : await loadPolicy({ root, source: o.policy }).catch(
        (e) => (warn(`policy: ${(e as Error).message}`), undefined),
      );

  const nodes =
    o.only === "mcp" ? [] : await resolveGraph(m, o, previous, report.warnings);
  report.nodes = nodes;
  for (const v of dependencyViolations(policy, nodes)) {
    if (v.level === "block")
      throw new InstallError(`policy ${policy!.name ?? ""}: ${v.message}`);
    warn(`policy: ${v.message}`);
  }

  // materialize, hash, and remove apm_modules/ dirs the graph no longer has
  const lock = report.lock;
  lock.targets = targets;
  const keep = new Set(nodes.map((n) => n.installPath));
  for (const n of nodes) await materialize(n, root, o.dryRun);
  if (o.only !== "mcp")
    for (const d of previous?.dependencies ?? [])
      if (!keep.has(d.install_path) && !o.dryRun)
        await rm(join(root, MODULES, d.install_path), {
          recursive: true,
          force: true,
        });

  const owned = new Set(deployed(previous));
  const claimed = new Map<string, string>();
  const entries = new Map<string, LockedDep>();
  const hookRecords: { key: string; groups: HookGroups }[] = [];
  const nextHooks: HookGroups[] = [];
  const doDeploy = !o.lockOnly && o.only !== "mcp";

  // the project's own .apm/ content first: it wins collisions
  if (doDeploy && !o.scope.user) {
    const local = await discover(root, { apmOnly: true });
    lock.local_deployed_files = await deploy(local, {
      root: deployRoot,
      targets,
      owned,
      claimed,
      owner: ".",
      force: o.force,
      dryRun: o.dryRun,
      warn,
    });
    const groups = await Promise.all(
      local.filter((p) => p.kind === "hook").map((p) => readHooks(p, ".")),
    );
    if (groups.length) {
      nextHooks.push(...groups);
      lock.local_hooks = groups;
    }
  }
  for (const n of nodes) {
    const dir = join(root, MODULES, n.installPath);
    const prims: Primitive[] = await discover(o.dryRun ? n.src : dir);
    const prev = previous?.dependencies.find((d) => d.key === n.key);
    const files = !doDeploy
      ? (prev?.deployed_files ?? [])
      : await deploy(prims, {
          root: deployRoot,
          targets: n.dep.targets?.length
            ? targets.filter((t) => n.dep.targets!.includes(t))
            : targets,
          owned,
          claimed,
          owner: n.key,
          force: o.force,
          dryRun: o.dryRun,
          skills: n.dep.skills,
          type: n.manifest?.type,
          warn,
        });
    const hooks = prims.filter((p) => p.kind === "hook");
    let recorded: HookGroups | undefined;
    if (doDeploy && hooks.length && targets.includes("claude")) {
      const d = decide(n.key, n.manifest?.name, m, policy?.executables);
      if (d.allowed) {
        const pluginRoot = o.scope.user
          ? dir
          : relative(deployRoot, dir).replaceAll("\\", "/");
        recorded = {};
        for (const h of hooks)
          for (const [e, g] of Object.entries(await readHooks(h, pluginRoot)))
            (recorded[e] ??= []).push(...g);
        nextHooks.push(recorded);
        hookRecords.push({ key: n.key, groups: recorded });
      } else
        report.skipped.push({
          key: n.key,
          what: "hooks",
          why: `not approved: agentkit apm approve ${n.key}`,
        });
    }
    entries.set(n.key, {
      key: n.key,
      repo_url: n.dep.kind === "git" ? (n.dep.url ?? n.dep.repo!) : n.key,
      host:
        n.dep.kind === "git" && n.dep.host !== "github.com"
          ? n.dep.host || undefined
          : undefined,
      source: n.marketplace
        ? "marketplace"
        : n.dep.kind === "local"
          ? "local"
          : undefined,
      local_path: n.dep.kind === "local" ? n.dep.local : undefined,
      marketplace: n.marketplace,
      resolved_ref: n.remote?.ref,
      resolved_commit: n.remote?.sha,
      virtual_path: n.dep.kind === "git" ? n.dep.path : undefined,
      alias: n.dep.alias,
      install_path: n.installPath,
      depth: n.depth,
      resolved_by: n.parent,
      dev: n.dev || undefined,
      name: n.manifest?.name,
      version: n.manifest?.version,
      package_type: n.manifest?.type,
      content_hash: o.dryRun ? "" : await hashTree(dir),
      deployed_files: files,
      skills: n.dep.skills,
      targets: n.dep.targets,
      hooks: recorded ?? (doDeploy ? undefined : prev?.hooks),
    });
    if (
      o.frozen &&
      prev &&
      prev.content_hash &&
      !o.dryRun &&
      entries.get(n.key)!.content_hash !== prev.content_hash
    )
      throw new InstallError(
        `--frozen: ${n.key} content differs from apm.lock.yaml`,
      );
  }
  lock.dependencies = [...entries.values()];

  if (doDeploy) {
    const now = new Set([
      ...lock.dependencies.flatMap((d) => d.deployed_files),
      ...(lock.local_deployed_files ?? []),
    ]);
    report.deployed = [...now];
    report.removed = await undeploy(
      deployRoot,
      [...owned].filter((p) => !now.has(p)),
      o.dryRun,
    );
    const prevHooks = [
      ...(previous?.dependencies
        .map((d) => d.hooks)
        .filter((h): h is HookGroups => !!h) ?? []),
      ...(previous?.local_hooks ?? []),
    ];
    if (prevHooks.length || nextHooks.length) {
      const changed = await applyHooks(
        deployRoot,
        prevHooks,
        nextHooks,
        o.dryRun,
      );
      if (changed) report.deployed.push(".claude/settings.json#hooks");
    }
    if (!o.dryRun) {
      lock.file_hashes = {};
      for (const p of now) {
        const abs = join(deployRoot, p);
        if (!existsSync(abs)) continue;
        if (!p.endsWith("/")) lock.file_hashes[p] = await hashFile(abs);
        else
          for (const f of new Glob("**/*").scanSync({
            cwd: abs,
            dot: true,
            onlyFiles: true,
          }))
            lock.file_hashes[`${p}${f.replaceAll("\\", "/")}`] = await hashFile(
              join(abs, f),
            );
      }
    }
  } else if (o.only === "mcp" && previous) {
    lock.dependencies = previous.dependencies;
    lock.local_deployed_files = previous.local_deployed_files;
    lock.local_hooks = previous.local_hooks;
    lock.file_hashes = previous.file_hashes;
  } else if (previous) {
    lock.local_deployed_files = previous.local_deployed_files;
    lock.local_hooks = previous.local_hooks;
    lock.file_hashes = previous.file_hashes;
  }

  // MCP
  if (o.only !== "apm" && !o.lockOnly) {
    const decls = mcpDecls(m, nodes.length ? nodes : [], o, policy, report);
    for (const v of mcpViolations(
      policy,
      [...decls.values()].map((d) => d.decl),
    )) {
      if (v.level === "block") throw new InstallError(`policy: ${v.message}`);
      warn(`policy: ${v.message}`);
    }
    const servers = new Map<string, { server: Server; targets?: string[] }>();
    for (const [name, { decl }] of decls) {
      try {
        servers.set(name, {
          server: await resolveServer(decl),
          targets: targetsOf(decl),
        });
      } catch (e) {
        warn(`mcp ${name}: ${(e as Error).message}`);
      }
    }
    const ownedMcp = new Set(previous?.mcp_servers ?? []);
    const files = new Map<
      string,
      {
        format: Parameters<typeof writeConfig>[1];
        servers: Map<string, Server>;
      }
    >();
    for (const t of targets) {
      const cf = configFile(t, deployRoot, o.scope.user);
      if (!cf) continue;
      const slot = files.get(cf.file) ?? {
        format: cf.format,
        servers: new Map(),
      };
      for (const [n, s] of servers)
        if (!s.targets || s.targets.includes(t)) slot.servers.set(n, s.server);
      files.set(cf.file, slot);
    }
    const written = new Set<string>();
    for (const [file, { format, servers: s }] of files) {
      if (!s.size && !ownedMcp.size) continue;
      for (const n of await writeConfig(file, format, s, {
        owned: ownedMcp,
        force: o.force,
        warn,
        dryRun: o.dryRun,
      }))
        written.add(n);
    }
    lock.mcp_servers = [...written].sort();
    report.mcp = lock.mcp_servers;
  } else lock.mcp_servers = previous?.mcp_servers;

  if (!o.dryRun) {
    if (!o.scope.user) await gitignore(root);
    await writeLock(root, lock);
  }
  return report;
}

/** Make sure apm_modules/ is gitignored. */
export async function gitignore(root: string) {
  const f = Bun.file(join(root, ".gitignore"));
  const text = (await f.exists()) ? await f.text() : "";
  if (/^\/?apm_modules\/?\s*$/m.test(text)) return;
  await Bun.write(
    join(root, ".gitignore"),
    `${text}${text && !text.endsWith("\n") ? "\n" : ""}apm_modules/\n`,
  );
}

/** apm_modules/ roots the lock does not own (`prune`). */
export async function orphans(
  root: string,
  lock: Lock | undefined,
): Promise<string[]> {
  const base = join(root, MODULES);
  if (!existsSync(base)) return [];
  const owned = new Set(
    (lock?.dependencies ?? []).map((d) => normalize(d.install_path)),
  );
  const out: string[] = [];
  const walk = async (rel: string, depth: number) => {
    for (const e of await readdir(join(base, rel), { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const r = rel ? join(rel, e.name) : e.name;
      if (owned.has(r)) continue;
      // keep the parents of owned packages (owner/ of owner/repo)
      if ([...owned].some((o) => o.startsWith(`${r}/`))) {
        await walk(r, depth + 1);
        continue;
      }
      out.push(r);
    }
  };
  await walk("", 0);
  return out;
}

export { InstallError };
