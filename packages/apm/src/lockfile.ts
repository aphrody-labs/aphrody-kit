// apm.lock.yaml: the resolved graph (one entry per package, the exact commit or content hash) and every file
// install deployed, so uninstall/prune/update remove exactly what apm wrote.
import { Glob } from "bun";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { LOCKFILE } from "./manifest.ts";

export const LOCK_VERSION = "1";

export type LockedDep = {
  /** Identity key (ref.ts `key`). */
  key: string;
  repo_url: string;
  host?: string;
  source?: "local" | "marketplace";
  local_path?: string;
  marketplace?: string;
  resolved_ref?: string;
  resolved_commit?: string;
  virtual_path?: string;
  alias?: string;
  /** apm_modules/<install_path> */
  install_path: string;
  depth: number;
  /** Key of the package that declared it (absent for direct dependencies). */
  resolved_by?: string;
  dev?: boolean;
  name?: string;
  version?: string;
  package_type?: string;
  content_hash: string;
  deployed_files: string[];
  skills?: string[];
  targets?: string[];
  /** Hook groups apm merged into .claude/settings.json for this package (approved executables). */
  hooks?: Record<string, unknown[]>;
};

export type Lock = {
  lockfile_version: string;
  generator: string;
  targets?: string[];
  dependencies: LockedDep[];
  mcp_servers?: string[];
  /** Files deployed from the project's own .apm/ */
  local_deployed_files?: string[];
  local_hooks?: Record<string, unknown[]>[];
  /** sha256 of every deployed file (drift checks: audit, view --file). */
  file_hashes?: Record<string, string>;
};

export const emptyLock = (): Lock => ({
  lockfile_version: LOCK_VERSION,
  generator: "agentkit-apm",
  dependencies: [],
});

export async function readLock(root: string): Promise<Lock | undefined> {
  const f = Bun.file(join(root, LOCKFILE));
  if (!(await f.exists())) return undefined;
  const data = Bun.YAML.parse(await f.text()) as Lock | null;
  if (!data || typeof data !== "object")
    throw new Error(`${join(root, LOCKFILE)}: not a lockfile`);
  if (Number(data.lockfile_version) > Number(LOCK_VERSION))
    throw new Error(
      `${LOCKFILE} version ${data.lockfile_version} is newer than this apm (${LOCK_VERSION}); update agentkit`,
    );
  data.dependencies ??= [];
  return data;
}

export async function writeLock(root: string, lock: Lock): Promise<boolean> {
  lock.dependencies.sort(
    (a, b) => a.depth - b.depth || a.key.localeCompare(b.key),
  );
  for (const d of lock.dependencies) d.deployed_files.sort();
  lock.local_deployed_files?.sort();
  if (lock.file_hashes)
    lock.file_hashes = Object.fromEntries(
      Object.entries(lock.file_hashes).sort(([a], [b]) => a.localeCompare(b)),
    );
  const {
    lockfile_version,
    generator,
    targets,
    dependencies,
    mcp_servers,
    local_deployed_files,
    local_hooks,
    file_hashes,
  } = lock;
  const ordered = {
    lockfile_version,
    generator,
    targets,
    dependencies,
    mcp_servers,
    local_deployed_files,
    local_hooks,
    file_hashes,
  };
  const clean = JSON.parse(JSON.stringify(ordered)) as Lock; // drop undefined
  if (!clean.local_deployed_files?.length) delete clean.local_deployed_files;
  if (!clean.mcp_servers?.length) delete clean.mcp_servers;
  const text = `${Bun.YAML.stringify(clean, null, 2).trimEnd()}\n`;
  const path = join(root, LOCKFILE);
  const f = Bun.file(path);
  if ((await f.exists()) && (await f.text()) === text) return false;
  await Bun.write(path, text);
  return true;
}

export const find = (lock: Lock | undefined, key: string) =>
  lock?.dependencies.find((d) => d.key === key);

/** Every file the lock says apm deployed (dependencies and local content). */
export const deployed = (lock: Lock | undefined) => [
  ...(lock?.dependencies.flatMap((d) => d.deployed_files) ?? []),
  ...(lock?.local_deployed_files ?? []),
];

/** sha256 over a file or directory tree (paths and bytes, sorted; .git excluded). */
export async function hashTree(path: string): Promise<string> {
  const h = new Bun.CryptoHasher("sha256");
  if (!existsSync(path)) return "";
  if (statSync(path).isFile()) {
    h.update(await Bun.file(path).bytes());
    return `sha256:${h.digest("hex")}`;
  }
  const rels: string[] = [];
  for await (const r of new Glob("**/*").scan({
    cwd: path,
    dot: true,
    onlyFiles: true,
  }))
    if (!r.startsWith(".git/") && !r.includes("/.git/"))
      rels.push(r.replaceAll("\\", "/"));
  for (const r of rels.sort()) {
    h.update(`${r}\0`);
    h.update(await Bun.file(join(path, r)).bytes());
    h.update("\0");
  }
  return `sha256:${h.digest("hex")}`;
}

export const hashFile = async (path: string) =>
  `sha256:${new Bun.CryptoHasher("sha256").update(await Bun.file(path).bytes()).digest("hex")}`;
