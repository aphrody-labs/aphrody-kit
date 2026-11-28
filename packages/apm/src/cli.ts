#!/usr/bin/env bun
// `agentkit apm <command>`: the agent package manager. Commands live in src/commands/*, one table per area.
import { run } from "../../core/src/index.ts";
import { exec, out, type Cmd } from "./command.ts";
import { commands as build } from "./commands/build.ts";
import { commands as deps } from "./commands/deps.ts";
import { commands as market } from "./commands/market.ts";
import { commands as settings } from "./commands/settings.ts";

export const VERSION =
  (await Bun.file(new URL("../package.json", import.meta.url)).json())
    .version ?? "0.0.0";

export const APM: Cmd = {
  summary:
    "Agent package manager: install, compile, govern and pack skills, agents, prompts, instructions, hooks and MCP servers declared in apm.yml.",
  sub: Object.fromEntries(
    Object.entries({ ...deps, ...build, ...market, ...settings }).sort(
      ([a], [b]) => a.localeCompare(b),
    ),
  ),
};

export async function main(argv: string[]): Promise<number> {
  if (argv[0] === "--version" || argv[0] === "-V") {
    out(
      `agentkit apm ${VERSION} (bun ${Bun.version}, ${Bun.revision.slice(0, 9)})`,
    );
    return 0;
  }
  return exec("agentkit apm", APM, argv);
}

if (import.meta.main) await run(main);
