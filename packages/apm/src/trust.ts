// Executable trust: a dependency's hooks and self-defined MCP servers deploy only once approved. Layers, deny wins:
// org policy (`executables` in apm-policy.yml), the project's apm.yml `executables: {allow, deny}`, the user's
// `config set executables.allow|deny` (JSON lists). Patterns are package keys or globs (`acme/*`).
import { Glob } from "bun";
import type { Manifest } from "./manifest.ts";
import { db } from "./store.ts";

export type Decision = {
  allowed: boolean;
  layer: "policy" | "project" | "user" | "default";
  pattern?: string;
  shadowed: string[];
};

const matches = (patterns: string[] | undefined, key: string, name?: string) =>
  (patterns ?? []).find(
    (p) =>
      p === key ||
      p === name ||
      (/[*?[]/.test(p) &&
        (new Glob(p).match(key) || (!!name && new Glob(p).match(name)))),
  );

export function userList(kind: "allow" | "deny"): string[] {
  const row = db()
    .query<{ value: string }, [string]>(
      "SELECT value FROM config WHERE key = ?",
    )
    .get(`executables.${kind}`);
  if (!row) return [];
  try {
    const v = JSON.parse(row.value);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}
export function setUserList(kind: "allow" | "deny", list: string[]) {
  db().run(
    "INSERT INTO config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [`executables.${kind}`, JSON.stringify([...new Set(list)].sort())],
  );
}

export type PolicyExecutables =
  { allow?: string[]; deny?: string[]; recommend?: string[] } | undefined;

/** `o.user: false` leaves the personal layer out (audit judges what the repository approves, not one machine). */
export function decide(
  key: string,
  name: string | undefined,
  m: Manifest | undefined,
  policy?: PolicyExecutables & { deny_all?: boolean },
  o: { user?: boolean } = {},
): Decision {
  if (policy?.deny_all)
    return {
      allowed: false,
      layer: "policy",
      pattern: "deny_all",
      shadowed: [],
    };
  const layers: [
    Decision["layer"],
    { allow?: string[]; deny?: string[] } | undefined,
  ][] = [
    ["policy", policy],
    ["project", m?.executables],
  ];
  if (o.user !== false)
    layers.push(["user", { allow: userList("allow"), deny: userList("deny") }]);
  const shadowed: string[] = [];
  // deny anywhere wins
  for (const [layer, l] of layers) {
    const p = matches(l?.deny, key, name);
    if (p)
      return {
        allowed: false,
        layer,
        pattern: p,
        shadowed: layers
          .filter(([n, x]) => n !== layer && matches(x?.allow, key, name))
          .map(([n]) => n),
      };
  }
  let hit: Decision | undefined;
  for (const [layer, l] of layers) {
    const p =
      matches(l?.allow, key, name) ??
      (layer === "policy" ? matches(policy?.recommend, key, name) : undefined);
    if (!p) continue;
    if (hit) shadowed.push(layer);
    else hit = { allowed: true, layer, pattern: p, shadowed };
  }
  return hit ?? { allowed: false, layer: "default", shadowed };
}
