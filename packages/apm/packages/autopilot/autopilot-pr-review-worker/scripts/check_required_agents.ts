#!/usr/bin/env bun
// Check that required Copilot agent files exist in a consumer repository: report available and missing required
// agent roles (.github/agents/<slug>.agent.md) as JSON; exit 1 when any is missing.
import { existsSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { parseArgs } from "node:util";

const AGENT_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const USAGE = "usage: check_required_agents.ts [--agents-dir AGENTS_DIR] roles [roles ...]";

export type Readiness = { agents_dir: string; available_roles: string[]; missing_roles: string[]; ready: boolean };

export const invalidRoles = (roles: string[]) => roles.filter((r) => !AGENT_SLUG.test(r));

export function check(agentsDir: string, roles: string[]): Readiness {
  const unique = [...new Set(roles)].sort();
  const available = unique.filter((r) => {
    const f = join(agentsDir, `${r}.agent.md`);
    return existsSync(f) && statSync(f).isFile();
  });
  return {
    agents_dir: agentsDir,
    available_roles: available,
    missing_roles: unique.filter((r) => !available.includes(r)),
    ready: available.length === unique.length,
  };
}

/** Python json.dumps(sort_keys=True) layout for this flat report. */
const pyJson = (r: Readiness) =>
  `{${(Object.keys(r) as (keyof Readiness)[])
    .sort()
    .map(
      (k) =>
        `${JSON.stringify(k)}: ${Array.isArray(r[k]) ? `[${(r[k] as string[]).map((s) => JSON.stringify(s)).join(", ")}]` : JSON.stringify(r[k])}`,
    )
    .join(", ")}}`;

export function main(argv: string[]): number {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { "agents-dir": { type: "string", default: ".github/agents" }, help: { type: "boolean", short: "h" } },
    });
  } catch (e) {
    console.error(`${USAGE}\ncheck_required_agents.ts: error: ${(e as Error).message}`);
    return 2;
  }
  if (parsed.values.help) {
    console.log(`${USAGE}\n\nCheck required .github/agents/<slug>.agent.md files.`);
    return 0;
  }
  const roles = parsed.positionals;
  if (!roles.length) {
    console.error(`${USAGE}\ncheck_required_agents.ts: error: the following arguments are required: roles`);
    return 2;
  }
  const invalid = invalidRoles(roles);
  if (invalid.length) {
    console.error(`${USAGE}\ncheck_required_agents.ts: error: invalid role slug(s): ${invalid.join(", ")}`);
    return 2;
  }
  const dir = normalize(parsed.values["agents-dir"]!).replace(/(.)\/+$/, "$1"); // as Python prints a Path
  const r = check(dir, roles);
  console.log(pyJson(r));
  if (r.missing_roles.length) {
    console.error(`Missing required agent roles in ${dir}: ${r.missing_roles.join(", ")}`);
    return 1;
  }
  return 0;
}

if (import.meta.main) process.exitCode = main(Bun.argv.slice(2));
