// Hooks: a package's hook files (.apm/hooks/*.json, hooks/hooks.json in Claude plugin form) merged into Claude Code's
// settings.json `hooks`. ${CLAUDE_PLUGIN_ROOT} points at the installed package. The groups apm added are recorded in
// the lock, so a reinstall or uninstall removes exactly those.
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Primitive } from "./primitives.ts";

export type HookGroups = Record<string, unknown[]>;

/** The event → groups table of one hook file (`{hooks: {...}}` or the table itself; `version` keys ignored). */
export async function readHooks(
  p: Primitive,
  pluginRoot: string,
): Promise<HookGroups> {
  const raw = (await Bun.file(p.path).text()).replaceAll(
    "${CLAUDE_PLUGIN_ROOT}",
    pluginRoot,
  );
  const j = Bun.JSONC.parse(raw) as Record<string, unknown>;
  const table = (
    j && typeof j === "object" && "hooks" in j ? j.hooks : j
  ) as Record<string, unknown>;
  const out: HookGroups = {};
  for (const [event, groups] of Object.entries(table ?? {}))
    if (Array.isArray(groups)) out[event] = groups;
  return out;
}

export const settingsFile = (root: string) =>
  join(root, ".claude/settings.json");

/** Replace the groups apm added before (`previous`) with `next` in settings.json. */
export async function applyHooks(
  root: string,
  previous: HookGroups[],
  next: HookGroups[],
  dryRun = false,
): Promise<boolean> {
  const file = settingsFile(root);
  if (!existsSync(file) && !next.some((g) => Object.keys(g).length))
    return false;
  const doc = existsSync(file)
    ? ((Bun.JSONC.parse(await Bun.file(file).text()) ?? {}) as Record<
        string,
        any
      >)
    : {};
  const hooks: HookGroups = (doc.hooks ??= {});
  for (const prev of previous)
    for (const [event, groups] of Object.entries(prev))
      hooks[event] = (hooks[event] ?? []).filter(
        (g) => !groups.some((x) => Bun.deepEquals(x, g)),
      );
  for (const n of next)
    for (const [event, groups] of Object.entries(n))
      hooks[event] = [...(hooks[event] ?? []), ...groups];
  for (const e of Object.keys(hooks)) if (!hooks[e]!.length) delete hooks[e];
  if (!Object.keys(hooks).length) delete doc.hooks;
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  if (existsSync(file) && (await Bun.file(file).text()) === text) return false;
  if (!dryRun) {
    await mkdir(dirname(file), { recursive: true });
    await Bun.write(file, text);
  }
  return true;
}
