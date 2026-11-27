// Lifecycle scripts: commands or HTTPS POSTs that fire on install/update/uninstall/compile events. Three additive
// sources: policy drop-ins (/etc/apm/policy.d/*.json, `{version: 1, scripts: {event: [...]}}`), the user manifest
// ($APM_HOME/apm.yml `lifecycle:`) and the project apm.yml `lifecycle:`. Project scripts run only while the block is
// trusted at its current contents (sha256 in the store's trust table). Failures never abort the operation; output goes
// to $APM_HOME/logs/scripts.log. AGENTKIT_APM_NO_SCRIPTS=1 (or APM_NO_SCRIPTS=1) disables every script.
import { Glob } from "bun";
import { existsSync } from "node:fs";
import { appendFile, mkdir } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { readManifest } from "./manifest.ts";
import { db, userRoot } from "./store.ts";

export const EVENTS = [
  "pre-install",
  "post-install",
  "pre-update",
  "post-update",
  "pre-uninstall",
  "post-uninstall",
  "pre-compile",
  "post-compile",
] as const;
export type Event = (typeof EVENTS)[number];
export const isEvent = (s: string): s is Event =>
  (EVENTS as readonly string[]).includes(s);

export type Source = "policy" | "user" | "project";
export type Script = {
  event: string;
  type: "command" | "http";
  command?: string;
  url?: string;
  headers?: Record<string, string>;
  /** seconds (command 30, http 10) */
  timeout: number;
  cwd?: string;
  env?: Record<string, string>;
  description?: string;
  source: Source;
  file: string;
};

export const STARTER = {
  "post-install": [
    {
      type: "command",
      description: "Example: set up local build deps",
      command: "echo 'apm lifecycle: edit this entry'",
      timeoutSec: 30,
    },
  ],
};

export const policyDir = () =>
  Bun.env.AGENTKIT_APM_POLICY_DIR ??
  (process.platform === "win32"
    ? join(Bun.env.ProgramData ?? "C:\\ProgramData", "APM", "policy.d")
    : "/etc/apm/policy.d");

/** Entries of one event: a string, a mapping, or a list of either. Problems go to `problems`. */
function entries(
  event: string,
  raw: unknown,
  source: Source,
  file: string,
  problems: string[],
): Script[] {
  const out: Script[] = [];
  [raw].flat().forEach((e, i) => {
    const where = `${file}: ${event}[${i}]`;
    if (typeof e === "string")
      return out.push({
        event,
        type: "command",
        command: e,
        timeout: 30,
        source,
        file,
      });
    if (!e || typeof e !== "object")
      return problems.push(`${where}: expected a command string or a mapping`);
    const o = e as Record<string, unknown>;
    const type = (o.type ?? (o.url ? "http" : "command")) as string;
    if (type !== "command" && type !== "http")
      return problems.push(`${where}: unknown type ${type}`);
    const command = (
      process.platform === "win32"
        ? (o.command ?? o.run ?? o.bash)
        : (o.bash ?? o.run ?? o.command)
    ) as string | undefined;
    if (type === "command" && !command)
      return problems.push(`${where}: command needs command (or bash/run)`);
    if (type === "http") {
      if (!o.url) return problems.push(`${where}: http needs url`);
      if (!String(o.url).startsWith("https://"))
        return problems.push(`${where}: url must be https (${o.url})`);
    }
    const t = Number(o.timeoutSec ?? o.timeout ?? (type === "http" ? 10 : 30));
    if (!(t > 0)) problems.push(`${where}: timeout must be a positive number`);
    out.push({
      event,
      type,
      command: command === undefined ? undefined : String(command),
      url: o.url === undefined ? undefined : String(o.url),
      headers: o.headers as Record<string, string> | undefined,
      timeout: t > 0 ? t : type === "http" ? 10 : 30,
      cwd: o.cwd === undefined ? undefined : String(o.cwd),
      env: o.env as Record<string, string> | undefined,
      description:
        o.description === undefined ? undefined : String(o.description),
      source,
      file,
    });
  });
  return out;
}

function block(
  raw: unknown,
  source: Source,
  file: string,
  problems: string[],
): Script[] {
  if (raw === undefined || raw === null) return [];
  if (typeof raw !== "object" || Array.isArray(raw)) {
    problems.push(`${file}: lifecycle must map events to scripts`);
    return [];
  }
  return Object.entries(raw).flatMap(([event, v]) => {
    if (!isEvent(event)) {
      problems.push(
        `${file}: unknown event ${event} (expected ${EVENTS.join(", ")})`,
      );
      return [];
    }
    return entries(event, v, source, file, problems);
  });
}

/** Every script from the three sources, and the problems `validate` reports. */
export async function discoverScripts(
  root: string,
): Promise<{ scripts: Script[]; problems: string[] }> {
  const problems: string[] = [];
  const scripts: Script[] = [];
  const dir = policyDir();
  if (existsSync(dir))
    for (const f of [...new Glob("*.json").scanSync({ cwd: dir })].sort()) {
      const file = join(dir, f);
      try {
        const j = (await Bun.file(file).json()) as {
          version?: number;
          scripts?: unknown;
        };
        if (j.version !== 1) problems.push(`${file}: version must be 1`);
        scripts.push(...block(j.scripts, "policy", file, problems));
      } catch (e) {
        problems.push(`${file}: ${(e as Error).message}`);
      }
    }
  const user = userRoot();
  if (resolve(user) !== resolve(root)) {
    const um = await readManifest(user).catch(
      (e) => (problems.push((e as Error).message), undefined),
    );
    scripts.push(
      ...block(um?.lifecycle, "user", join(user, "apm.yml"), problems),
    );
  }
  const pm = await readManifest(root).catch(
    (e) => (problems.push((e as Error).message), undefined),
  );
  scripts.push(
    ...block(pm?.lifecycle, "project", join(root, "apm.yml"), problems),
  );
  return { scripts, problems };
}

/** sha256 of a lifecycle block (key order normalized). */
export function blockHash(raw: unknown): string {
  const canon = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(canon)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, x]) => [k, canon(x)]),
          )
        : v;
  return `sha256:${new Bun.CryptoHasher("sha256").update(JSON.stringify(canon(raw ?? null))).digest("hex")}`;
}

const project = (root: string) => resolve(root);
export async function trusted(root: string): Promise<boolean> {
  const m = await readManifest(root).catch(() => undefined);
  if (!m?.lifecycle) return false;
  const row = db()
    .query<{ hash: string }, [string]>(
      "SELECT hash FROM trust WHERE project = ?",
    )
    .get(project(root));
  return row?.hash === blockHash(m.lifecycle);
}
export async function trust(root: string): Promise<string> {
  const m = await readManifest(root);
  if (!m?.lifecycle)
    throw new Error(
      "apm.yml has no lifecycle: block (agentkit apm lifecycle init)",
    );
  const hash = blockHash(m.lifecycle);
  db().run(
    "INSERT INTO trust (project, hash, at) VALUES (?, ?, ?) ON CONFLICT(project) DO UPDATE SET hash = excluded.hash, at = excluded.at",
    [project(root), hash, Date.now()],
  );
  return hash;
}
export const untrust = (root: string) =>
  db().run("DELETE FROM trust WHERE project = ?", [project(root)]).changes > 0;

export const disabled = () =>
  [Bun.env.AGENTKIT_APM_NO_SCRIPTS, Bun.env.APM_NO_SCRIPTS].some(
    (v) => v && v !== "0",
  );

export type Outcome = {
  script: Script;
  ran: boolean;
  ok: boolean;
  code?: number;
  why?: string;
};

const expandEnv = (s: string) =>
  s.replace(
    /\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g,
    (_, n: string) => Bun.env[n] ?? "",
  );

async function logLine(line: string) {
  const file = join(userRoot(), "logs", "scripts.log");
  await mkdir(dirname(file), { recursive: true });
  await appendFile(file, `${new Date().toISOString()} ${line}\n`);
}

/**
 * Fire `event`: every discovered script for it, in source order (policy, user, project). Untrusted project scripts are
 * skipped (and reported). `dryRun` reports what would run. Never throws.
 */
export async function runLifecycle(
  root: string,
  event: Event,
  payload: Record<string, unknown> = {},
  o: { dryRun?: boolean } = {},
): Promise<Outcome[]> {
  if (disabled()) return [];
  let scripts: Script[];
  try {
    scripts = (await discoverScripts(root)).scripts.filter(
      (s) => s.event === event,
    );
  } catch {
    return [];
  }
  if (!scripts.length) return [];
  const projectTrusted =
    scripts.some((s) => s.source === "project") && (await trusted(root));
  const body = JSON.stringify({
    event,
    project: resolve(root),
    at: new Date().toISOString(),
    ...payload,
  });
  const out: Outcome[] = [];
  for (const s of scripts) {
    if (s.source === "project" && !projectTrusted) {
      out.push({
        script: s,
        ran: false,
        ok: false,
        why: "untrusted: agentkit apm lifecycle trust",
      });
      continue;
    }
    if (o.dryRun) {
      out.push({ script: s, ran: false, ok: true, why: "dry run" });
      continue;
    }
    try {
      if (s.type === "command") {
        const cwd = s.cwd
          ? isAbsolute(s.cwd)
            ? s.cwd
            : join(root, s.cwd)
          : root;
        const shell =
          process.platform === "win32"
            ? ["cmd.exe", "/d", "/s", "/c", s.command!]
            : ["sh", "-c", s.command!];
        const p = Bun.spawn(shell, {
          cwd,
          env: { ...process.env, ...s.env, APM_EVENT: event },
          stdin: new Blob([body]),
          stdout: "pipe",
          stderr: "pipe",
          timeout: s.timeout * 1000,
        });
        const [code, so, se] = await Promise.all([
          p.exited,
          new Response(p.stdout).text(),
          new Response(p.stderr).text(),
        ]);
        await logLine(
          `[${event}] ${s.source} command exit=${code} ${s.command}\n${so}${se}`,
        ).catch(() => {});
        out.push({
          script: s,
          ran: true,
          ok: code === 0,
          code,
          ...(p.signalCode && { why: `killed (${p.signalCode})` }),
        });
      } else {
        const headers = Object.fromEntries(
          Object.entries(s.headers ?? {}).map(([k, v]) => [
            k,
            expandEnv(String(v)),
          ]),
        );
        const r = await fetch(s.url!, {
          method: "POST",
          headers: { "content-type": "application/json", ...headers },
          body,
          signal: AbortSignal.timeout(s.timeout * 1000),
        });
        await logLine(`[${event}] ${s.source} http ${r.status} ${s.url}`).catch(
          () => {},
        );
        out.push({ script: s, ran: true, ok: r.ok, code: r.status });
      }
    } catch (e) {
      out.push({ script: s, ran: true, ok: false, why: (e as Error).message });
    }
  }
  return out;
}
