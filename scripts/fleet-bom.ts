#!/usr/bin/env bun
/**
 * Aphrody Labs Fleet BOM Reconciler & Audit Engine (`fleet.bom.toml` + `fleet.json`).
 *
 * Single Source of Truth enforcement across all repositories in `fleet.json`:
 *   - Toolchains: `.bun-version`, `rust-toolchain.toml`, Cargo `edition` / `rust-version`
 *   - Rust crates: `[workspace.dependencies]` versions (safe patch/minor vs breaking major)
 *   - Bun/npm packages: `workspaces.catalog` & root manifest version parity
 *   - GitHub Actions: immutable 40-char SHA pinning across `.github/workflows/*.yml`
 *   - Reusable CI adoption: tracks repos using `aphrody-kit/.github/workflows/reusable-*.yml`
 *
 * Subcommands:
 *   audit     [--json] [--repos a,b]
 *   check     [--repos a,b] [--only toolchains,crates,packages,actions] [--strict-major]
 *   sync      [--dry-run | --apply] [--repos a,b] [--only ...] [--include-major] [--allow-dirty]
 *   render-ci <repo>
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Glob } from "bun";
import { type FleetRepo, loadFleetManifest } from "./fleet-control.ts";
import { WORKSPACE_ROOT } from "./workspace.ts";

export interface BomActionPin {
  sha: string;
  tag: string;
}

export interface BomRepoPolicy {
  version_scheme: "calver" | "semver";
  rust_channel: "nightly" | "stable" | "none";
  runner: "cluster" | "ubuntu-latest";
  sibling_repo?: string;
}

export interface FleetBom {
  meta: {
    schema_version: number;
    organization: string;
    hub_repo: string;
    hub_ref: string;
  };
  toolchains: {
    bun: string;
    rust_nightly: string;
    rust_stable: string;
    rust_edition: string;
    rust_version: string;
    typescript: string;
  };
  repos: Record<string, BomRepoPolicy>;
  crates: Record<string, string>;
  packages: Record<string, string>;
  actions: Record<string, BomActionPin>;
}

export type DriftCategory = "toolchains" | "crates" | "packages" | "actions";
export type DriftSeverity = "safe" | "major" | "pinned" | "advisory";

export interface DriftItem {
  category: DriftCategory;
  severity: DriftSeverity;
  file: string;
  item: string;
  actual: string;
  expected: string;
}

export interface RepoBomReport {
  repo: string;
  present: boolean;
  dirtyFiles: number;
  workflowCount: number;
  usesReusableCi: boolean;
  drifts: DriftItem[];
}

export interface ReconcileOptions {
  includeMajor?: boolean;
  only?: Set<DriftCategory>;
}

const SHA40_RE = /^[0-9a-f]{40}$/;

export function loadFleetBom(root = WORKSPACE_ROOT): FleetBom {
  const raw = readFileSync(join(root, "fleet.bom.toml"), "utf8");
  return Bun.TOML.parse(raw) as unknown as FleetBom;
}

function parseSemverTuple(raw: string): [number, number, number] | null {
  const cleaned = raw.trim().replace(/^[=^~><\s]+/, "");
  const m = cleaned.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2] ?? "0"), Number(m[3] ?? "0")];
}

/**
 * Classify Cargo/npm SemVer compatibility between `actual` and `expected`.
 * - For `0.x`: changing minor (`0.12` -> `0.13`) is a breaking (`major`) change.
 * - For `>=1.x`: changing major (`1.x` -> `2.x`) is breaking (`major`).
 * - Exact `=X.Y.Z` pins return `pinned` so automated sync never strips intentional pins.
 */
export function classifySemverDrift(
  actual: string,
  expected: string,
): "ok" | "safe" | "major" | "pinned" {
  const aTrim = actual.trim();
  const eTrim = expected.trim();
  if (aTrim === eTrim) return "ok";
  if (aTrim.startsWith("=")) return "pinned";

  const a = parseSemverTuple(aTrim);
  const e = parseSemverTuple(eTrim);
  if (!a || !e) return "major";

  if (a[0] !== e[0]) return "major";
  if (a[0] === 0 && a[1] !== e[1]) return "major";
  return "safe";
}

export function expectedRustChannel(
  repoName: string,
  bom: FleetBom,
): string | null {
  const policy = bom.repos[repoName];
  if (!policy || policy.rust_channel === "none") return null;
  return policy.rust_channel === "nightly"
    ? bom.toolchains.rust_nightly
    : bom.toolchains.rust_stable;
}

export function reconcileRustToolchainToml(
  content: string,
  expectedChannel: string,
): { text: string; drift: DriftItem | null } {
  const lines = content.split("\n");
  let inToolchain = false;
  let actual: string | null = null;
  let changed = false;

  const next = lines.map((line) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("[")) {
      inToolchain = trimmed === "[toolchain]";
      return line;
    }
    if (!inToolchain) return line;
    const m = line.match(/^(\s*channel\s*=\s*")([^"]+)(".*)$/);
    if (m) {
      actual = m[2]!;
      if (actual !== expectedChannel) {
        changed = true;
        return `${m[1]}${expectedChannel}${m[3]}`;
      }
    }
    return line;
  });

  return {
    text: next.join("\n"),
    drift:
      actual !== null && changed
        ? {
            category: "toolchains",
            severity: "safe",
            file: "rust-toolchain.toml",
            item: "toolchain.channel",
            actual,
            expected: expectedChannel,
          }
        : null,
  };
}

/**
 * Line-preserving reconciler for root `Cargo.toml` (`[workspace.package]` and `[workspace.dependencies]`).
 * Preserves comments, feature arrays, key order, and formatting.
 */
export function reconcileCargoToml(
  content: string,
  bom: FleetBom,
  opts: { includeMajor?: boolean } = {},
): { text: string; drifts: DriftItem[] } {
  const lines = content.split("\n");
  let section = "";
  const drifts: DriftItem[] = [];

  const next = lines.map((line) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("[") && !trimmed.startsWith("[[")) {
      section = trimmed.replace(/\s+#.*$/, "");
      return line;
    }
    if (trimmed === "" || trimmed.startsWith("#")) return line;

    if (section === "[workspace.package]") {
      const ed = line.match(/^(\s*edition\s*=\s*")([^"]+)(".*)$/);
      if (ed && ed[2] !== bom.toolchains.rust_edition) {
        drifts.push({
          category: "toolchains",
          severity: "safe",
          file: "Cargo.toml",
          item: "workspace.package.edition",
          actual: ed[2]!,
          expected: bom.toolchains.rust_edition,
        });
        return `${ed[1]}${bom.toolchains.rust_edition}${ed[3]}`;
      }
      const rv = line.match(/^(\s*rust-version\s*=\s*")([^"]+)(".*)$/);
      if (rv && rv[2] !== bom.toolchains.rust_version) {
        drifts.push({
          category: "toolchains",
          severity: "safe",
          file: "Cargo.toml",
          item: "workspace.package.rust-version",
          actual: rv[2]!,
          expected: bom.toolchains.rust_version,
        });
        return `${rv[1]}${bom.toolchains.rust_version}${rv[3]}`;
      }
      return line;
    }

    if (section === "[workspace.dependencies]") {
      // Form 1: crate = "1.2.3"
      const simple = line.match(/^(\s*([A-Za-z0-9_-]+)\s*=\s*")([^"]+)(".*)$/);
      if (simple) {
        const name = simple[2]!;
        const actual = simple[3]!;
        const expected = bom.crates[name];
        if (!expected) return line;
        const kind = classifySemverDrift(actual, expected);
        if (kind === "ok") return line;
        drifts.push({
          category: "crates",
          severity: kind,
          file: "Cargo.toml",
          item: name,
          actual,
          expected,
        });
        if (kind === "safe" || opts.includeMajor) {
          return `${simple[1]}${expected}${simple[4]}`;
        }
        return line;
      }

      // Form 2: crate = { version = "1.2.3", features = [...] }
      const inline = line.match(
        /^(\s*([A-Za-z0-9_-]+)\s*=\s*\{.*\bversion\s*=\s*")([^"]+)(".*\})(.*)$/,
      );
      if (inline) {
        const name = inline[2]!;
        const actual = inline[3]!;
        // Skip workspace-internal path/git overrides.
        if (/\b(?:path|git)\s*=/.test(line)) return line;
        const expected = bom.crates[name];
        if (!expected) return line;
        const kind = classifySemverDrift(actual, expected);
        if (kind === "ok") return line;
        drifts.push({
          category: "crates",
          severity: kind,
          file: "Cargo.toml",
          item: name,
          actual,
          expected,
        });
        if (kind === "safe" || opts.includeMajor) {
          return `${inline[1]}${expected}${inline[4]}${inline[5]}`;
        }
      }
    }

    return line;
  });

  return { text: next.join("\n"), drifts };
}

/**
 * Reconciles `workspaces.catalog` (or top-level `catalog`) and flags drifted BOM versions
 * in root `dependencies`/`devDependencies` of `package.json`.
 */
export function reconcilePackageJson(
  content: string,
  bom: FleetBom,
  opts: { includeMajor?: boolean } = {},
): { text: string; drifts: DriftItem[] } {
  const parsed = JSON.parse(content) as Record<string, unknown>;
  const drifts: DriftItem[] = [];
  let mutated = false;

  const reconcileMap = (
    map: Record<string, string> | undefined,
    scope: string,
  ) => {
    if (!map) return;
    for (const [pkg, actual] of Object.entries(map)) {
      if (
        typeof actual !== "string" ||
        actual.startsWith("workspace:") ||
        actual.startsWith("catalog:") ||
        actual.startsWith("https://")
      ) {
        continue;
      }
      const expected = bom.packages[pkg];
      if (!expected) continue;
      const kind = classifySemverDrift(actual, expected);
      if (kind === "ok") continue;
      drifts.push({
        category: "packages",
        severity: kind,
        file: "package.json",
        item: `${scope}.${pkg}`,
        actual,
        expected,
      });
      if (kind === "safe" || opts.includeMajor) {
        map[pkg] = expected;
        mutated = true;
      }
    }
  };

  const ws = parsed.workspaces as
    { catalog?: Record<string, string> } | undefined;
  reconcileMap(ws?.catalog, "workspaces.catalog");
  reconcileMap(parsed.catalog as Record<string, string> | undefined, "catalog");
  reconcileMap(
    parsed.dependencies as Record<string, string> | undefined,
    "dependencies",
  );
  reconcileMap(
    parsed.devDependencies as Record<string, string> | undefined,
    "devDependencies",
  );

  const text = mutated ? `${JSON.stringify(parsed, null, 2)}\n` : content;
  return { text, drifts };
}

/**
 * Reconciles `uses: owner/repo@ref` pins in a GitHub Actions workflow file against `bom.actions`.
 */
export function reconcileWorkflowYaml(
  content: string,
  file: string,
  bom: FleetBom,
): { text: string; drifts: DriftItem[] } {
  const drifts: DriftItem[] = [];
  const lines = content.split("\n");
  const orgPrefix = `${bom.meta.organization}/`;

  const next = lines.map((line) => {
    const m = line.match(
      /^(\s*(?:-\s*)?uses:\s*)["']?([A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+)@([^\s#"']+)["']?(\s*#.*)?$/,
    );
    if (!m) return line;
    const prefix = m[1]!;
    const action = m[2]!;
    const actualRef = m[3]!;

    // First-party reusable workflows in our org are tracked on @main or @vX tags by design.
    if (action.startsWith(orgPrefix)) return line;

    const pin = bom.actions[action];
    if (pin) {
      if (actualRef === pin.sha) return line;
      drifts.push({
        category: "actions",
        severity: "safe",
        file,
        item: action,
        actual: actualRef,
        expected: `${pin.sha} (${pin.tag})`,
      });
      return `${prefix}${action}@${pin.sha} # ${pin.tag}`;
    }

    if (!SHA40_RE.test(actualRef)) {
      drifts.push({
        category: "actions",
        severity: "advisory",
        file,
        item: action,
        actual: actualRef,
        expected: "<40-char commit SHA>",
      });
    }
    return line;
  });

  return { text: next.join("\n"), drifts };
}

function captureGit(args: string[], cwd: string): { ok: boolean; out: string } {
  const proc = Bun.spawnSync(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    ok: proc.exitCode === 0,
    out: new TextDecoder().decode(proc.stdout).trim(),
  };
}

export function auditRepo(
  repo: FleetRepo,
  repoDir: string,
  bom: FleetBom,
  opts: ReconcileOptions = {},
): RepoBomReport {
  if (!existsSync(join(repoDir, ".git"))) {
    return {
      repo: repo.name,
      present: false,
      dirtyFiles: 0,
      workflowCount: 0,
      usesReusableCi: false,
      drifts: [],
    };
  }

  const only = opts.only;
  const allow = (cat: DriftCategory) => !only || only.has(cat);
  const drifts: DriftItem[] = [];
  const dirtyOut = captureGit(["status", "--short"], repoDir).out;
  const dirtyFiles = dirtyOut ? dirtyOut.split("\n").length : 0;

  // 1. Toolchains (.bun-version + rust-toolchain.toml)
  if (allow("toolchains")) {
    const bunVerPath = join(repoDir, ".bun-version");
    if (repo.syncBunVersion !== false) {
      const actualBun = existsSync(bunVerPath)
        ? readFileSync(bunVerPath, "utf8").trim()
        : "<missing>";
      if (actualBun !== bom.toolchains.bun) {
        drifts.push({
          category: "toolchains",
          severity: "safe",
          file: ".bun-version",
          item: "bun",
          actual: actualBun,
          expected: bom.toolchains.bun,
        });
      }
    }

    const expRust = expectedRustChannel(repo.name, bom);
    const rtPath = join(repoDir, "rust-toolchain.toml");
    if (expRust && existsSync(rtPath)) {
      const { drift } = reconcileRustToolchainToml(
        readFileSync(rtPath, "utf8"),
        expRust,
      );
      if (drift) drifts.push(drift);
    }
  }

  // 2. Cargo.toml ([workspace.package] + [workspace.dependencies])
  const cargoPath = join(repoDir, "Cargo.toml");
  if (existsSync(cargoPath) && (allow("toolchains") || allow("crates"))) {
    const res = reconcileCargoToml(readFileSync(cargoPath, "utf8"), bom);
    for (const d of res.drifts) {
      if (allow(d.category)) drifts.push(d);
    }
  }

  // 3. package.json (workspaces.catalog + root deps)
  const pkgPath = join(repoDir, "package.json");
  if (existsSync(pkgPath) && allow("packages")) {
    const res = reconcilePackageJson(readFileSync(pkgPath, "utf8"), bom);
    drifts.push(...res.drifts);
  }

  // 4. GitHub Actions workflows
  const wfDir = join(repoDir, ".github/workflows");
  let workflowCount = 0;
  let usesReusableCi = false;
  if (existsSync(wfDir)) {
    const hubPrefix = `${bom.meta.hub_repo}/.github/workflows/reusable-`;
    for (const rel of [...new Glob("*.{yml,yaml}").scanSync(wfDir)].sort()) {
      workflowCount++;
      const full = join(wfDir, rel);
      const raw = readFileSync(full, "utf8");
      if (raw.includes(hubPrefix)) usesReusableCi = true;
      if (allow("actions")) {
        const res = reconcileWorkflowYaml(raw, `.github/workflows/${rel}`, bom);
        drifts.push(...res.drifts);
      }
    }
  }

  return {
    repo: repo.name,
    present: true,
    dirtyFiles,
    workflowCount,
    usesReusableCi,
    drifts,
  };
}

export function syncRepo(
  repo: FleetRepo,
  repoDir: string,
  bom: FleetBom,
  opts: {
    dryRun: boolean;
    includeMajor: boolean;
    allowDirty: boolean;
    only?: Set<DriftCategory>;
  },
): {
  repo: string;
  skippedDirty: boolean;
  filesUpdated: string[];
  applied: number;
  skippedMajor: number;
} {
  if (!existsSync(join(repoDir, ".git"))) {
    return {
      repo: repo.name,
      skippedDirty: false,
      filesUpdated: [],
      applied: 0,
      skippedMajor: 0,
    };
  }

  const dirtyOut = captureGit(["status", "--short"], repoDir).out;
  if (dirtyOut.length > 0 && !opts.allowDirty) {
    return {
      repo: repo.name,
      skippedDirty: true,
      filesUpdated: [],
      applied: 0,
      skippedMajor: 0,
    };
  }

  const allow = (cat: DriftCategory) => !opts.only || opts.only.has(cat);
  const filesUpdated: string[] = [];
  let applied = 0;
  let skippedMajor = 0;

  if (allow("toolchains")) {
    const bunVerPath = join(repoDir, ".bun-version");
    if (repo.syncBunVersion !== false) {
      const cur = existsSync(bunVerPath)
        ? readFileSync(bunVerPath, "utf8").trim()
        : "";
      if (cur !== bom.toolchains.bun) {
        if (!opts.dryRun) writeFileSync(bunVerPath, `${bom.toolchains.bun}\n`);
        filesUpdated.push(".bun-version");
        applied++;
      }
    }
    const expRust = expectedRustChannel(repo.name, bom);
    const rtPath = join(repoDir, "rust-toolchain.toml");
    if (expRust && existsSync(rtPath)) {
      const orig = readFileSync(rtPath, "utf8");
      const res = reconcileRustToolchainToml(orig, expRust);
      if (res.drift && res.text !== orig) {
        if (!opts.dryRun) writeFileSync(rtPath, res.text);
        filesUpdated.push("rust-toolchain.toml");
        applied++;
      }
    }
  }

  const cargoPath = join(repoDir, "Cargo.toml");
  if (existsSync(cargoPath) && (allow("toolchains") || allow("crates"))) {
    const orig = readFileSync(cargoPath, "utf8");
    const res = reconcileCargoToml(orig, bom, {
      includeMajor: opts.includeMajor,
    });
    const relevant = res.drifts.filter((d) => allow(d.category));
    const majorCount = relevant.filter(
      (d) =>
        (d.severity === "major" || d.severity === "pinned") &&
        !opts.includeMajor,
    ).length;
    skippedMajor += majorCount;
    if (res.text !== orig) {
      // Only write if permitted categories actually changed.
      const safeCount = relevant.length - majorCount;
      if (safeCount > 0 || opts.includeMajor) {
        if (!opts.dryRun) writeFileSync(cargoPath, res.text);
        filesUpdated.push("Cargo.toml");
        applied += relevant.length - majorCount;
      }
    }
  }

  const pkgPath = join(repoDir, "package.json");
  if (existsSync(pkgPath) && allow("packages")) {
    const orig = readFileSync(pkgPath, "utf8");
    const res = reconcilePackageJson(orig, bom, {
      includeMajor: opts.includeMajor,
    });
    const majorCount = res.drifts.filter(
      (d) =>
        (d.severity === "major" || d.severity === "pinned") &&
        !opts.includeMajor,
    ).length;
    skippedMajor += majorCount;
    if (res.text !== orig) {
      if (!opts.dryRun) writeFileSync(pkgPath, res.text);
      filesUpdated.push("package.json");
      applied += res.drifts.length - majorCount;
    }
  }

  const wfDir = join(repoDir, ".github/workflows");
  if (existsSync(wfDir) && allow("actions")) {
    for (const rel of [...new Glob("*.{yml,yaml}").scanSync(wfDir)].sort()) {
      const full = join(wfDir, rel);
      const orig = readFileSync(full, "utf8");
      const res = reconcileWorkflowYaml(orig, `.github/workflows/${rel}`, bom);
      const safeChanges = res.drifts.filter(
        (d) => d.severity === "safe",
      ).length;
      if (res.text !== orig && safeChanges > 0) {
        if (!opts.dryRun) writeFileSync(full, res.text);
        filesUpdated.push(`.github/workflows/${rel}`);
        applied += safeChanges;
      }
    }
  }

  return {
    repo: repo.name,
    skippedDirty: false,
    filesUpdated,
    applied,
    skippedMajor,
  };
}

/**
 * Renders a standardized thin declarative CI caller referencing `aphrody-kit` reusable workflows.
 */
export function renderThinCi(repo: FleetRepo, bom: FleetBom): string {
  const policy = bom.repos[repo.name] ?? {
    version_scheme: "semver",
    rust_channel: "none",
    runner: "ubuntu-latest",
  };
  const runsOn =
    policy.runner === "cluster"
      ? `'["self-hosted", "linux", "x64", "cluster"]'`
      : `'["ubuntu-latest"]'`;
  const hub = `${bom.meta.hub_repo}/.github/workflows`;
  const ref = bom.meta.hub_ref;

  const jobs: string[] = [];
  if (repo.manifestPaths.length > 0) {
    jobs.push(`  bun:
    uses: ${hub}/reusable-bun-ci.yml@${ref}
    with:
      runs_on: ${runsOn}
      test_cmd: "bun test"
      run_gitleaks: true`);
  }

  if (policy.rust_channel !== "none") {
    const siblingLines = policy.sibling_repo
      ? `\n      sibling_repo: "${policy.sibling_repo}"\n      checkout_path: "${repo.name}"`
      : "";
    jobs.push(`  rust:
    uses: ${hub}/reusable-rust-ci.yml@${ref}
    with:
      runs_on: ${runsOn}${siblingLines}
      run_cargo_deny: true`);
  }

  jobs.push(`  hygiene:
    uses: ${hub}/reusable-hygiene-ci.yml@${ref}
    with:
      runs_on: ${runsOn}
      repo_name: "${repo.name}"`);

  return `name: CI

on:
  push:
    branches: [main]
    paths-ignore: ["docs/**", "**/*.md", ".agents/**", ".claude/**"]
  pull_request:
    branches: [main]
    paths-ignore: ["docs/**", "**/*.md", ".agents/**", ".claude/**"]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: ci-\${{ github.ref }}
  cancel-in-progress: \${{ github.ref != 'refs/heads/main' }}

jobs:
${jobs.join("\n\n")}
`;
}

function parseFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
}

function parseCategorySet(raw?: string): Set<DriftCategory> | undefined {
  if (!raw) return undefined;
  const valid = new Set<DriftCategory>([
    "toolchains",
    "crates",
    "packages",
    "actions",
  ]);
  const out = new Set<DriftCategory>();
  for (const part of raw.split(",").map((s) => s.trim())) {
    if (!part) continue;
    if (!valid.has(part as DriftCategory)) {
      throw new Error(
        `Invalid --only category '${part}'. Expected: toolchains,crates,packages,actions`,
      );
    }
    out.add(part as DriftCategory);
  }
  return out;
}

function printAuditTable(reports: RepoBomReport[]): void {
  console.log("Aphrody Labs Fleet BOM Audit (fleet.bom.toml)\n");
  console.log(
    "Repo".padEnd(14) +
      "Dirty".padEnd(7) +
      "WF".padEnd(5) +
      "Reusable".padEnd(10) +
      "Safe".padEnd(7) +
      "Major".padEnd(7) +
      "Adv".padEnd(6) +
      "Status",
  );
  console.log("-".repeat(66));

  let totalSafe = 0;
  let totalMajor = 0;
  let totalAdv = 0;
  for (const r of reports) {
    const safe = r.drifts.filter((d) => d.severity === "safe").length;
    const major = r.drifts.filter(
      (d) => d.severity === "major" || d.severity === "pinned",
    ).length;
    const adv = r.drifts.filter((d) => d.severity === "advisory").length;
    totalSafe += safe;
    totalMajor += major;
    totalAdv += adv;
    const status = !r.present
      ? "MISSING"
      : safe === 0 && major === 0
        ? "ALIGNED"
        : safe > 0
          ? "DRIFT"
          : "MAJOR-ONLY";
    console.log(
      r.repo.padEnd(14) +
        String(r.dirtyFiles).padEnd(7) +
        String(r.workflowCount).padEnd(5) +
        (r.usesReusableCi ? "yes" : "no").padEnd(10) +
        String(safe).padEnd(7) +
        String(major).padEnd(7) +
        String(adv).padEnd(6) +
        status,
    );
  }
  console.log("-".repeat(66));
  console.log(
    `Totals: safe_drift=${totalSafe} major_or_pinned=${totalMajor} advisory_unpinned_actions=${totalAdv}`,
  );
}

if (import.meta.main) {
  const [sub = "audit", ...rest] = Bun.argv.slice(2);
  const fleet = loadFleetManifest();
  const bom = loadFleetBom();
  const srcRoot = resolve(WORKSPACE_ROOT, "..");

  const repoFilterRaw = parseFlagValue(rest, "--repos");
  const repoFilter = repoFilterRaw
    ? new Set(repoFilterRaw.split(",").map((s) => s.trim()))
    : null;
  const only = parseCategorySet(parseFlagValue(rest, "--only"));
  const selectedRepos = fleet.repos.filter(
    (r) => !repoFilter || repoFilter.has(r.name),
  );

  if (sub === "audit" || sub === "check") {
    const reports = selectedRepos.map((repo) =>
      auditRepo(repo, join(srcRoot, repo.name), bom, { only }),
    );
    if (rest.includes("--json")) {
      console.log(JSON.stringify(reports, null, 2));
    } else {
      printAuditTable(reports);
      for (const r of reports) {
        if (r.drifts.length === 0) continue;
        console.log(`\n[${r.repo}] (${r.drifts.length} drift item(s)):`);
        for (const d of r.drifts) {
          console.log(
            `  - [${d.category}/${d.severity}] ${d.file} :: ${d.item}: ${d.actual} -> ${d.expected}`,
          );
        }
      }
    }

    if (sub === "check") {
      const strictMajor = rest.includes("--strict-major");
      const failing = reports.reduce(
        (acc, r) =>
          acc +
          r.drifts.filter(
            (d) =>
              d.severity === "safe" || (strictMajor && d.severity === "major"),
          ).length,
        0,
      );
      process.exit(failing > 0 ? 1 : 0);
    }
  } else if (sub === "sync") {
    const apply = rest.includes("--apply");
    const dryRun = !apply;
    const includeMajor = rest.includes("--include-major");
    const allowDirty = rest.includes("--allow-dirty");

    console.log(
      `[fleet-bom] sync mode=${dryRun ? "DRY-RUN" : "APPLY"} includeMajor=${includeMajor} allowDirty=${allowDirty}\n`,
    );
    let totalApplied = 0;
    let totalSkippedDirty = 0;
    let totalSkippedMajor = 0;

    for (const repo of selectedRepos) {
      const res = syncRepo(repo, join(srcRoot, repo.name), bom, {
        dryRun,
        includeMajor,
        allowDirty,
        only,
      });
      if (res.skippedDirty) {
        console.log(
          `[fleet-bom] SKIP ${res.repo} (dirty working tree; pass --allow-dirty to override)`,
        );
        totalSkippedDirty++;
        continue;
      }
      totalApplied += res.applied;
      totalSkippedMajor += res.skippedMajor;
      if (res.filesUpdated.length === 0) {
        console.log(
          `[fleet-bom] OK   ${res.repo} (0 safe updates, ${res.skippedMajor} major/pinned skipped)`,
        );
      } else {
        console.log(
          `[fleet-bom] ${dryRun ? "PLAN" : "SYNC"} ${res.repo}: ${res.applied} update(s) across ${res.filesUpdated.join(", ")} (${res.skippedMajor} major/pinned skipped)`,
        );
      }
    }
    console.log(
      `\n[fleet-bom] summary: updates=${totalApplied} skipped_dirty=${totalSkippedDirty} skipped_major=${totalSkippedMajor}`,
    );
  } else if (sub === "render-ci") {
    const targetName = rest[0];
    const repo = fleet.repos.find((r) => r.name === targetName);
    if (!repo) {
      console.error(
        `Usage: bun scripts/fleet-bom.ts render-ci <${fleet.repos.map((r) => r.name).join("|")}>`,
      );
      process.exit(2);
    }
    console.log(renderThinCi(repo, bom));
  } else {
    console.error(
      "Usage: bun scripts/fleet-bom.ts <audit|check|sync|render-ci> [options]",
    );
    process.exit(2);
  }
}
