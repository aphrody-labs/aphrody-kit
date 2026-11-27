#!/usr/bin/env bun
/**
 * Fetch prebuilt native (`libaphrody_abi`) and `.wasm` release artifacts with
 * fail-closed SHA-256 verification and atomic temp-file installation into
 * `~/.cache/aphrody/prebuilt`.
 *
 * Source order:
 *   1. Cloudflare R2 CDN (`https://releases.aphrody.com/aphrody-kit`) — zero GitHub API rate limit
 *   2. GitHub Releases fallback (`aphrody-labs/aphrody-kit`)
 */
import { createHash } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

const REPO = Bun.env.APHRODY_RELEASE_REPO ?? "aphrody-labs/aphrody-kit";
const RELEASES_HOST = "releases.aphrody.com";
const R2_BASE = (
  Bun.env.APHRODY_RELEASES_ORIGIN ?? `https://${RELEASES_HOST}`
).replace(/\/+$/, "");
const ALLOW_UNVERIFIED = Bun.argv.includes("--allow-unverified");
const FORCE_GITHUB = Bun.argv.includes("--github");
const POSITIONAL = Bun.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const TAG = POSITIONAL[0] ?? Bun.env.APHRODY_RELEASE_TAG ?? "latest";
const OUT_DIR =
  Bun.env.APHRODY_PREBUILT_DIR ??
  resolve(homedir(), ".cache", "aphrody", "prebuilt");
const TOKEN = Bun.env.GITHUB_TOKEN ?? Bun.env.GH_TOKEN;

interface ArtifactSpec {
  name: string;
  url: string;
}

function parseChecksums(txt: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of txt.split("\n")) {
    const m = /^([a-f0-9]{64})\s+\*?(.+)$/.exec(line.trim());
    if (m) map.set(m[2]!, m[1]!);
  }
  return map;
}

function writeAtomic(finalPath: string, data: Uint8Array | string) {
  const tmpPath = `${finalPath}.${process.pid}.tmp`;
  try {
    writeFileSync(tmpPath, data);
    renameSync(tmpPath, finalPath);
  } catch (err) {
    rmSync(tmpPath, { force: true });
    throw err;
  }
}

async function resolveFromR2(): Promise<{
  tag: string;
  checksumText: string;
  artifacts: ArtifactSpec[];
} | null> {
  if (FORCE_GITHUB) return null;
  try {
    const manifestUrl =
      TAG === "latest"
        ? `${R2_BASE}/aphrody-kit/latest.json`
        : `${R2_BASE}/aphrody-kit/${TAG}/release.json`;
    const res = await fetch(manifestUrl, {
      headers: { "User-Agent": "aphrody-prebuilt-fetcher" },
    });
    if (!res.ok) return null;
    const rel = (await res.json()) as {
      tag: string;
      releasesBase: string;
      prebuilt: string[];
    };
    const sumRes = await fetch(`${rel.releasesBase}/SHA256SUMS.txt`);
    if (!sumRes.ok) return null;
    const checksumText = await sumRes.text();
    return {
      tag: rel.tag,
      checksumText,
      artifacts: rel.prebuilt.map((name) => ({
        name,
        url: `${rel.releasesBase}/${name}`,
      })),
    };
  } catch {
    return null;
  }
}

async function resolveFromGitHub(): Promise<{
  tag: string;
  checksumText: string | null;
  artifacts: ArtifactSpec[];
}> {
  const headers: Record<string, string> = {
    "User-Agent": "aphrody-prebuilt-fetcher",
    Accept: "application/vnd.github+json",
  };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;
  const apiUrl =
    TAG === "latest"
      ? `https://api.github.com/repos/${REPO}/releases/latest`
      : `https://api.github.com/repos/${REPO}/releases/tags/${TAG}`;

  const relRes = await fetch(apiUrl, { headers });
  if (!relRes.ok) {
    throw new Error(
      `Failed to fetch release metadata from ${apiUrl}: HTTP ${relRes.status}`,
    );
  }
  const rel = (await relRes.json()) as {
    tag_name: string;
    assets: Array<{ name: string; browser_download_url: string }>;
  };

  const checksumAsset = rel.assets.find((a) => a.name === "SHA256SUMS.txt");
  let checksumText: string | null = null;
  if (checksumAsset) {
    const sumRes = await fetch(checksumAsset.browser_download_url, { headers });
    if (!sumRes.ok) {
      throw new Error(
        `Failed to download SHA256SUMS.txt: HTTP ${sumRes.status}`,
      );
    }
    checksumText = await sumRes.text();
  }

  return {
    tag: rel.tag_name,
    checksumText,
    artifacts: rel.assets
      .filter((a) => a.name !== "SHA256SUMS.txt" && !a.name.endsWith(".tgz"))
      .map((a) => ({ name: a.name, url: a.browser_download_url })),
  };
}

mkdirSync(OUT_DIR, { recursive: true });
const r2Resolved = await resolveFromR2();
const resolved = r2Resolved ?? (await resolveFromGitHub());
const sourceLabel = r2Resolved ? R2_BASE : REPO;

if (!resolved.checksumText && !ALLOW_UNVERIFIED) {
  throw new Error(
    `Release ${sourceLabel}@${resolved.tag} is missing SHA256SUMS.txt (pass --allow-unverified to bypass).`,
  );
}

const expectedSums = resolved.checksumText
  ? parseChecksums(resolved.checksumText)
  : new Map<string, string>();
if (resolved.checksumText) {
  writeAtomic(resolve(OUT_DIR, "SHA256SUMS.txt"), resolved.checksumText);
}

let downloaded = 0;
for (const asset of resolved.artifacts) {
  const expected = expectedSums.get(asset.name);
  if (!expected && !ALLOW_UNVERIFIED) {
    throw new Error(
      `No SHA-256 entry for ${asset.name} in SHA256SUMS.txt (refusing unverified binary).`,
    );
  }
  const res = await fetch(asset.url, {
    headers: { "User-Agent": "aphrody-prebuilt-fetcher" },
  });
  if (!res.ok) {
    throw new Error(`Failed to download ${asset.name}: HTTP ${res.status}`);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  if (expected) {
    const actual = createHash("sha256").update(buf).digest("hex");
    if (actual !== expected) {
      throw new Error(
        `SHA-256 mismatch for ${asset.name}: expected ${expected}, got ${actual}`,
      );
    }
  }
  writeAtomic(resolve(OUT_DIR, asset.name), buf);
  downloaded++;
}

console.log(
  `Fetched ${downloaded} SHA-256 verified prebuilt artifact(s) from ${sourceLabel}@${resolved.tag} -> ${OUT_DIR}`,
);
