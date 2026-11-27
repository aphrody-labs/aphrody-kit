#!/usr/bin/env bun
/**
 * Atomically bump the workspace version across Cargo.toml, root package.json,
 * all `@aphrody/*` workspace packages, and pyproject.toml.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const PACKAGES = [
  "packages/abi",
  "packages/apm",
  "packages/bun-types",
  "packages/core",
  "packages/craft-web",
  "packages/ffi",
  "packages/ghidra",
  "packages/gnu",
  "packages/ingest",
  "packages/linux-types",
  "packages/plugin",
];

function parseSemver(v: string): [number, number, number] {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
  if (!m) throw new Error(`Invalid semver: ${v}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

const arg = Bun.argv[2];
if (!arg) {
  console.error("Usage: bun scripts/bump.ts <major|minor|patch|X.Y.Z>");
  process.exit(2);
}

const rootPkgPath = resolve(ROOT, "package.json");
const rootPkg = JSON.parse(readFileSync(rootPkgPath, "utf8")) as {
  version: string;
};
const [maj, min, pat] = parseSemver(rootPkg.version);

let nextVersion: string;
if (arg === "major") nextVersion = `${maj + 1}.0.0`;
else if (arg === "minor") nextVersion = `${maj}.${min + 1}.0`;
else if (arg === "patch") nextVersion = `${maj}.${min}.${pat + 1}`;
else {
  parseSemver(arg);
  nextVersion = arg.trim();
}

// 1. Root Cargo.toml ([workspace.package] and internal [workspace.dependencies])
const cargoPath = resolve(ROOT, "Cargo.toml");
let cargo = readFileSync(cargoPath, "utf8");
cargo = cargo.replace(
  /^version = "\d+\.\d+\.\d+"$/m,
  `version = "${nextVersion}"`,
);
cargo = cargo.replace(
  /^(aphrody-(?:corelib|craft-gpui) = \{ version = ")\d+\.\d+\.\d+(", path = )/gm,
  `$1${nextVersion}$2`,
);
writeFileSync(cargoPath, cargo);

// 2. pyproject.toml
const pyPath = resolve(ROOT, "pyproject.toml");
const py = readFileSync(pyPath, "utf8").replace(
  /^version = "\d+\.\d+\.\d+"$/m,
  `version = "${nextVersion}"`,
);
writeFileSync(pyPath, py);

// 3. Root package.json + all workspace packages
const pkgPaths = [
  rootPkgPath,
  ...PACKAGES.map((p) => resolve(ROOT, p, "package.json")),
];
for (const p of pkgPaths) {
  const data = JSON.parse(readFileSync(p, "utf8")) as Record<string, unknown>;
  data.version = nextVersion;
  writeFileSync(p, `${JSON.stringify(data, null, 2)}\n`);
}

console.log(
  `Bumped aphrody-kit workspace: ${rootPkg.version} -> ${nextVersion} (${pkgPaths.length + 2} manifests)`,
);
