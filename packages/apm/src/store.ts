// apm's state: one bun:sqlite database (core `open`) for `config set` values, registered marketplaces, experimental
// flags, lifecycle trust and the HTTP cache; settings layered defaults < `config set` < config.toml [apm] < env.
import type { Database } from "bun:sqlite";
import { join, resolve } from "node:path";
import {
  cacheDir,
  envName,
  file,
  home,
  open,
  stateDir,
} from "../../core/src/index.ts";

const MIGRATIONS = [
  `CREATE TABLE config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE marketplaces (name TEXT PRIMARY KEY, source TEXT NOT NULL, ref TEXT, url TEXT, added_at INTEGER NOT NULL, fetched_at INTEGER, data TEXT);
   CREATE TABLE flags (name TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
   CREATE TABLE trust (project TEXT PRIMARY KEY, hash TEXT NOT NULL, at INTEGER NOT NULL);
   CREATE TABLE http (url TEXT PRIMARY KEY, etag TEXT, body TEXT NOT NULL, at INTEGER NOT NULL);`,
];

const dbs = new Map<string, Database>();
/** The apm database ($AGENTKIT_APM_DB, else <state>/apm.db), opened once per path. */
export function db(): Database {
  const path = Bun.env.AGENTKIT_APM_DB || join(stateDir(), "apm.db");
  let d = dbs.get(path);
  if (!d) dbs.set(path, (d = open(path, { migrations: MIGRATIONS })));
  return d;
}

/** Every settable key, its default and what it does (`config list`, docs). */
export const SETTINGS = {
  target: {
    default: "claude",
    help: "Targets used when apm.yml names none and the project has no signals",
  },
  home: {
    default: "",
    help: "User scope root for -g (apm.yml, apm.lock.yaml, apm_modules); default ~/.apm, APM_HOME",
  },
  "mcp-registry-url": {
    default: "https://registry.modelcontextprotocol.io",
    help: "MCP registry for `mcp search|show|list` and registry MCP dependencies",
  },
  "prefer-ssh": {
    default: "false",
    help: "Clone shorthand dependencies over SSH instead of HTTPS",
  },
  "github-auth-first": {
    default: "true",
    help: "Send a GitHub token on the first clone attempt",
  },
  "temp-dir": {
    default: "",
    help: "Scratch directory for downloads (default: the OS temp dir)",
  },
  "default-registry": {
    default: "",
    help: "Registry name `publish` uses when several are configured",
  },
} as const;
export type SettingKey = keyof typeof SETTINGS;
export const isSetting = (k: string): k is SettingKey =>
  Object.hasOwn(SETTINGS, k);

const LEGACY: Partial<Record<SettingKey, string>> = {
  home: "APM_HOME",
  "mcp-registry-url": "MCP_REGISTRY_URL",
};
const camel = (k: string) =>
  k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** Where a setting's effective value comes from. */
export function setting(key: SettingKey): {
  value: string;
  from: "env" | "config.toml" | "config set" | "default";
} {
  for (const name of [envName("apm", camel(key)), LEGACY[key]])
    if (name && Bun.env[name]?.trim())
      return { value: Bun.env[name]!.trim(), from: "env" };
  const section = (file().apm ?? {}) as Record<string, unknown>;
  for (const k of [key, camel(key), key.replaceAll("-", "_")])
    if (section[k] !== undefined)
      return { value: String(section[k]), from: "config.toml" };
  const row = db()
    .query<{ value: string }, [string]>(
      "SELECT value FROM config WHERE key = ?",
    )
    .get(key);
  if (row) return { value: row.value, from: "config set" };
  return { value: SETTINGS[key].default, from: "default" };
}
export const get = (key: SettingKey) => setting(key).value;
export const bool = (key: SettingKey) =>
  ["1", "true", "yes", "on"].includes(get(key).toLowerCase());

export function set(key: string, value: string) {
  db().run(
    "INSERT INTO config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value],
  );
}
export function unset(key: string): boolean {
  return db().run("DELETE FROM config WHERE key = ?", [key]).changes > 0;
}
/** Raw `config set` rows (registry.<name>.* and other dotted keys included). */
export const stored = () =>
  db()
    .query<{ key: string; value: string }, []>(
      "SELECT key, value FROM config ORDER BY key",
    )
    .all();

/** User scope root (`-g`): apm.yml, apm.lock.yaml and apm_modules live here; deployments go under the home dir. */
export const userRoot = () => resolve(get("home") || join(home(), ".apm"));
/** apm's rebuildable cache: git checkouts and downloads. */
export const cache = () => join(cacheDir(), "apm");

// experimental flags
export const FLAGS = {
  registries: "Registry-sourced dependencies and `publish`",
  "agent-skills":
    "Deploy skills to the cross-client .agents/skills directory too",
  "verbose-version": "Show the agentkit revision in `apm --version`",
} as const;
export type Flag = keyof typeof FLAGS;
export const isFlag = (k: string): k is Flag => Object.hasOwn(FLAGS, k);
export function flag(name: Flag): boolean {
  const env =
    Bun.env[`AGENTKIT_APM_FLAG_${name.toUpperCase().replaceAll("-", "_")}`];
  if (env !== undefined)
    return ["1", "true", "yes", "on"].includes(env.toLowerCase());
  return !!db()
    .query<{ enabled: number }, [string]>(
      "SELECT enabled FROM flags WHERE name = ?",
    )
    .get(name)?.enabled;
}
export function setFlag(name: string, enabled: boolean | undefined) {
  if (enabled === undefined)
    return db().run("DELETE FROM flags WHERE name = ?", [name]).changes > 0;
  db().run(
    "INSERT INTO flags (name, enabled) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET enabled = excluded.enabled",
    [name, enabled ? 1 : 0],
  );
  return true;
}
export const flagRows = () =>
  db()
    .query<{ name: string; enabled: number }, []>(
      "SELECT name, enabled FROM flags",
    )
    .all();
