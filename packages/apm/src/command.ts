// The command model of `agentkit apm`: each command declares its usage, options (node:util parseArgs) and run; groups
// nest commands. Help, the generated apm-usage reference (docs.ts) and argument errors all come from these tables.
import { parseArgs, type ParseArgsConfig } from "node:util";

export type Option = {
  type: "string" | "boolean";
  short?: string;
  multiple?: boolean;
  help: string;
  /** Placeholder in help (`--target NAMES`). */
  arg?: string;
};

export type Ctx = {
  /** Parsed options. */
  values: Record<string, string | boolean | string[] | undefined>;
  positionals: string[];
  /** Everything after `--`. */
  rest: string[];
  out: (s: string) => void;
  err: (s: string) => void;
};

export type Cmd = {
  summary: string;
  /** Arguments after the command path, e.g. `[PKGS...]`. */
  args?: string;
  /** Longer notes shown in help and docs. */
  notes?: string;
  options?: Record<string, Option>;
  run?: (ctx: Ctx) => unknown;
  sub?: Record<string, Cmd>;
  /** Sub-command run when a group is called bare. */
  default?: string;
  aliases?: string[];
};

export class UsageError extends Error {}

export const out = (s: string) => process.stdout.write(`${s}\n`);
export const err = (s: string) => process.stderr.write(`${s}\n`);

/** Options every command takes. */
export const COMMON: Record<string, Option> = {
  help: { type: "boolean", short: "h", help: "Show this help" },
};
export const GLOBAL: Option = {
  type: "boolean",
  short: "g",
  help: "User scope: $APM_HOME (~/.apm) manifest, deployed under the home directory",
};
export const VERBOSE: Option = {
  type: "boolean",
  short: "v",
  help: "More detail",
};
export const JSON_OPT: Option = { type: "boolean", help: "JSON output" };
export const DRY: Option = {
  type: "boolean",
  help: "Show what would change; write nothing",
};
export const YES: Option = {
  type: "boolean",
  short: "y",
  help: "Do not ask for confirmation",
};
export const TARGET: Option = {
  type: "string",
  short: "t",
  arg: "NAMES",
  help: "Targets (comma-separated: claude, copilot, codex, cursor, gemini, opencode, all)",
};

function optionLine(name: string, o: Option) {
  const flag = `${o.short ? `-${o.short}, ` : "    "}--${name}${o.type === "string" ? ` ${o.arg ?? "VALUE"}` : ""}`;
  return [flag, `${o.help}${o.multiple ? " (repeatable)" : ""}`] as const;
}

export function help(path: string, c: Cmd): string {
  const lines = [
    `usage: ${path}${c.sub ? " <command>" : ""}${c.args ? ` ${c.args}` : ""}${c.options ? " [options]" : ""}`,
    "",
    c.summary,
  ];
  if (c.notes) lines.push("", c.notes);
  if (c.sub) {
    const names = Object.keys(c.sub);
    const w = Math.max(...names.map((n) => n.length));
    lines.push(
      "",
      "Commands:",
      ...names.map((n) => `  ${n.padEnd(w)}  ${c.sub![n]!.summary}`),
    );
  }
  const opts = Object.entries({ ...c.options, ...COMMON }).map(([n, o]) =>
    optionLine(n, o),
  );
  if (opts.length) {
    const w = Math.max(...opts.map(([f]) => f.length));
    lines.push(
      "",
      "Options:",
      ...opts.map(([f, h]) => `  ${f.padEnd(w)}  ${h}`),
    );
  }
  return lines.join("\n");
}

/** Run `argv` against command `c` (named `path` in help). Returns the exit code. */
export async function exec(
  path: string,
  c: Cmd,
  argv: string[],
): Promise<number> {
  if (c.sub) {
    const [name, ...rest] = argv;
    const pick = (n?: string) =>
      n === undefined
        ? undefined
        : (c.sub![n] ??
          Object.values(c.sub!).find((s) => s.aliases?.includes(n)));
    const sub = pick(name);
    if (sub) return exec(`${path} ${name}`, sub, rest);
    if (
      (name === undefined || name.startsWith("-")) &&
      c.default &&
      !(name === "--help" || name === "-h")
    )
      return exec(`${path} ${c.default}`, c.sub[c.default]!, argv);
    if (
      name === undefined ||
      name === "--help" ||
      name === "-h" ||
      name === "help"
    ) {
      out(help(path, c));
      return name === undefined && !c.run ? 2 : 0;
    }
    if (!c.run) {
      err(`${path}: unknown command '${name}'\n\n${help(path, c)}`);
      return 2;
    }
  }
  const dash = argv.indexOf("--");
  const args = dash < 0 ? argv : argv.slice(0, dash);
  const rest = dash < 0 ? [] : argv.slice(dash + 1);
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: Object.fromEntries(
        Object.entries({ ...c.options, ...COMMON }).map(([n, o]) => [
          n,
          {
            type: o.type,
            ...(o.short && { short: o.short }),
            ...(o.multiple && { multiple: true }),
          },
        ]),
      ) as ParseArgsConfig["options"],
    });
  } catch (e) {
    err(`${path}: ${(e as Error).message}\n\n${help(path, c)}`);
    return 2;
  }
  if ((parsed.values as Record<string, unknown>).help) {
    out(help(path, c));
    return 0;
  }
  if (!c.run) {
    out(help(path, c));
    return 2;
  }
  try {
    const r = await c.run({
      values: parsed.values as Ctx["values"],
      positionals: parsed.positionals,
      rest,
      out,
      err,
    });
    return typeof r === "number" ? r : 0;
  } catch (e) {
    if (e instanceof UsageError) {
      err(`${path}: ${e.message}\n\n${help(path, c)}`);
      return 2;
    }
    err(`${path}: ${(e as Error).message}`);
    if (Bun.env.AGENTKIT_APM_DEBUG) err(String((e as Error).stack));
    return 1;
  }
}

/** A string option as a string (last one wins). */
export const str = (v: Ctx["values"][string]) =>
  Array.isArray(v) ? v.at(-1) : typeof v === "string" ? v : undefined;
export const strs = (v: Ctx["values"][string]) =>
  v === undefined || typeof v === "boolean" ? [] : [v].flat();

/** A table of rows, columns padded. */
export function table(rows: string[][], head?: string[]): string {
  const all = head ? [head, ...rows] : rows;
  if (!all.length) return "";
  const w = all[0]!.map((_, i) =>
    Math.max(...all.map((r) => (r[i] ?? "").length)),
  );
  return all
    .map((r) =>
      r
        .map((c, i) => (i === r.length - 1 ? c : c.padEnd(w[i]!)))
        .join("  ")
        .trimEnd(),
    )
    .join("\n");
}

/** Ask y/N on a terminal; non-interactive runs answer `fallback`. */
export function confirm(question: string, fallback = false): boolean {
  if (!process.stdin.isTTY) return fallback;
  const a = prompt(`${question} [y/N]`);
  return !!a && /^y(es)?$/i.test(a.trim());
}
