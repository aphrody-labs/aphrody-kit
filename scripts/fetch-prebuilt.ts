#!/usr/bin/env bun
/**
 * Fetch prebuilt native (`libaphrody_abi`) and `.wasm` release artifacts from GitHub Releases
 * with SHA-256 verification into `~/.cache/aphrody/prebuilt` so downstream repos avoid rebuilds.
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

const REPO = Bun.env.APHRODY_RELEASE_REPO ?? "aphrody-labs/aphrody-kit";
const TAG = Bun.argv[2] ?? Bun.env.APHRODY_RELEASE_TAG ?? "latest";
const OUT_DIR =
  Bun.env.APHRODY_PREBUILT_DIR ??
  resolve(homedir(), ".cache", "aphrody", "prebuilt");
const TOKEN = Bun.env.GITHUB_TOKEN ?? Bun.env.GH_TOKEN;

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

mkdirSync(OUT_DIR, { recursive: true });
const checksumAsset = rel.assets.find((a) => a.name === "SHA256SUMS.txt");
const expectedSums = new Map<string, string>();
if (checksumAsset) {
  const txt = await (
    await fetch(checksumAsset.browser_download_url, { headers })
  ).text();
  for (const line of txt.split("\n")) {
    const m = /^([a-f0-9]{64})\s+\*?(.+)$/.exec(line.trim());
    if (m) expectedSums.set(m[2]!, m[1]!);
  }
}

let downloaded = 0;
for (const asset of rel.assets) {
  if (asset.name === "SHA256SUMS.txt") continue;
  const res = await fetch(asset.browser_download_url, { headers });
  if (!res.ok)
    throw new Error(`Failed to download ${asset.name}: HTTP ${res.status}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  const expected = expectedSums.get(asset.name);
  if (expected) {
    const actual = createHash("sha256").update(buf).digest("hex");
    if (actual !== expected) {
      throw new Error(
        `SHA-256 mismatch for ${asset.name}: expected ${expected}, got ${actual}`,
      );
    }
  }
  writeFileSync(resolve(OUT_DIR, asset.name), buf);
  downloaded++;
}

console.log(
  `Fetched ${downloaded} verified prebuilt artifact(s) from ${REPO}@${rel.tag_name} -> ${OUT_DIR}`,
);
