#!/usr/bin/env bun
/**
 * Sync canonical `@aphrody/bun-types` from live upstream `oven-sh/bun` `packages/bun-types`
 * while preserving Aphrody Labs extensions (`aphrody.d.ts`, `aphrody-runtime.d.ts`,
 * `strict.tsconfig.json`, `package.json`, and runtime-parity tests).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const OUT_DIR = join(ROOT, "packages", "bun-types");
const UPSTREAM_REPO = "oven-sh/bun";
const UPSTREAM_PATH = "packages/bun-types";

const SKIP_FILES = new Set([
  ".eslintignore",
  ".eslintrc.cjs",
  ".gitignore",
  ".prettierignore",
  "package.json",
  "tsconfig.json",
  "README.md",
  "authoring.md",
]);

const SKIP_DIRS = new Set(["scripts", "docs", "node_modules"]);

interface GhContentItem {
  name: string;
  path: string;
  type: "file" | "dir";
  download_url: string | null;
}

const headers: Record<string, string> = {
  "User-Agent": "aphrody-kit-sync-bun-types",
  Accept: "application/vnd.github+json",
};

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return (await res.json()) as T;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return await res.text();
}

const head = await fetchJson<{
  sha: string;
  commit: { committer: { date: string }; message: string };
}>(`https://api.github.com/repos/${UPSTREAM_REPO}/commits/main`);
const sha = head.sha;
console.log(
  `[sync-bun-types] upstream ${UPSTREAM_REPO}@${sha.slice(0, 12)} (${head.commit.committer.date})`,
);

async function syncDir(
  repoRelDir: string,
  localDir: string,
): Promise<string[]> {
  const items = await fetchJson<GhContentItem[]>(
    `https://api.github.com/repos/${UPSTREAM_REPO}/contents/${repoRelDir}?ref=${sha}`,
  );
  mkdirSync(localDir, { recursive: true });
  const synced: string[] = [];

  for (const item of items) {
    if (item.type === "dir") {
      if (SKIP_DIRS.has(item.name)) continue;
      const sub = await syncDir(item.path, join(localDir, item.name));
      synced.push(...sub);
      continue;
    }
    if (SKIP_FILES.has(item.name) || !item.name.endsWith(".d.ts")) continue;
    const rawUrl = `https://raw.githubusercontent.com/${UPSTREAM_REPO}/${sha}/${item.path}`;
    const content = await fetchText(rawUrl);
    const dst = join(localDir, item.name);
    mkdirSync(dirname(dst), { recursive: true });
    writeFileSync(dst, content.replaceAll("\r\n", "\n"));
    synced.push(item.path.slice(UPSTREAM_PATH.length + 1));
  }
  return synced;
}

const files = (await syncDir(UPSTREAM_PATH, OUT_DIR)).sort();

// Patch index.d.ts to include Aphrody shared built-in & live runtime augmentations
const indexPath = join(OUT_DIR, "index.d.ts");
let indexContent = readFileSync(indexPath, "utf8");
for (const ref of [
  '/// <reference path="./aphrody.d.ts" />',
  '/// <reference path="./aphrody-runtime.d.ts" />',
]) {
  if (!indexContent.includes(ref)) {
    indexContent = indexContent.replace(
      '/// <reference path="./bun.ns.d.ts" />',
      `${ref}\n/// <reference path="./bun.ns.d.ts" />`,
    );
  }
}
writeFileSync(indexPath, indexContent);

// Copy canonical aphrody.d.ts from sibling aphrody repo if missing locally
const aphrodyDtsDst = join(OUT_DIR, "aphrody.d.ts");
const aphrodyDtsSrc = resolve(
  ROOT,
  "..",
  "aphrody",
  "packages",
  "bun-types",
  "aphrody.d.ts",
);
if (!existsSync(aphrodyDtsDst) && existsSync(aphrodyDtsSrc)) {
  writeFileSync(
    aphrodyDtsDst,
    readFileSync(aphrodyDtsSrc, "utf8").replaceAll("\r\n", "\n"),
  );
}

writeFileSync(
  join(OUT_DIR, "UPSTREAM.json"),
  `${JSON.stringify(
    {
      repo: UPSTREAM_REPO,
      commit: sha,
      committedAt: head.commit.committer.date,
      bunVersionRuntime: Bun.version,
      bunRevisionRuntime: Bun.revision,
      syncedAt: new Date().toISOString(),
      files,
    },
    null,
    2,
  )}\n`,
);

console.log(
  `[sync-bun-types] synced ${files.length} upstream .d.ts files -> ${OUT_DIR}`,
);
