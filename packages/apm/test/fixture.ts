// Test fixtures: an isolated state/cache/home per test file, git repositories built from file maps, and the CLI run
// as a subprocess against them.
import { $ } from "bun";
import { mkdtempSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const CLI = join(import.meta.dir, "../src/cli.ts");

/** A fresh temp tree; points apm's state, cache, config and home at it (call before using the store). */
export function sandbox(): string {
  const t = mkdtempSync(join(tmpdir(), "apm-test-"));
  Object.assign(process.env, {
    XDG_STATE_HOME: join(t, "state"),
    XDG_CACHE_HOME: join(t, "cache"),
    XDG_CONFIG_HOME: join(t, "config"),
    AGENTKIT_APM_DB: join(t, "state/apm.db"),
    AGENTKIT_APM_HOME: join(t, "apm-home"),
    AGENTKIT_APM_NO_POLICY: "1",
    AGENTKIT_LOG_LEVEL: "silent",
    HOME: join(t, "home"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@t",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@t",
  });
  return t;
}

export async function write(root: string, files: Record<string, string>) {
  for (const [rel, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, rel)), { recursive: true });
    await Bun.write(join(root, rel), text);
  }
}

/** A git repository at `dir` holding `files`, committed (and tagged when `tag`). Returns its file:// URL. */
export async function repo(
  dir: string,
  files: Record<string, string>,
  tag?: string,
): Promise<string> {
  await write(dir, files);
  await $`git init -q -b main && git add -A && git commit -qm init`
    .cwd(dir)
    .quiet();
  if (tag) await $`git tag ${tag}`.cwd(dir).quiet();
  return `file://${dir}`;
}

export async function commit(
  dir: string,
  files: Record<string, string>,
  tag?: string,
) {
  await write(dir, files);
  await $`git add -A && git commit -qm change`.cwd(dir).quiet();
  if (tag) await $`git tag ${tag}`.cwd(dir).quiet();
}

/** Run `agentkit apm …` in `cwd`; stdout, stderr and the exit code. */
export async function apm(cwd: string, ...args: string[]) {
  const p = Bun.spawn([process.execPath, CLI, ...args], {
    cwd,
    env: process.env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { stdout, stderr, code };
}

export const skill = (name: string, body = "Body.") =>
  `---\nname: ${name}\ndescription: ${name} skill\n---\n${body}\n`;
