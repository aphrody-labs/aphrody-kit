import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Resolve a file relative to the `@cloudflare/kumo` package root,
 * whether executing directly from TypeScript source (`src/command-line/...`)
 * or from bundled output (`dist/command-line/...`).
 */
export function resolveKumoPackageFile(importMetaUrl: string, ...segments: string[]): string {
  let current = dirname(fileURLToPath(importMetaUrl));
  for (let depth = 0; depth < 6; depth++) {
    const candidate = join(current, ...segments);
    if (existsSync(candidate)) {
      return candidate;
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return join(dirname(fileURLToPath(importMetaUrl)), "..", "..", ...segments);
}
