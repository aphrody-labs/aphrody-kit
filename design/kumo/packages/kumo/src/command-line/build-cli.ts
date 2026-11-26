#!/usr/bin/env bun
/**
 * Pure-Bun build script for the Kumo CLI (`Bun.build` + `Bun.write`).
 * Replaces `esbuild` with a single native Bun bundler invocation.
 */

import { chmodSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const packageRoot = join(__dirname, "../..");
const srcCliRoot = join(packageRoot, "src", "command-line");
const distCliDir = join(packageRoot, "dist", "command-line");

mkdirSync(join(distCliDir, "commands"), { recursive: true });
mkdirSync(join(distCliDir, "utils"), { recursive: true });

const entrypoints = [
  join(srcCliRoot, "cli.ts"),
  join(srcCliRoot, "commands", "ls.ts"),
  join(srcCliRoot, "commands", "doc.ts"),
  join(srcCliRoot, "commands", "init.ts"),
  join(srcCliRoot, "commands", "blocks.ts"),
  join(srcCliRoot, "commands", "add.ts"),
  join(srcCliRoot, "commands", "ai.ts"),
];

const startedAt = performance.now();
const result = await Bun.build({
  entrypoints,
  root: srcCliRoot,
  outdir: distCliDir,
  format: "esm",
  target: "bun",
  packages: "external",
  splitting: false,
});

if (!result.success) {
  for (const log of result.logs) {
    console.error(log);
  }
  process.exit(1);
}

for (const output of result.outputs) {
  const text = await Bun.file(output.path).text();
  if (!text.startsWith("#!/usr/bin/env bun")) {
    const cleaned = text.replace(/^#!\/usr\/bin\/env node\r?\n/, "");
    await Bun.write(output.path, `#!/usr/bin/env bun\n${cleaned}`);
  }
}

const mainCliPath = join(distCliDir, "cli.js");
try {
  chmodSync(mainCliPath, 0o755);
} catch {
  // chmod is a no-op on Windows.
}

const elapsedMs = (performance.now() - startedAt).toFixed(1);
console.log(`Built ${result.outputs.length} Kumo CLI modules with Bun.build in ${elapsedMs}ms`);
