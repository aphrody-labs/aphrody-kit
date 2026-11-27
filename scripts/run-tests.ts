#!/usr/bin/env bun
/**
 * Unified Bun + AOT test runner driven dynamically from root `package.json`
 * (`workspaces.packages`) plus workspace `scripts/*.test.ts`.
 */
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { discoverTestTargets, WORKSPACE_ROOT } from "./workspace.ts";

const filter = Bun.argv[2];
const targets = discoverTestTargets(WORKSPACE_ROOT).filter(
  (t) => !filter || t.pkg.includes(filter),
);

if (targets.length === 0) {
  console.error(
    `No workspace test targets matched filter: ${filter ?? "<all>"}`,
  );
  process.exit(1);
}

const t0 = performance.now();
for (const target of targets) {
  for (const mode of target.runAot ? ["jit", "aot"] : ["jit"]) {
    const args =
      mode === "aot"
        ? ["bun", "test", "--aot", target.path]
        : ["bun", "test", target.path];
    const start = performance.now();
    const proc = Bun.spawnSync(args, {
      cwd: WORKSPACE_ROOT,
      stdio: ["inherit", "inherit", "inherit"],
    });
    const ms = (performance.now() - start).toFixed(0);
    if (proc.exitCode !== 0) {
      console.error(
        `[test] FAILED ${target.pkg} (${mode}) after ${ms}ms (exit ${proc.exitCode})`,
      );
      process.exit(proc.exitCode ?? 1);
    }
  }
}

const scriptTests = readdirSync(resolve(WORKSPACE_ROOT, "scripts"))
  .filter((f) => f.endsWith(".test.ts"))
  .sort();
if (!filter && scriptTests.length > 0) {
  const proc = Bun.spawnSync(
    ["bun", "test", ...scriptTests.map((f) => `./scripts/${f}`)],
    { cwd: WORKSPACE_ROOT, stdio: ["inherit", "inherit", "inherit"] },
  );
  if (proc.exitCode !== 0) {
    console.error(`[test] FAILED scripts tests (exit ${proc.exitCode})`);
    process.exit(proc.exitCode ?? 1);
  }
}

const totalMs = (performance.now() - t0).toFixed(0);
console.log(
  `[test] passed ${targets.length} workspace packages (JIT + AOT) + ${scriptTests.length} script suites in ${totalMs}ms`,
);
