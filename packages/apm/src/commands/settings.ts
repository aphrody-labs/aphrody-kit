// Settings and machine state: config, auth, cache, experimental, self-update, and the MCP registry (mcp …).
import { $ } from "bun";
import { existsSync, readdirSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  DRY,
  GLOBAL,
  JSON_OPT,
  str,
  table,
  TARGET,
  UsageError,
  VERBOSE,
  YES,
  confirm,
  type Cmd,
  type Ctx,
} from "../command.ts";
import { authHeader, credential, envVars, forget, store } from "../auth.ts";
import { search, show } from "../mcp.ts";
import {
  cache,
  db,
  FLAGS,
  flag,
  flagRows,
  isFlag,
  isSetting,
  set,
  setFlag,
  setting,
  SETTINGS,
  stored,
  unset,
  type SettingKey,
} from "../store.ts";
import { parseTargets } from "../targets.ts";
import { runInstall } from "./deps.ts";

const ROOT = join(import.meta.dir, "..", "..", "..", "..");

// ---- config ----

/** Keys `config set` accepts: the settings, plus `registry.<name>.<field>`. */
const settable = (k: string) =>
  isSetting(k) || /^registry\.[A-Za-z0-9._-]+\.(url|owner|default)$/.test(k);

function configList(c: Ctx) {
  const rows = (Object.keys(SETTINGS) as SettingKey[]).map((k) => {
    const s = setting(k);
    return [k, s.value, s.from];
  });
  const extra = stored().filter(
    (r) => !isSetting(r.key) && !r.key.startsWith("executables."),
  );
  if (c.values.json)
    return c.out(
      JSON.stringify(
        Object.fromEntries([
          ...rows.map(([k, v]) => [k, v]),
          ...extra.map((r) => [r.key, r.value]),
        ]),
        null,
        2,
      ),
    );
  c.out(
    table(
      [
        ...rows.filter(
          (r) => c.values.verbose || r[1] !== "" || r[2] !== "default",
        ),
        ...extra.map((r) => [r.key, r.value, "config set"]),
      ],
      ["KEY", "VALUE", "FROM"],
    ),
  );
}

const config: Cmd = {
  summary:
    "Show or change settings (precedence: AGENTKIT_APM_* env > config.toml [apm] > `config set` > default)",
  default: "list",
  sub: {
    list: {
      summary: "Every setting with its effective value and where it comes from",
      options: { json: JSON_OPT, verbose: VERBOSE },
      run: configList,
    },
    get: {
      summary: "One setting's effective value (all settings without KEY)",
      args: "[KEY]",
      options: { json: JSON_OPT, verbose: VERBOSE },
      run(c) {
        const [k] = c.positionals;
        if (!k) return configList(c);
        if (isSetting(k)) return c.out(setting(k).value);
        const row = stored().find((r) => r.key === k);
        if (!row) throw new Error(`${k}: not set`);
        c.out(row.value);
      },
    },
    set: {
      summary: "Store a setting",
      args: "KEY VALUE",
      run(c) {
        const [k, v] = c.positionals;
        if (!k || v === undefined) throw new UsageError("config set KEY VALUE");
        if (!settable(k))
          throw new UsageError(
            `${k}: unknown key (${Object.keys(SETTINGS).join(", ")}, registry.<name>.url)`,
          );
        if (k === "target") {
          parseTargets(v);
        }
        set(k, v);
        const eff = isSetting(k) ? setting(k) : undefined;
        if (eff && eff.from !== "config set")
          c.err(`note: ${k} is overridden by ${eff.from}`);
      },
    },
    unset: {
      summary: "Remove a stored setting",
      args: "KEY",
      run(c) {
        const [k] = c.positionals;
        if (!k) throw new UsageError("config unset KEY");
        if (!unset(k)) c.err(`${k}: was not set`);
      },
    },
  },
};

// ---- auth ----

async function runAuth(c: Ctx): Promise<number> {
  const host = (c.positionals[0] ?? "github.com").toLowerCase();
  if (c.values.delete) {
    c.out(
      (await forget(host))
        ? `Removed the keychain token for ${host}`
        : `No keychain token for ${host}`,
    );
    return 0;
  }
  const token =
    str(c.values.set) ??
    (c.values["token-stdin"] ? (await Bun.stdin.text()).trim() : undefined);
  if (token) {
    await store(host, token);
    c.out(`Stored a token for ${host} in the keychain (service agentkit-apm)`);
    return 0;
  }
  const cred = await credential(host);
  if (!cred) {
    c.out(
      `No credential for ${host}. Checked: ${envVars(host).join(", ")}, keychain agentkit-apm/${host}${host === "github.com" ? ", gh auth token" : ""}.`,
    );
    c.out(
      `Create a token (GitHub: https://github.com/settings/personal-access-tokens, Contents: read) and run:\n  agentkit apm auth ${host} --token-stdin`,
    );
    return 1;
  }
  if (c.values.export) {
    c.out(`export ${envVars(host)[1] ?? envVars(host)[0]}=${cred.token}`);
    return 0;
  }
  c.out(
    `${host}: token from ${cred.source} (${cred.token.slice(0, 4)}…${cred.token.length} chars)`,
  );
  if (c.values.check) {
    const api =
      host === "github.com"
        ? "https://api.github.com/user"
        : host.includes("gitlab")
          ? `https://${host}/api/v4/user`
          : `https://${host}/api/v3/user`;
    const r = await fetch(api, {
      headers: { ...authHeader(host, cred), accept: "application/json" },
    }).catch((e: Error) => ({ ok: false, status: e.message }) as const);
    if (!r.ok) {
      c.out(`check: ${api} → ${r.status}`);
      return 1;
    }
    const who = (await (r as Response).json()) as {
      login?: string;
      username?: string;
    };
    c.out(`check: authenticated as ${who.login ?? who.username ?? "?"}`);
  }
  return 0;
}

// ---- cache ----

type Entry = { path: string; bytes: number; atime: number };
function walkSize(dir: string): number {
  let n = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    n += e.isDirectory() ? walkSize(p) : e.isFile() ? statSync(p).size : 0;
  }
  return n;
}
/** Cached checkouts: <cache>/git/<host>/<repo…>/<sha>. */
function checkouts(): Entry[] {
  const out: Entry[] = [];
  const walk = (d: string) => {
    if (!existsSync(d)) return;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const p = join(d, e.name);
      if (/^[0-9a-f]{40}$/.test(e.name))
        out.push({ path: p, bytes: walkSize(p), atime: statSync(p).atimeMs });
      else if (!e.name.startsWith(".tmp-")) walk(p);
    }
  };
  walk(join(cache(), "git"));
  return out;
}
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;

const cacheCmd: Cmd = {
  summary: "Git checkout and HTTP caches",
  default: "info",
  sub: {
    info: {
      summary: "Cache root, entry counts and size",
      options: { json: JSON_OPT },
      run(c) {
        const co = checkouts();
        const repos = new Set(co.map((e) => join(e.path, "..")));
        const http = db()
          .query<{ n: number }, []>("SELECT count(*) AS n FROM http")
          .get()!.n;
        const info = {
          root: cache(),
          repositories: repos.size,
          checkouts: co.length,
          http,
          bytes: co.reduce((a, e) => a + e.bytes, 0),
        };
        if (c.values.json) return c.out(JSON.stringify(info, null, 2));
        c.out(
          table([
            ["root", info.root],
            ["repositories", String(info.repositories)],
            ["checkouts", String(info.checkouts)],
            ["http entries", String(info.http)],
            ["size", mb(info.bytes)],
          ]),
        );
      },
    },
    clean: {
      summary: "Remove every cached checkout and HTTP entry",
      options: {
        yes: YES,
        force: { type: "boolean", short: "f", help: "Same as --yes" },
      },
      async run(c) {
        if (
          !c.values.yes &&
          !c.values.force &&
          process.stdin.isTTY &&
          !confirm(`Delete ${cache()}?`)
        )
          return 1;
        await rm(join(cache(), "git"), { recursive: true, force: true });
        db().run("DELETE FROM http");
        c.out(`Cleaned ${cache()}`);
      },
    },
    prune: {
      summary: "Remove checkouts not used within --days (default 30)",
      options: {
        days: { type: "string", arg: "N", help: "Age in days (0 = all)" },
        "dry-run": DRY,
      },
      async run(c) {
        const days = Number(str(c.values.days) ?? 30);
        if (!Number.isFinite(days) || days < 0)
          throw new UsageError("--days takes a non-negative number");
        const cutoff = Date.now() - days * 86_400_000;
        let freed = 0;
        let n = 0;
        for (const e of checkouts())
          if (days === 0 || e.atime < cutoff) {
            n++;
            freed += e.bytes;
            if (!c.values["dry-run"])
              await rm(e.path, { recursive: true, force: true });
          }
        c.out(
          `${c.values["dry-run"] ? "Would remove" : "Removed"} ${n} checkout(s), ${mb(freed)}`,
        );
      },
    },
  },
};

// ---- experimental ----

const experimental: Cmd = {
  summary: "Opt-in experimental features",
  default: "list",
  sub: {
    list: {
      summary: "Every flag and whether it is on",
      options: {
        enabled: { type: "boolean", help: "Only enabled flags" },
        disabled: { type: "boolean", help: "Only disabled flags" },
        json: JSON_OPT,
        verbose: VERBOSE,
      },
      run(c) {
        const rows = (Object.keys(FLAGS) as (keyof typeof FLAGS)[])
          .map((f) => ({ name: f, enabled: flag(f), description: FLAGS[f] }))
          .filter(
            (r) =>
              (!c.values.enabled || r.enabled) &&
              (!c.values.disabled || !r.enabled),
          );
        if (c.values.json) return c.out(JSON.stringify(rows, null, 2));
        c.out(
          table(
            rows.map((r) => [r.name, r.enabled ? "on" : "off", r.description]),
            ["FLAG", "", "DESCRIPTION"],
          ),
        );
        const unknown = flagRows().filter((r) => !isFlag(r.name));
        if (unknown.length && c.values.verbose)
          c.err(
            `stale overrides: ${unknown.map((r) => r.name).join(", ")} (experimental reset)`,
          );
      },
    },
    enable: {
      summary: "Turn a flag on",
      args: "NAME",
      options: { verbose: VERBOSE },
      run: (c) => toggle(c, true),
    },
    disable: {
      summary: "Turn a flag off",
      args: "NAME",
      options: { verbose: VERBOSE },
      run: (c) => toggle(c, false),
    },
    reset: {
      summary:
        "Reset one flag, or all (malformed overrides included), to the default",
      args: "[NAME]",
      options: { yes: YES, verbose: VERBOSE },
      run(c) {
        const [name] = c.positionals;
        if (name) return void setFlag(name, undefined);
        if (
          !c.values.yes &&
          process.stdin.isTTY &&
          !confirm("Reset every experimental flag?")
        )
          return 1;
        for (const r of flagRows()) setFlag(r.name, undefined);
      },
    },
  },
};
function toggle(c: Ctx, on: boolean) {
  const [name] = c.positionals;
  if (!name) throw new UsageError("name a flag");
  if (!isFlag(name))
    throw new UsageError(
      `${name}: unknown flag (${Object.keys(FLAGS).join(", ")})`,
    );
  setFlag(name, on);
  c.out(`${name}: ${on ? "on" : "off"}`);
}

// ---- self-update ----

async function runSelfUpdate(c: Ctx): Promise<number> {
  if (!existsSync(join(ROOT, ".git"))) {
    c.out(
      `agentkit apm runs from ${ROOT}; update that install with its own package manager`,
    );
    return 1;
  }
  const git = (args: string[]) => $`git -C ${ROOT} ${args}`.quiet().nothrow();
  await git(["fetch", "-q"]);
  const behind = (await git(["rev-list", "--count", "HEAD..@{u}"])).stdout
    .toString()
    .trim();
  const head = (await git(["rev-parse", "--short", "HEAD"])).stdout
    .toString()
    .trim();
  if (!behind || behind === "0") {
    c.out(`agentkit ${head} is up to date`);
    return 0;
  }
  c.out(`agentkit ${head} is ${behind} commit(s) behind its upstream`);
  if (c.values.check) return 0;
  const pull = await git(["pull", "--ff-only", "-q"]);
  if (pull.exitCode) {
    c.err(pull.stderr.toString().trim());
    return 1;
  }
  const inst = await $`bun install`.cwd(ROOT).quiet().nothrow();
  c.out(
    inst.exitCode
      ? `pulled; bun install failed: ${inst.stderr.toString().trim()}`
      : `updated to ${(await git(["rev-parse", "--short", "HEAD"])).stdout.toString().trim()}`,
  );
  return inst.exitCode ? 1 : 0;
}

// ---- mcp ----

const mcp: Cmd = {
  summary: "MCP servers: add one to apm.yml, or browse the MCP registry",
  sub: {
    install: {
      summary: "Add an MCP server and install it (same as install --mcp NAME)",
      args: "NAME [-- COMMAND...]",
      options: {
        global: GLOBAL,
        target: TARGET,
        transport: {
          type: "string",
          arg: "T",
          help: "stdio, sse, http, streamable-http",
        },
        url: { type: "string", help: "Remote server URL" },
        env: {
          type: "string",
          multiple: true,
          arg: "K=V",
          help: "Environment variable",
        },
        header: {
          type: "string",
          multiple: true,
          arg: "K=V",
          help: "HTTP header",
        },
        "mcp-version": {
          type: "string",
          arg: "V",
          help: "Registry server version",
        },
        dev: { type: "boolean", short: "D", help: "Add to devDependencies" },
        force: {
          type: "boolean",
          short: "f",
          help: "Overwrite an MCP entry apm did not write",
        },
        "dry-run": DRY,
        verbose: VERBOSE,
      },
      run(c) {
        const [name] = c.positionals;
        if (!name) throw new UsageError("name the server");
        return runInstall({
          ...c,
          positionals: [],
          values: { ...c.values, mcp: name, only: "mcp" },
        });
      },
    },
    list: {
      summary: "Servers in the MCP registry (not the project's)",
      options: {
        limit: { type: "string", arg: "N", help: "How many (default 20)" },
        verbose: VERBOSE,
        json: JSON_OPT,
      },
      async run(c) {
        const r = await search("", Number(str(c.values.limit) ?? 20));
        if (c.values.json) return c.out(JSON.stringify(r, null, 2));
        c.out(
          table(
            r.map((s) => [
              s.name,
              s.version ?? "",
              c.values.verbose
                ? (s.description ?? "")
                : (s.description ?? "").slice(0, 70),
            ]),
            ["NAME", "VERSION", "DESCRIPTION"],
          ),
        );
      },
    },
    search: {
      summary: "Search the MCP registry",
      args: "QUERY",
      options: {
        limit: { type: "string", arg: "N", help: "How many (default 20)" },
        json: JSON_OPT,
      },
      async run(c) {
        const q = c.positionals.join(" ");
        if (!q) throw new UsageError("give a query");
        const r = await search(q, Number(str(c.values.limit) ?? 20));
        if (c.values.json) return c.out(JSON.stringify(r, null, 2));
        c.out(
          r.length
            ? table(
                r.map((s) => [
                  s.name,
                  s.version ?? "",
                  (s.description ?? "").slice(0, 70),
                ]),
                ["NAME", "VERSION", "DESCRIPTION"],
              )
            : `No servers match ${q}`,
        );
      },
    },
    show: {
      summary: "A registry server's details: packages, remotes, environment",
      args: "SERVER",
      options: {
        version: { type: "string", help: "Version (default latest)" },
        json: JSON_OPT,
      },
      async run(c) {
        const [name] = c.positionals;
        if (!name) throw new UsageError("name the server");
        const s = await show(name, str(c.values.version));
        if (c.values.json) return c.out(JSON.stringify(s, null, 2));
        c.out(`${s.name} ${s.version ?? ""}\n${s.description ?? ""}`);
        for (const p of s.packages ?? [])
          c.out(
            `  package ${p.registryType ?? p.registry_name} ${p.identifier ?? p.name}@${p.version ?? "latest"} (${p.transport?.type ?? "stdio"})${p.environmentVariables?.length ? ` env: ${p.environmentVariables.map((e) => e.name).join(", ")}` : ""}`,
          );
        for (const r of s.remotes ?? [])
          c.out(`  remote ${r.type ?? r.transport_type} ${r.url}`);
      },
    },
  },
};

export const commands: Record<string, Cmd> = {
  config,
  auth: {
    summary:
      "Show the credential apm uses for a git host, store one in the OS keychain, or check it",
    args: "[HOST]",
    options: {
      set: {
        type: "string",
        arg: "TOKEN",
        help: "Store TOKEN in the keychain (prefer --token-stdin)",
      },
      "token-stdin": {
        type: "boolean",
        help: "Read the token to store from stdin",
      },
      delete: { type: "boolean", help: "Remove the keychain token" },
      check: {
        type: "boolean",
        help: "Validate the credential against the host's API",
      },
      export: {
        type: "boolean",
        help: "Print an export line for the current shell",
      },
    },
    run: runAuth,
  },
  cache: cacheCmd,
  experimental,
  "self-update": {
    summary:
      "Update agentkit (git pull --ff-only + bun install in its checkout)",
    options: { check: { type: "boolean", help: "Only report" } },
    run: runSelfUpdate,
  },
  mcp,
};
