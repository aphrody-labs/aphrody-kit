#!/usr/bin/env bun
/**
 * Aphrody Labs Fleet Control Plane (`fleet.json`).
 *
 * Subcommands:
 *   status  [--cluster] [--json]       Audit all 7 repos for drift, dirty trees, and cluster parity.
 *   upgrade --version X.Y.Z [--dry-run] [--repos a,b]
 *                                      Atomically upgrade `@aphrody/*` release tarballs in CLEAN repos,
 *                                      run `bun install` + declared verification gates, rollback on failure.
 *   route   <key> [replicas]           Deterministic HRW placement onto cluster nodes (n1..n4).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { readRootManifest, WORKSPACE_ROOT } from "./workspace.ts";

export interface ClusterNode {
  id: string;
  weight: number;
  role: string;
}

export interface FleetRepo {
  name: string;
  url: string;
  agentsMode: "submodules" | "repo-local";
  syncBunVersion?: boolean;
  manifestPaths: string[];
  verifyCommands: string[][];
}

export interface FleetManifest {
  schemaVersion: number;
  organization: string;
  clusterHub: {
    sshHost: string;
    srcRootEnv: string;
    sharedRootEnv: string;
    nfsMountEnv: string;
  };
  clusterNodes: ClusterNode[];
  repos: FleetRepo[];
}

export interface RepoStatus {
  name: string;
  present: boolean;
  head: string | null;
  ahead: number;
  behind: number;
  dirtyFiles: number;
  bunVersionMatch: boolean;
  hasChangelog: boolean;
  kitVersions: string[];
  drifted: boolean;
  clusterHead?: string | null;
  clusterSynced?: boolean;
}

const RELEASE_URL_RE =
  /https:\/\/github\.com\/aphrody-labs\/aphrody-kit\/releases\/download\/v(\d+\.\d+\.\d+)\/(aphrody-[a-z-]+)-\d+\.\d+\.\d+\.tgz/g;

/** Pure BigInt Wyhash64 matching `aphrody-corelib::wyhash64` for zero-FFI cluster routing. */
export function wyhash64Js(data: Uint8Array, seed = 0n): bigint {
  const K0 = 0xa0761d6478bd642fn;
  const K1 = 0xe7037ed1a0b428dbn;
  const K2 = 0x8ebc6af09c88c6e3n;
  const MASK64 = 0xffffffffffffffffn;
  const mix = (a: bigint, b: bigint): bigint => {
    const wide = (a & MASK64) * (b & MASK64);
    return ((wide & MASK64) ^ (wide >> 64n)) & MASK64;
  };

  let acc = (seed ^ mix(seed ^ K0, K1)) & MASK64;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let i = 0;
  for (; i + 8 <= data.byteLength; i += 8) {
    acc = mix(acc ^ view.getBigUint64(i, true), K1);
  }
  const rem = data.byteLength - i;
  if (rem > 0) {
    const tail = new Uint8Array(8);
    tail.set(data.subarray(i));
    const tailWord = new DataView(tail.buffer).getBigUint64(0, true);
    acc = mix(acc ^ tailWord, K2);
  }
  return mix(acc ^ BigInt(data.byteLength), K0);
}

/** Deterministic weighted Highest Random Weight (HRW) router matching `aphrody-corelib`. */
export function routeClusterNodes(
  nodes: readonly ClusterNode[],
  key: string,
  replicas = 1,
  seed = 0n,
): ClusterNode[] {
  if (nodes.length === 0 || replicas <= 0) return [];
  const enc = new TextEncoder();
  const keyHash = wyhash64Js(enc.encode(key), seed);
  const scored = nodes.map((node) => {
    const h = wyhash64Js(enc.encode(node.id), keyHash ^ seed);
    return { node, score: h * BigInt(Math.max(1, node.weight)) };
  });
  scored.sort((a, b) => {
    if (a.score !== b.score) return b.score > a.score ? 1 : -1;
    return a.node.id.localeCompare(b.node.id);
  });
  return scored.slice(0, replicas).map((s) => s.node);
}

export function extractKitVersions(manifestText: string): string[] {
  const found = new Set<string>();
  for (const match of manifestText.matchAll(RELEASE_URL_RE)) {
    if (match[1]) found.add(match[1]);
  }
  return [...found].sort();
}

export function rewriteKitReleaseUrls(
  manifestText: string,
  targetVersion: string,
): { text: string; replacements: number } {
  let replacements = 0;
  const text = manifestText.replace(
    RELEASE_URL_RE,
    (_full, _oldVer: string, pkgSlug: string) => {
      replacements++;
      return `https://github.com/aphrody-labs/aphrody-kit/releases/download/v${targetVersion}/${pkgSlug}-${targetVersion}.tgz`;
    },
  );
  return { text, replacements };
}

export function loadFleetManifest(root = WORKSPACE_ROOT): FleetManifest {
  return JSON.parse(
    readFileSync(join(root, "fleet.json"), "utf8"),
  ) as FleetManifest;
}

function capture(cmd: string[], cwd: string): { ok: boolean; out: string } {
  const proc = Bun.spawnSync(cmd, {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    ok: proc.exitCode === 0,
    out: new TextDecoder().decode(proc.stdout).trim(),
  };
}

function runInherited(cmd: string[], cwd: string): boolean {
  const proc = Bun.spawnSync(cmd, {
    cwd,
    stdio: ["inherit", "inherit", "inherit"],
  });
  return proc.exitCode === 0;
}

function fetchClusterHeads(fleet: FleetManifest): Map<string, string> {
  const names = fleet.repos.map((r) => r.name).join(" ");
  const srcRoot =
    Bun.env[fleet.clusterHub.srcRootEnv] ??
    ["", "srv", "xbuild", "src"].join("/");
  const script = `for r in ${names}; do d="${srcRoot}/$r"; [ -d "$d/.git" ] && echo "$r $(git -C "$d" rev-parse --short HEAD)"; done`;
  const res = capture(
    [
      "ssh",
      "-o",
      "BatchMode=yes",
      "-o",
      "ConnectTimeout=5",
      fleet.clusterHub.sshHost,
      script,
    ],
    WORKSPACE_ROOT,
  );
  const map = new Map<string, string>();
  if (!res.ok) return map;
  for (const line of res.out.split("\n")) {
    const [name, sha] = line.trim().split(/\s+/);
    if (name && sha) map.set(name, sha);
  }
  return map;
}

function collectStatus(includeCluster: boolean): RepoStatus[] {
  const fleet = loadFleetManifest();
  const kitVersion = readRootManifest().version;
  const expectedBun = readFileSync(
    join(WORKSPACE_ROOT, ".bun-version"),
    "utf8",
  ).trim();
  const srcRoot = resolve(WORKSPACE_ROOT, "..");
  const clusterHeads = includeCluster ? fetchClusterHeads(fleet) : null;

  return fleet.repos.map((repo) => {
    const dir = join(srcRoot, repo.name);
    if (!existsSync(join(dir, ".git"))) {
      return {
        name: repo.name,
        present: false,
        head: null,
        ahead: 0,
        behind: 0,
        dirtyFiles: 0,
        bunVersionMatch: false,
        hasChangelog: false,
        kitVersions: [],
        drifted: true,
      };
    }

    const head =
      capture(["git", "rev-parse", "--short", "HEAD"], dir).out || null;
    const ab = capture(
      ["git", "rev-list", "--left-right", "--count", "origin/main...HEAD"],
      dir,
    );
    const [behindStr = "0", aheadStr = "0"] = ab.ok ? ab.out.split(/\s+/) : [];
    const dirtyOut = capture(["git", "status", "--short"], dir).out;
    const dirtyFiles = dirtyOut ? dirtyOut.split("\n").length : 0;

    const bunFile = join(dir, ".bun-version");
    const bunVersionMatch =
      repo.syncBunVersion === false ||
      (existsSync(bunFile) &&
        readFileSync(bunFile, "utf8").trim() === expectedBun);

    const kitVersionSet = new Set<string>();
    for (const rel of repo.manifestPaths) {
      const full = join(dir, rel);
      if (existsSync(full)) {
        for (const v of extractKitVersions(readFileSync(full, "utf8"))) {
          kitVersionSet.add(v);
        }
      }
    }
    const kitVersions = [...kitVersionSet].sort();
    const versionDrift = kitVersions.some((v) => v !== kitVersion);
    const clusterHead = clusterHeads
      ? (clusterHeads.get(repo.name) ?? null)
      : undefined;
    const clusterSynced =
      clusterHeads && head && clusterHead
        ? head.startsWith(clusterHead) || clusterHead.startsWith(head)
        : undefined;

    return {
      name: repo.name,
      present: true,
      head,
      ahead: Number(aheadStr) || 0,
      behind: Number(behindStr) || 0,
      dirtyFiles,
      bunVersionMatch,
      hasChangelog: existsSync(join(dir, "CHANGELOG.md")),
      kitVersions,
      drifted: versionDrift || !bunVersionMatch || clusterSynced === false,
      clusterHead,
      clusterSynced,
    };
  });
}

function cmdUpgrade(args: string[]): number {
  const verIdx = args.indexOf("--version");
  const targetVersion =
    verIdx >= 0 && args[verIdx + 1]
      ? args[verIdx + 1]!
      : readRootManifest().version;
  if (!/^\d+\.\d+\.\d+$/.test(targetVersion)) {
    console.error(`Invalid target version: ${targetVersion}`);
    return 2;
  }
  const dryRun = args.includes("--dry-run");
  const reposIdx = args.indexOf("--repos");
  const filterSet =
    reposIdx >= 0 && args[reposIdx + 1]
      ? new Set(args[reposIdx + 1]!.split(",").map((s) => s.trim()))
      : null;

  const fleet = loadFleetManifest();
  const srcRoot = resolve(WORKSPACE_ROOT, "..");
  let upgraded = 0;
  let skipped = 0;
  let failed = 0;

  for (const repo of fleet.repos) {
    if (repo.name === "aphrody-kit") continue;
    if (filterSet && !filterSet.has(repo.name)) continue;
    const dir = join(srcRoot, repo.name);
    if (!existsSync(join(dir, ".git"))) continue;

    const dirty = capture(["git", "status", "--short"], dir).out;
    if (dirty.length > 0) {
      console.log(
        `[fleet] SKIP ${repo.name} (dirty working tree: ${dirty.split("\n").length} files)`,
      );
      skipped++;
      continue;
    }

    const backups = new Map<string, string>();
    let totalReplacements = 0;
    for (const rel of repo.manifestPaths) {
      const full = join(dir, rel);
      if (!existsSync(full)) continue;
      const orig = readFileSync(full, "utf8");
      const { text, replacements } = rewriteKitReleaseUrls(orig, targetVersion);
      if (replacements > 0 && text !== orig) {
        backups.set(full, orig);
        totalReplacements += replacements;
        if (!dryRun) writeFileSync(full, text);
      }
    }

    if (totalReplacements === 0) {
      console.log(
        `[fleet] OK   ${repo.name} (already at v${targetVersion} or no kit URLs)`,
      );
      continue;
    }

    if (dryRun) {
      console.log(
        `[fleet] PLAN ${repo.name}: would update ${totalReplacements} @aphrody/* URL(s) -> v${targetVersion}`,
      );
      continue;
    }

    console.log(
      `\n[fleet] Upgrading ${repo.name} (${totalReplacements} URL(s) -> v${targetVersion})...`,
    );
    const installDirs = new Set([...backups.keys()].map((p) => dirname(p)));
    let ok = true;
    for (const installDir of installDirs) {
      if (!runInherited(["bun", "install"], installDir)) {
        ok = false;
        break;
      }
    }
    if (ok) {
      for (const cmd of repo.verifyCommands) {
        if (!runInherited(cmd, dir)) {
          ok = false;
          break;
        }
      }
    }

    if (!ok) {
      console.error(`[fleet] ROLLBACK ${repo.name}: verification failed!`);
      for (const [path, orig] of backups) writeFileSync(path, orig);
      capture(["git", "checkout", "--", "bun.lock"], dir);
      failed++;
    } else {
      console.log(
        `[fleet] PASS ${repo.name} upgraded & verified on v${targetVersion}`,
      );
      upgraded++;
    }
  }

  console.log(
    `\n[fleet] summary: upgraded=${upgraded} skipped_dirty=${skipped} failed=${failed}`,
  );
  return failed > 0 ? 1 : 0;
}

if (import.meta.main) {
  const [sub = "status", ...rest] = Bun.argv.slice(2);
  if (sub === "status") {
    const includeCluster = rest.includes("--cluster");
    const asJson = rest.includes("--json");
    const statuses = collectStatus(includeCluster);
    if (asJson) {
      console.log(JSON.stringify(statuses, null, 2));
    } else {
      const kitVer = readRootManifest().version;
      console.log(
        `Aphrody Labs Fleet Status (target aphrody-kit v${kitVer})\n`,
      );
      console.log(
        "Repo".padEnd(14) +
          "HEAD".padEnd(12) +
          "Dirty".padEnd(7) +
          "Kit Ver".padEnd(12) +
          "Bun".padEnd(6) +
          (includeCluster ? "Cluster".padEnd(12) : "") +
          "State",
      );
      console.log("-".repeat(includeCluster ? 76 : 64));
      for (const s of statuses) {
        const kit = s.kitVersions.length > 0 ? s.kitVersions.join(",") : "—";
        const clusterCol = includeCluster
          ? (s.clusterHead ?? "n/a").padEnd(12)
          : "";
        const state = !s.present
          ? "MISSING"
          : s.drifted
            ? "DRIFT"
            : s.dirtyFiles > 0
              ? "DIRTY"
              : "CLEAN";
        console.log(
          s.name.padEnd(14) +
            (s.head ?? "—").padEnd(12) +
            String(s.dirtyFiles).padEnd(7) +
            kit.padEnd(12) +
            (s.bunVersionMatch ? "ok" : "DRIFT").padEnd(6) +
            clusterCol +
            state,
        );
      }
    }
  } else if (sub === "upgrade") {
    process.exit(cmdUpgrade(rest));
  } else if (sub === "route") {
    const key = rest[0];
    const replicas = Number(rest[1] ?? "2");
    if (!key) {
      console.error(
        "Usage: bun scripts/fleet-control.ts route <key> [replicas]",
      );
      process.exit(2);
    }
    const fleet = loadFleetManifest();
    const picked = routeClusterNodes(fleet.clusterNodes, key, replicas);
    console.log(JSON.stringify({ key, replicas, nodes: picked }, null, 2));
  } else {
    console.error("Usage: bun scripts/fleet-control.ts <status|upgrade|route>");
    process.exit(2);
  }
}
