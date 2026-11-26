#!/usr/bin/env bun
/**
 * Pure-Bun build script for Kumo styles & CLI blocks.
 * Uses `Bun.file`, `Bun.write`, `Bun.Glob`, and `Bun.spawnSync` (zero `execSync`/`npx`).
 */

import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const srcDir = join(__dirname, "../src/styles");
const distDir = join(__dirname, "../dist/styles");
const blocksSrcDir = join(__dirname, "../src/blocks");
// Keep block .tsx sources outside dist/src/blocks so TypeScript declaration trees stay clean.
const blocksDistDir = join(__dirname, "../dist/blocks-source");

mkdirSync(distDir, { recursive: true });

const cssFiles = [
  "kumo.css",
  "kumo-binding.css",
  "theme-kumo.css",
  "theme-fedramp.css",
] as const;

await Promise.all(
  cssFiles.map(async (file) => {
    const srcPath = join(srcDir, file);
    const distPath = join(distDir, file);
    const srcFile = Bun.file(srcPath);
    if (await srcFile.exists()) {
      await Bun.write(distPath, srcFile);
      console.log(`✓ Copied ${file} to dist/styles/`);
    } else {
      console.warn(`⚠ Warning: ${file} not found in src/styles/`);
    }
  }),
);

// Compile standalone CSS via Bun when @tailwindcss/cli is available.
const standaloneInput = join(srcDir, "kumo-standalone.css");
const standaloneOutput = join(distDir, "kumo-standalone.css");
if (existsSync(standaloneInput) && !Bun.argv.includes("--skip-standalone")) {
  console.log("Compiling standalone CSS via Bun...");
  const result = Bun.spawnSync(
    ["bunx", "@tailwindcss/cli", "-i", standaloneInput, "-o", standaloneOutput, "--minify"],
    { stdout: "inherit", stderr: "inherit" },
  );
  if (result.exitCode !== 0) {
    console.error("Failed to compile kumo-standalone.css");
    process.exit(result.exitCode || 1);
  }
  console.log("✓ Compiled kumo-standalone.css");
}

// Copy block .tsx source files for `kumo add` using native `Bun.Glob`.
if (existsSync(blocksSrcDir)) {
  const tsxGlob = new Bun.Glob("*/*.tsx");
  const copyJobs: Promise<number>[] = [];
  for (const rel of tsxGlob.scanSync({ cwd: blocksSrcDir, onlyFiles: true })) {
    const srcFile = join(blocksSrcDir, rel);
    const destFile = join(blocksDistDir, rel);
    mkdirSync(dirname(destFile), { recursive: true });
    copyJobs.push(Bun.write(destFile, Bun.file(srcFile)));
  }
  await Promise.all(copyJobs);
  console.log(`✓ Copied ${copyJobs.length} block source files to dist/blocks-source/`);
}
