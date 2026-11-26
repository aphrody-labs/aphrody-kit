#!/usr/bin/env bun
/**
 * Port of oven-sh/bun .claude/hooks/pre-bash-guard.js to Antigravity CLI (agy) camelCase hook contract.
 * Upstream commit: 6bd9289db8f2dfedb4a83beef6b20676a45ad606
 */
import { existsSync } from "node:fs";
import { basename, extname, join } from "node:path";

interface HookInput {
  cwd?: string;
  toolCall?: {
    name?: string;
    args?: Record<string, unknown>;
  };
}

function allow() {
  console.log(JSON.stringify({ decision: "allow" }));
  process.exit(0);
}

function deny(reason: string) {
  console.log(JSON.stringify({ decision: "deny", reason }));
  process.exit(0);
}

const input = (await Bun.stdin.json().catch(() => ({}))) as HookInput;
const toolName = input.toolCall?.name ?? "";
const args = input.toolCall?.args ?? {};
const command = typeof args.CommandLine === "string" ? args.CommandLine : "";
const cwd = typeof input.cwd === "string" ? input.cwd : process.cwd();

if (toolName !== "run_command" || !command.trim()) {
  allow();
}

let useSystemBun = process.env.USE_SYSTEM_BUN;
const rawTokens =
  command.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map((t) => t.replace(/^['"]|['"]$/g, "")) ?? [];
if (rawTokens.length === 0) allow();

let commandStart = 0;
while (
  commandStart < rawTokens.length &&
  /^[A-Za-z_][A-Za-z0-9_]*=/.test(rawTokens[commandStart]) &&
  !rawTokens[commandStart].includes("/") &&
  !rawTokens[commandStart].includes("\\")
) {
  const [k, v = ""] = rawTokens[commandStart].split("=", 2);
  if (k === "USE_SYSTEM_BUN") useSystemBun = v;
  commandStart++;
}
if (commandStart >= rawTokens.length) allow();

const tokens = rawTokens.slice(commandStart);
const argv0 = basename(tokens[0], extname(tokens[0])).toLowerCase();

if (argv0 === "rustfmt") {
  deny("error: Don't run `rustfmt` directly. Run `cargo fmt --all` — it's what CI checks.");
}

if (argv0 === "timeout") {
  const cmdIdx = tokens.slice(1).findIndex((t) => !t.startsWith("-") && !/^\d/.test(t));
  if (cmdIdx !== -1) {
    const actualIdx = cmdIdx + 1;
    const actualCmd = basename(tokens[actualIdx], extname(tokens[actualIdx])).toLowerCase();
    if (actualCmd === "bun" || actualCmd.includes("bun-debug")) {
      const pos = tokens
        .slice(actualIdx + 1)
        .filter((a) => !a.startsWith("-") && a !== "2>&1" && a !== "1>&2");
      if (pos.length === 1 && pos[0] === "bd") {
        deny("error: Run `bun bd` without a timeout.");
      }
    }
  }
}

if (argv0 === "bun" || argv0.includes("bun-debug")) {
  const allArgs = tokens.slice(1);
  const pos = allArgs.filter((a) => !a.startsWith("-"));
  const hasTest = pos.includes("test") || (pos[0] === "bd" && pos[1] === "test");

  if (hasTest) {
    const hasUpdate = allArgs.some((a) => a === "-u" || a === "--update-snapshots");
    const hasFilter = allArgs.some((a) => a === "-t" || a === "--test-name-pattern");
    if (hasUpdate && hasFilter) {
      deny("error: Cannot use -u/--update-snapshots with -t/--test-name-pattern.");
    }
  }

  const isBunCheckout = existsSync(join(cwd, "scripts", "build.ts")) && existsSync(join(cwd, "test"));
  if (useSystemBun !== "1" && isBunCheckout && pos.length >= 1 && pos[0] === "test") {
    deny("error: In Bun development, use `bun bd test <file>` so your native changes are tested. Set USE_SYSTEM_BUN=1 only for release/type checks.");
  }

  if (pos.length >= 2 && pos[0] === "bd" && pos[1] === "test") {
    const normCwd = cwd.replace(/\\/g, "/");
    const isTestFolder = normCwd.endsWith("/test");
    if (isBunCheckout || isTestFolder) {
      const hasTarget = pos
        .slice(2)
        .some((a) => /[/\\]/.test(a) || /\.test\.[jt]sx?$/.test(a));
      if (!hasTarget) {
        deny("error: Bare `bun bd test` runs the entire suite. Pass a specific file or directory path.");
      }
    }
  }
}

allow();
