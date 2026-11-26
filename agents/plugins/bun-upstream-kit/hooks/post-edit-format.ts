#!/usr/bin/env bun
/**
 * Port of oven-sh/bun .claude/hooks/post-edit-format.js to Antigravity CLI (agy) camelCase hook contract.
 * Upstream commit: 6bd9289db8f2dfedb4a83beef6b20676a45ad606
 */
import { existsSync } from "node:fs";
import { extname, join } from "node:path";

interface HookInput {
  cwd?: string;
  toolCall?: {
    name?: string;
    args?: Record<string, unknown>;
  };
}

const PRETTIER_EXTS = new Set([
  ".cjs", ".css", ".html", ".js", ".json", ".jsonc", ".jsx", ".less",
  ".mjs", ".pcss", ".postcss", ".sass", ".scss", ".styl", ".stylus",
  ".toml", ".ts", ".tsx", ".yaml",
]);

const input = (await Bun.stdin.json().catch(() => ({}))) as HookInput;
const toolName = input.toolCall?.name ?? "";
const args = input.toolCall?.args ?? {};
const filePath = typeof args.Path === "string" ? args.Path : "";
const cwd = typeof input.cwd === "string" ? input.cwd : process.cwd();

if ((toolName === "edit_file" || toolName === "write_file") && filePath && PRETTIER_EXTS.has(extname(filePath))) {
  const bin = join(cwd, "node_modules", ".bin", process.platform === "win32" ? "prettier.cmd" : "prettier");
  if (existsSync(bin)) {
    Bun.spawnSync([bin, "--config", ".prettierrc", "--write", filePath], {
      cwd,
      stdout: "ignore",
      stderr: "ignore",
    });
  }
}

console.log("{}");
