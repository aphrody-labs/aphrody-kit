// Agent runtimes `run` hands compiled prompts to: Claude Code, Codex, Copilot CLI, Gemini CLI and llm. Installed with
// bun (`bun add -g`), llm with uv; the active one is `[apm] runtime` (AGENTKIT_APM_RUNTIME) when installed, else the
// first installed in table order.
import { config } from "../../core/src/index.ts";

export type Runtime = {
  bin: string;
  /** npm package `setup` installs with `bun add -g`, or a uv tool. */
  npm?: string;
  uv?: string;
  /** argv that runs `prompt` non-interactively, with the script's extra `args`. */
  argv: (args: string[], prompt: string) => string[];
};

export const RUNTIMES = {
  claude: {
    bin: "claude",
    npm: "@anthropic-ai/claude-code",
    argv: (a, p) => ["claude", ...a, "-p", p],
  },
  codex: {
    bin: "codex",
    npm: "@openai/codex",
    argv: (a, p) => ["codex", "exec", ...a.filter((x) => x !== "exec"), p],
  },
  copilot: {
    bin: "copilot",
    npm: "@github/copilot",
    argv: (a, p) => ["copilot", ...a, "-p", p],
  },
  gemini: {
    bin: "gemini",
    npm: "@google/gemini-cli",
    argv: (a, p) => ["gemini", ...a, "-p", p],
  },
  llm: { bin: "llm", uv: "llm", argv: (a, p) => ["llm", ...a, p] },
} satisfies Record<string, Runtime>;
export type RuntimeName = keyof typeof RUNTIMES;
export const isRuntime = (s: string): s is RuntimeName =>
  Object.hasOwn(RUNTIMES, s);

export const installed = (name: RuntimeName) =>
  Bun.which(RUNTIMES[name].bin) ?? undefined;

export async function version(name: RuntimeName): Promise<string | undefined> {
  const bin = installed(name);
  if (!bin) return;
  try {
    const p = Bun.spawn([bin, "--version"], {
      stdout: "pipe",
      stderr: "pipe",
      timeout: 10_000,
    });
    const [text] = await Promise.all([new Response(p.stdout).text(), p.exited]);
    return text.trim().split("\n")[0] || undefined;
  } catch {
    return;
  }
}

/** The runtime `run` uses: the configured one when installed, else the first installed. */
export function active(): RuntimeName | undefined {
  const want = config("apm", { runtime: "" }).runtime;
  if (want && isRuntime(want) && installed(want)) return want;
  return (Object.keys(RUNTIMES) as RuntimeName[]).find((n) => installed(n));
}

/** The command `setup`/`remove` runs. */
export function installCommand(
  name: RuntimeName,
  o: { version?: string; remove?: boolean },
): string[] {
  const r: Runtime = RUNTIMES[name];
  if (r.uv)
    return o.remove
      ? ["uv", "tool", "uninstall", r.uv]
      : ["uv", "tool", "install", o.version ? `${r.uv}==${o.version}` : r.uv];
  return o.remove
    ? [process.execPath, "remove", "-g", r.npm!]
    : [
        process.execPath,
        "add",
        "-g",
        o.version ? `${r.npm}@${o.version}` : r.npm!,
      ];
}

export async function setup(
  name: RuntimeName,
  o: { version?: string; remove?: boolean } = {},
): Promise<number> {
  const cmd = installCommand(name, o);
  if (cmd[0] === "uv" && !Bun.which("uv"))
    throw new Error("uv is not installed (llm is a Python tool)");
  return Bun.spawn(cmd, { stdio: ["inherit", "inherit", "inherit"] }).exited;
}
