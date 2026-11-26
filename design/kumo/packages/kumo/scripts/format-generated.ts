import { dirname } from "node:path";
import { mkdirSync } from "node:fs";

/**
 * Pure-Bun file writer for generated Kumo theme, primitive, and registry files.
 * Replaces `vite-plus/fmt` so codegen runs with zero external formatter dependencies.
 */
export async function writeFormattedFile(filePath: string, content: string): Promise<void> {
  mkdirSync(dirname(filePath), { recursive: true });
  await Bun.write(filePath, content);
}
