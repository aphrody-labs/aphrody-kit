/**
 * Single Source of Truth (SSOT) helpers for reading the `aphrody-kit` workspace
 * layout directly from root `package.json`.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface RootManifest {
  name: string;
  version: string;
  workspaces: {
    packages: string[];
    catalog?: Record<string, string>;
  };
}

export const WORKSPACE_ROOT = resolve(import.meta.dir, "..");

export function readRootManifest(root = WORKSPACE_ROOT): RootManifest {
  return JSON.parse(
    readFileSync(resolve(root, "package.json"), "utf8"),
  ) as RootManifest;
}

export function readWorkspacePackages(root = WORKSPACE_ROOT): string[] {
  return [...readRootManifest(root).workspaces.packages];
}

export function discoverTestTargets(root = WORKSPACE_ROOT): Array<{
  pkg: string;
  path: string;
  runAot: boolean;
}> {
  const targets: Array<{ pkg: string; path: string; runAot: boolean }> = [];
  for (const pkg of readWorkspacePackages(root)) {
    // packages/ffi exercises native dynamic loading via native.test.ts only (non-AOT).
    if (pkg === "packages/ffi") {
      targets.push({
        pkg,
        path: "./packages/ffi/test/native.test.ts",
        runAot: false,
      });
      continue;
    }
    const testDir = resolve(root, pkg, "test");
    if (existsSync(testDir)) {
      targets.push({ pkg, path: `./${pkg}/test`, runAot: true });
    }
  }
  return targets;
}
