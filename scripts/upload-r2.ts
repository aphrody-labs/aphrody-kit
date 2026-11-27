#!/usr/bin/env bun
/**
 * Upload `dist/r2/releases` and `dist/r2/dist` to Cloudflare R2 buckets
 * (`aphrody-releases` and `aphrody-dist`) using the Cloudflare R2 REST API
 * (`CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN`, zero external dependencies).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { WORKSPACE_ROOT } from "./workspace.ts";

const MIME: Record<string, string> = {
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".h": "text/plain; charset=utf-8",
  ".tgz": "application/gzip",
  ".wasm": "application/wasm",
  ".so": "application/octet-stream",
  ".a": "application/octet-stream",
};

function walkFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out.sort();
}

function getArg(flag: string, fallback: string): string {
  const idx = Bun.argv.indexOf(flag);
  return idx >= 0 && Bun.argv[idx + 1] ? Bun.argv[idx + 1]! : fallback;
}

const accountId = Bun.env.CLOUDFLARE_ACCOUNT_ID;
const apiToken = Bun.env.CLOUDFLARE_API_TOKEN;
if (!accountId || !apiToken) {
  console.error(
    "Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN in environment.",
  );
  process.exit(1);
}

const releasesBucket = getArg("--releases-bucket", "aphrody-releases");
const distBucket = getArg("--dist-bucket", "aphrody-dist");
const includeStaticLib = Bun.argv.includes("--include-static-lib");

async function putObject(
  bucket: string,
  key: string,
  filePath: string,
): Promise<void> {
  const body = readFileSync(filePath);
  const contentType =
    MIME[extname(filePath).toLowerCase()] ?? "application/octet-stream";
  const encodedKey = key
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/${bucket}/objects/${encodedKey}`;
  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${apiToken}`,
      "Content-Type": contentType,
    },
    body,
  });
  if (!res.ok) {
    const msg = await res.text();
    throw new Error(
      `R2 PUT failed (${res.status}) for ${bucket}/${key}: ${msg.slice(0, 300)}`,
    );
  }
}

const r2ReleasesDir = resolve(WORKSPACE_ROOT, "dist", "r2", "releases");
const r2DistDir = resolve(WORKSPACE_ROOT, "dist", "r2", "dist");

let uploaded = 0;
for (const file of walkFiles(r2ReleasesDir)) {
  if (!includeStaticLib && file.endsWith(".a")) continue;
  const key = relative(r2ReleasesDir, file).replaceAll("\\", "/");
  await putObject(releasesBucket, key, file);
  uploaded++;
}
for (const file of walkFiles(r2DistDir)) {
  const key = relative(r2DistDir, file).replaceAll("\\", "/");
  await putObject(distBucket, key, file);
  uploaded++;
}

console.log(
  `[upload-r2] uploaded ${uploaded} objects to R2 buckets (${releasesBucket}, ${distBucket})`,
);
