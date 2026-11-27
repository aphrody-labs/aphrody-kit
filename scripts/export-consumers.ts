#!/usr/bin/env bun
/**
 * Export built `aphrody-kit` release artifacts, packed `@aphrody/*` tarballs,
 * prebuilt C ABI binaries, and shared `.agents` governance files to local & cluster
 * caches and downstream consumer repositories declared in `fleet.json`.
 */
import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import {
  readRootManifest,
  readWorkspacePackages,
  WORKSPACE_ROOT,
} from "./workspace.ts";

interface FleetRepoEntry {
  name: string;
  agentsMode: "submodules" | "repo-local";
  syncBunVersion?: boolean;
}

const SRC_ROOT = resolve(WORKSPACE_ROOT, "..");
const fleet = JSON.parse(
  readFileSync(join(WORKSPACE_ROOT, "fleet.json"), "utf8"),
) as { repos: FleetRepoEntry[] };
const BUN_PACKAGES = readWorkspacePackages(WORKSPACE_ROOT);

function run(
  cmd: string[],
  cwd = WORKSPACE_ROOT,
  env?: Record<string, string | undefined>,
) {
  const proc = Bun.spawnSync(cmd, {
    cwd,
    env: env ?? Bun.env,
    stdio: ["inherit", "inherit", "inherit"],
  });
  if (proc.exitCode !== 0) {
    throw new Error(`Command failed (${proc.exitCode}): ${cmd.join(" ")}`);
  }
}

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function writeChecksums(dir: string): string[] {
  const files = readdirSync(dir)
    .filter((f) => f !== "SHA256SUMS.txt" && !f.startsWith("."))
    .sort();
  const lines = files.map((f) => `${sha256File(join(dir, f))}  ${f}`);
  writeFileSync(join(dir, "SHA256SUMS.txt"), `${lines.join("\n")}\n`);
  return files;
}

const version = readRootManifest(WORKSPACE_ROOT).version;
const distPrebuilt = join(WORKSPACE_ROOT, "dist", "prebuilt");
const distPackages = join(WORKSPACE_ROOT, "dist", "packages");
const localPrebuilt =
  Bun.env.APHRODY_PREBUILT_DIR ??
  join(homedir(), ".cache", "aphrody", "prebuilt");
const clusterShared = "/srv/cluster/shared/aphrody-kit";

mkdirSync(distPrebuilt, { recursive: true });
mkdirSync(distPackages, { recursive: true });
mkdirSync(localPrebuilt, { recursive: true });

// 1. Copy release-thin C ABI outputs to dist/prebuilt + ~/.cache/aphrody/prebuilt
const targetRelease = join(WORKSPACE_ROOT, "target", "release-thin");
const targetDebug = join(WORKSPACE_ROOT, "target", "debug");
const abiDir = existsSync(join(targetRelease, "libaphrody_abi.so"))
  ? targetRelease
  : targetDebug;

const copiedPrebuilt: string[] = [];
for (const name of [
  "libaphrody_abi.so",
  "libaphrody_abi.a",
  "libaphrody_abi.dylib",
  "aphrody_abi.dll",
]) {
  const src = join(abiDir, name);
  if (!existsSync(src)) continue;
  copyFileSync(src, join(distPrebuilt, name));
  copyFileSync(src, join(localPrebuilt, name));
  copiedPrebuilt.push(name);
}
const headerSrc = join(
  WORKSPACE_ROOT,
  "crates",
  "abi",
  "include",
  "aphrody_abi.h",
);
if (existsSync(headerSrc)) {
  copyFileSync(headerSrc, join(distPrebuilt, "aphrody_abi.h"));
  copyFileSync(headerSrc, join(localPrebuilt, "aphrody_abi.h"));
  copiedPrebuilt.push("aphrody_abi.h");
}
writeChecksums(distPrebuilt);
copyFileSync(
  join(distPrebuilt, "SHA256SUMS.txt"),
  join(localPrebuilt, "SHA256SUMS.txt"),
);
console.log(
  `[export] prebuilt (${copiedPrebuilt.length} files) -> ${distPrebuilt} & ${localPrebuilt}`,
);

// 2. Clean stale tarballs and pack all @aphrody/* tarballs into dist/packages
for (const old of readdirSync(distPackages)) {
  if (old.endsWith(".tgz")) rmSync(join(distPackages, old), { force: true });
}
for (const pkg of BUN_PACKAGES) {
  run(["bun", "pm", "pack", "--cwd", pkg, "--destination", distPackages]);
}
const packedFiles = writeChecksums(distPackages);
console.log(
  `[export] packed ${packedFiles.length} @aphrody/* tarballs -> ${distPackages}`,
);

// 3. Mirror dist/ to /srv/cluster/shared/aphrody-kit when the cluster mount is present
if (existsSync("/srv/cluster/shared")) {
  const clusterPrebuilt = join(clusterShared, "prebuilt");
  const clusterPackages = join(clusterShared, "packages");
  mkdirSync(clusterPrebuilt, { recursive: true });
  mkdirSync(clusterPackages, { recursive: true });
  for (const f of readdirSync(distPrebuilt)) {
    copyFileSync(join(distPrebuilt, f), join(clusterPrebuilt, f));
  }
  for (const f of readdirSync(distPackages)) {
    copyFileSync(join(distPackages, f), join(clusterPackages, f));
  }
  writeFileSync(
    join(clusterShared, "release.json"),
    `${JSON.stringify({ version, tag: `v${version}`, prebuilt: copiedPrebuilt, packages: packedFiles, exportedAt: new Date().toISOString() }, null, 2)}\n`,
  );
  console.log(`[export] mirrored release v${version} -> ${clusterShared}`);
}

// 4. Sync canonical @aphrody/bun-types declarations into sibling aphrody/packages/bun-types
const bunTypesSrc = join(WORKSPACE_ROOT, "packages", "bun-types");
const aphrodyBunTypesDst = join(SRC_ROOT, "aphrody", "packages", "bun-types");
if (existsSync(bunTypesSrc) && existsSync(aphrodyBunTypesDst)) {
  for (const stale of [".eslintignore", ".eslintrc.cjs", ".prettierignore"]) {
    rmSync(join(aphrodyBunTypesDst, stale), { force: true });
  }
  for (const entry of readdirSync(bunTypesSrc)) {
    if (
      entry.endsWith(".d.ts") ||
      entry === "strict.tsconfig.json" ||
      entry === "UPSTREAM.json"
    ) {
      copyFileSync(join(bunTypesSrc, entry), join(aphrodyBunTypesDst, entry));
    } else if (entry === "ts7.1" || entry === "vendor") {
      cpSync(join(bunTypesSrc, entry), join(aphrodyBunTypesDst, entry), {
        recursive: true,
        force: true,
      });
    }
  }
  console.log(`[export] synced @aphrody/bun-types -> ${aphrodyBunTypesDst}`);
}

// 5. Export shared governance files to fleet repos respecting each repo's agentsMode
const bunVersion = readFileSync(join(WORKSPACE_ROOT, ".bun-version"), "utf8");
const syncWorkflow = readFileSync(
  join(WORKSPACE_ROOT, ".github", "workflows", "sync-agents-submodules.yml"),
  "utf8",
);
const exportedConsumers: string[] = [];

for (const repo of fleet.repos) {
  if (repo.name === "aphrody-kit") continue;
  const dir = join(SRC_ROOT, repo.name);
  if (!existsSync(join(dir, ".git"))) continue;
  if (repo.syncBunVersion !== false) {
    writeFileSync(join(dir, ".bun-version"), bunVersion);
  }
  if (repo.agentsMode === "submodules") {
    const wfDir = join(dir, ".github", "workflows");
    mkdirSync(wfDir, { recursive: true });
    writeFileSync(join(wfDir, "sync-agents-submodules.yml"), syncWorkflow);
  }
  exportedConsumers.push(basename(dir));
}
console.log(
  `[export] synced governance files -> ${exportedConsumers.join(", ")}`,
);
