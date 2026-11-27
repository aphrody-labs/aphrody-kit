#!/usr/bin/env bun
/**
 * Synchronize `.agents/skills` and `.agents/plugins` git submodules across all
 * sibling Aphrody Labs repositories and refresh the global Antigravity install.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const SKILLS_URL = "https://github.com/aphrody-labs/aphrody-skills.git";
const PLUGINS_URL = "https://github.com/aphrody-labs/aphrody-plugins.git";

function run(cmd: string[], cwd?: string) {
  const proc = Bun.spawnSync(cmd, {
    cwd,
    stdio: ["inherit", "inherit", "inherit"],
  });
  if (proc.exitCode !== 0) {
    throw new Error(`Command failed (${proc.exitCode}): ${cmd.join(" ")}`);
  }
}

const srcRoot = resolve(import.meta.dir, "..", "..");
const repos = ["aphrody-kit", "aphrody", "ay", "gs", "nie", "shenron"];

for (const name of repos) {
  const dir = join(srcRoot, name);
  if (!existsSync(join(dir, ".gitmodules"))) continue;
  console.log(`\n==> Syncing submodules in ${name}`);
  run(["git", "submodule", "sync", "--recursive"], dir);
  run(
    [
      "git",
      "submodule",
      "update",
      "--init",
      "--remote",
      "--depth",
      "1",
      ".agents/skills",
      ".agents/plugins",
    ],
    dir,
  );
}

const geminiConfig = join(homedir(), ".gemini", "config");
const globalSkillsDir = join(geminiConfig, "aphrody-skills");
mkdirSync(geminiConfig, { recursive: true });

if (existsSync(join(globalSkillsDir, ".git"))) {
  console.log("\n==> Updating global ~/.gemini/config/aphrody-skills");
  run([
    "git",
    "-C",
    globalSkillsDir,
    "pull",
    "--ff-only",
    "--depth",
    "1",
    "origin",
    "main",
  ]);
} else {
  console.log("\n==> Cloning global ~/.gemini/config/aphrody-skills");
  run([
    "git",
    "clone",
    "--depth",
    "1",
    "--branch",
    "main",
    SKILLS_URL,
    globalSkillsDir,
  ]);
}

writeFileSync(
  join(geminiConfig, "skills.json"),
  JSON.stringify(
    { entries: [{ path: "~/.gemini/config/aphrody-skills" }] },
    null,
    2,
  ) + "\n",
);

const pluginSrc = join(
  srcRoot,
  "aphrody-kit",
  ".agents",
  "plugins",
  "aphrody-kit",
);
if (existsSync(join(pluginSrc, "plugin.json"))) {
  console.log("\n==> Installing global aphrody-kit plugin");
  run(["agy", "plugin", "validate", pluginSrc, "--strict"]);
  run(["agy", "plugin", "install", pluginSrc]);
} else {
  console.log(`Skipping plugin install; clone ${PLUGINS_URL} first.`);
}
