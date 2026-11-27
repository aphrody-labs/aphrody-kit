#!/usr/bin/env bun
/**
 * Generate static npm-compatible packuments (`dist/r2/npm/@aphrody/*`) and
 * release index (`dist/r2/releases/aphrody-kit/latest.json`) for zero-egress
 * Cloudflare R2 + `aphrody-cdn` Worker distribution (`cdn.aphrody.com` / `releases.aphrody.com`).
 */
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import {
  readRootManifest,
  readWorkspacePackages,
  WORKSPACE_ROOT,
} from "./workspace.ts";

export interface PackumentVersion {
  name: string;
  version: string;
  description?: string;
  license?: string;
  exports?: unknown;
  main?: string;
  types?: string;
  bin?: unknown;
  dependencies?: Record<string, string>;
  dist: {
    tarball: string;
    shasum: string;
    integrity: string;
    fileSize: number;
  };
}

export interface Packument {
  name: string;
  description?: string;
  "dist-tags": { latest: string };
  versions: Record<string, PackumentVersion>;
  time: Record<string, string>;
}

export function buildPackument(
  pkgJson: Record<string, unknown>,
  tarballBytes: Uint8Array,
  tarballUrl: string,
  publishedAtIso: string,
): Packument {
  const name = String(pkgJson.name);
  const version = String(pkgJson.version);
  const shasum = createHash("sha1").update(tarballBytes).digest("hex");
  const integrity = `sha512-${createHash("sha512").update(tarballBytes).digest("base64")}`;

  const versionMeta: PackumentVersion = {
    name,
    version,
    description:
      typeof pkgJson.description === "string" ? pkgJson.description : undefined,
    license: typeof pkgJson.license === "string" ? pkgJson.license : undefined,
    exports: pkgJson.exports,
    main: typeof pkgJson.main === "string" ? pkgJson.main : undefined,
    types: typeof pkgJson.types === "string" ? pkgJson.types : undefined,
    bin: pkgJson.bin,
    dependencies:
      pkgJson.dependencies && typeof pkgJson.dependencies === "object"
        ? (pkgJson.dependencies as Record<string, string>)
        : undefined,
    dist: {
      tarball: tarballUrl,
      shasum,
      integrity,
      fileSize: tarballBytes.byteLength,
    },
  };

  return {
    name,
    description: versionMeta.description,
    "dist-tags": { latest: version },
    versions: { [version]: versionMeta },
    time: {
      created: publishedAtIso,
      modified: publishedAtIso,
      [version]: publishedAtIso,
    },
  };
}

if (import.meta.main) {
  const cdnHost = "cdn.aphrody.com";
  const releasesHost = "releases.aphrody.com";
  const cdnBase = (Bun.env.APHRODY_CDN_ORIGIN ?? `https://${cdnHost}`).replace(
    /\/+$/,
    "",
  );
  const releasesBase = (
    Bun.env.APHRODY_RELEASES_ORIGIN ?? `https://${releasesHost}`
  ).replace(/\/+$/, "");
  const rootManifest = readRootManifest(WORKSPACE_ROOT);
  const version = rootManifest.version;
  const tag = `v${version}`;
  const now = new Date().toISOString();

  const distPackages = resolve(WORKSPACE_ROOT, "dist", "packages");
  const distPrebuilt = resolve(WORKSPACE_ROOT, "dist", "prebuilt");
  const r2NpmRoot = resolve(WORKSPACE_ROOT, "dist", "r2", "dist", "npm");
  const r2RelRoot = resolve(
    WORKSPACE_ROOT,
    "dist",
    "r2",
    "releases",
    "aphrody-kit",
  );
  const r2RelVer = join(r2RelRoot, tag);
  mkdirSync(r2NpmRoot, { recursive: true });
  mkdirSync(r2RelVer, { recursive: true });

  const packagesIndex: Array<{
    name: string;
    version: string;
    tarball: string;
    sha256: string;
  }> = [];

  for (const relPkgDir of readWorkspacePackages(WORKSPACE_ROOT)) {
    const pkgJson = JSON.parse(
      readFileSync(resolve(WORKSPACE_ROOT, relPkgDir, "package.json"), "utf8"),
    ) as Record<string, unknown>;
    const pkgName = String(pkgJson.name);
    const slug = pkgName.replace(/^@/, "").replace("/", "-");
    const tgzName = `${slug}-${version}.tgz`;
    const tgzSrc = join(distPackages, tgzName);
    if (!existsSync(tgzSrc)) {
      throw new Error(
        `Missing packed tarball ${tgzSrc}. Run \`just export-consumers\` first.`,
      );
    }

    const bytes = readFileSync(tgzSrc);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const pkgScopeDir = join(r2NpmRoot, pkgName);
    const pkgTgzDir = join(pkgScopeDir, "-");
    mkdirSync(pkgTgzDir, { recursive: true });
    copyFileSync(tgzSrc, join(pkgTgzDir, tgzName));
    copyFileSync(tgzSrc, join(r2RelVer, tgzName));

    const tarballUrl = `${cdnBase}/npm/${pkgName}/-/${tgzName}`;
    const packument = buildPackument(pkgJson, bytes, tarballUrl, now);
    writeFileSync(
      join(r2NpmRoot, `${pkgName}.json`),
      `${JSON.stringify(packument, null, 2)}\n`,
    );
    writeFileSync(
      join(pkgScopeDir, "index.json"),
      `${JSON.stringify(packument, null, 2)}\n`,
    );

    packagesIndex.push({
      name: pkgName,
      version,
      tarball: `${releasesBase}/aphrody-kit/${tag}/${tgzName}`,
      sha256,
    });
  }

  const prebuiltFiles: string[] = [];
  if (existsSync(distPrebuilt)) {
    for (const f of readdirSync(distPrebuilt).sort()) {
      copyFileSync(join(distPrebuilt, f), join(r2RelVer, f));
      if (f !== "SHA256SUMS.txt") prebuiltFiles.push(f);
    }
  }
  if (existsSync(join(distPackages, "SHA256SUMS.txt"))) {
    copyFileSync(
      join(distPackages, "SHA256SUMS.txt"),
      join(r2RelVer, "PACKAGES.SHA256SUMS.txt"),
    );
  }

  const latestManifest = {
    name: "aphrody-kit",
    version,
    tag,
    publishedAt: now,
    releasesBase: `${releasesBase}/aphrody-kit/${tag}`,
    npmRegistryBase: `${cdnBase}/npm`,
    prebuilt: prebuiltFiles,
    packages: packagesIndex,
  };
  writeFileSync(
    join(r2RelVer, "release.json"),
    `${JSON.stringify(latestManifest, null, 2)}\n`,
  );
  writeFileSync(
    join(r2RelRoot, "latest.json"),
    `${JSON.stringify(latestManifest, null, 2)}\n`,
  );

  console.log(
    `[r2-registry] generated ${packagesIndex.length} npm packuments + ${tag} release bundle -> dist/r2/`,
  );
}
