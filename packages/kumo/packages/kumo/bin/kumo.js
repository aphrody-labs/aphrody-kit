#!/usr/bin/env bun
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  // In Bun, TypeScript sources execute natively with zero `tsx` spawn overhead.
  const srcCliPath = path.resolve(__dirname, "../src/command-line/cli.ts");
  if (typeof Bun !== "undefined" && existsSync(srcCliPath)) {
    await import(pathToFileURL(srcCliPath).href);
    return;
  }

  const distCliPath = path.resolve(__dirname, "../dist/command-line/cli.js");
  if (existsSync(distCliPath)) {
    await import(pathToFileURL(distCliPath).href);
    return;
  }

  console.error("Kumo CLI entrypoint not found. Run: bun run build:cli");
  process.exit(1);
}

void main();
