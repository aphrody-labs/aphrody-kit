#!/usr/bin/env bun
/**
 * Guarded workspace version bumper across Cargo.toml, root package.json,
 * all `@aphrody/*` workspace packages, pyproject.toml, and CHANGELOG.md.
 *
 * Long-term SemVer guardrails:
 * - Refuses to bump when `CHANGELOG.md` has no entries under `## [Unreleased]`.
 * - Refuses `minor` bumps in `0.x` (or `major` bumps in `1.x+`) unless `--allow-breaking` is passed.
 * - Atomically promotes `## [Unreleased]` to `## [X.Y.Z] - YYYY-MM-DD`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  readRootManifest,
  readWorkspacePackages,
  WORKSPACE_ROOT,
} from "./workspace.ts";

export function parseSemver(v: string): [number, number, number] {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
  if (!m) throw new Error(`Invalid semver: ${v}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function computeNextVersion(
  current: string,
  arg: string,
  allowBreaking: boolean,
): string {
  const [maj, min, pat] = parseSemver(current);
  let next: [number, number, number];
  if (arg === "major") next = [maj + 1, 0, 0];
  else if (arg === "minor") next = [maj, min + 1, 0];
  else if (arg === "patch") next = [maj, min, pat + 1];
  else next = parseSemver(arg);

  const isBreaking = next[0] > maj || (maj === 0 && next[1] > min);
  if (isBreaking && !allowBreaking) {
    throw new Error(
      `Refusing breaking bump ${current} -> ${next.join(".")} without --allow-breaking. Prefer patch trains (${maj}.${min}.${pat + 1}) or accumulate under CHANGELOG [Unreleased].`,
    );
  }
  return next.join(".");
}

export function extractUnreleasedBody(changelog: string): string {
  const match = /^## \[Unreleased\]\s*\n([\s\S]*?)(?=^## \[|\z)/m.exec(
    changelog,
  );
  return (match?.[1] ?? "").trim();
}

export function promoteChangelog(
  changelog: string,
  currentVersion: string,
  nextVersion: string,
  isoDate: string,
): string {
  const unreleased = extractUnreleasedBody(changelog);
  if (unreleased.length === 0) {
    throw new Error(
      "Refusing bump: CHANGELOG.md has no entries under `## [Unreleased]`. Document changes before cutting a release.",
    );
  }
  const promoted = changelog.replace(
    /^## \[Unreleased\]\s*\n/m,
    `## [Unreleased]\n\n## [${nextVersion}] - ${isoDate}\n`,
  );
  return promoted.replace(
    new RegExp(
      `^\\[Unreleased\\]: https://github\\.com/aphrody-labs/aphrody-kit/compare/v${currentVersion.replaceAll(".", "\\.")}\\.\\.\\.HEAD$`,
      "m",
    ),
    `[Unreleased]: https://github.com/aphrody-labs/aphrody-kit/compare/v${nextVersion}...HEAD\n[${nextVersion}]: https://github.com/aphrody-labs/aphrody-kit/compare/v${currentVersion}...v${nextVersion}`,
  );
}

if (import.meta.main) {
  const flags = new Set(Bun.argv.slice(2).filter((a) => a.startsWith("--")));
  const positional = Bun.argv.slice(2).filter((a) => !a.startsWith("--"));
  const arg = positional[0];
  if (!arg) {
    console.error(
      "Usage: bun scripts/bump.ts <patch|minor|major|X.Y.Z> [--allow-breaking] [--dry-run]",
    );
    process.exit(2);
  }

  const allowBreaking = flags.has("--allow-breaking");
  const dryRun = flags.has("--dry-run");
  const rootPkgPath = resolve(WORKSPACE_ROOT, "package.json");
  const rootPkg = readRootManifest(WORKSPACE_ROOT);
  const packages = readWorkspacePackages(WORKSPACE_ROOT);
  const nextVersion = computeNextVersion(rootPkg.version, arg, allowBreaking);

  const changelogPath = resolve(WORKSPACE_ROOT, "CHANGELOG.md");
  const today = new Date().toISOString().slice(0, 10);
  const nextChangelog = promoteChangelog(
    readFileSync(changelogPath, "utf8"),
    rootPkg.version,
    nextVersion,
    today,
  );

  if (dryRun) {
    console.log(
      `[bump --dry-run] valid transition: ${rootPkg.version} -> ${nextVersion} (${packages.length + 3} manifests + CHANGELOG.md)`,
    );
    process.exit(0);
  }

  const cargoPath = resolve(WORKSPACE_ROOT, "Cargo.toml");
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

  const pyPath = resolve(WORKSPACE_ROOT, "pyproject.toml");
  const py = readFileSync(pyPath, "utf8").replace(
    /^version = "\d+\.\d+\.\d+"$/m,
    `version = "${nextVersion}"`,
  );
  writeFileSync(pyPath, py);

  const pkgPaths = [
    rootPkgPath,
    ...packages.map((p) => resolve(WORKSPACE_ROOT, p, "package.json")),
  ];
  for (const p of pkgPaths) {
    const data = JSON.parse(readFileSync(p, "utf8")) as Record<string, unknown>;
    data.version = nextVersion;
    writeFileSync(p, `${JSON.stringify(data, null, 2)}\n`);
  }

  writeFileSync(changelogPath, nextChangelog);
  console.log(
    `Bumped aphrody-kit workspace: ${rootPkg.version} -> ${nextVersion} (${pkgPaths.length + 2} manifests + CHANGELOG.md)`,
  );
}
