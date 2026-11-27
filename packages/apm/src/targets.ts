// Deployment targets: where each harness reads skills, agents, commands, instructions, context and MCP servers, and
// the project signals that select it when apm.yml names none.
import { existsSync } from "node:fs";
import { join } from "node:path";

export type McpFormat = "mcpServers" | "servers" | "codex" | "opencode";

export type Target = {
  /** Paths whose presence selects the target when apm.yml has no `targets:`. */
  detect: string[];
  skills?: string;
  /** Agents dir and the file suffix the harness expects. */
  agents?: { dir: string; ext: string };
  /** Prompts (`*.prompt.md`) become commands here. */
  commands?: { dir: string; ext: string };
  /** Instructions (`*.instructions.md`, `applyTo:`) deploy natively here; otherwise they compile into `context`. */
  instructions?: { dir: string; ext: string };
  /** Root context file `compile` writes. */
  context: string;
  mcp?: { file: string; format: McpFormat };
  /** User scope (`-g`): MCP config file under the home directory, when it differs. */
  userMcp?: { file: string; format: McpFormat };
};

export const TARGETS = {
  claude: {
    detect: [".claude", "CLAUDE.md"],
    skills: ".claude/skills",
    agents: { dir: ".claude/agents", ext: ".md" },
    commands: { dir: ".claude/commands", ext: ".md" },
    instructions: { dir: ".claude/rules", ext: ".md" },
    context: "CLAUDE.md",
    mcp: { file: ".mcp.json", format: "mcpServers" },
    userMcp: { file: ".claude.json", format: "mcpServers" },
  },
  copilot: {
    detect: [
      ".github/copilot-instructions.md",
      ".github/instructions",
      ".github/prompts",
      ".github/agents",
      ".github/skills",
      ".github/chatmodes",
    ],
    skills: ".github/skills",
    agents: { dir: ".github/agents", ext: ".agent.md" },
    commands: { dir: ".github/prompts", ext: ".prompt.md" },
    instructions: { dir: ".github/instructions", ext: ".instructions.md" },
    context: "AGENTS.md",
    mcp: { file: ".vscode/mcp.json", format: "servers" },
    userMcp: { file: ".copilot/mcp-config.json", format: "mcpServers" },
  },
  codex: {
    detect: [".codex"],
    skills: ".agents/skills",
    context: "AGENTS.md",
    mcp: { file: ".codex/config.toml", format: "codex" },
  },
  cursor: {
    detect: [".cursor", ".cursorrules"],
    skills: ".cursor/skills",
    agents: { dir: ".cursor/agents", ext: ".md" },
    commands: { dir: ".cursor/commands", ext: ".md" },
    instructions: { dir: ".cursor/rules", ext: ".mdc" },
    context: "AGENTS.md",
    mcp: { file: ".cursor/mcp.json", format: "mcpServers" },
  },
  gemini: {
    detect: [".gemini", "GEMINI.md"],
    skills: ".gemini/skills",
    context: "GEMINI.md",
    mcp: { file: ".gemini/settings.json", format: "mcpServers" },
  },
  opencode: {
    detect: [".opencode", "opencode.json"],
    skills: ".opencode/skills",
    agents: { dir: ".opencode/agents", ext: ".md" },
    commands: { dir: ".opencode/commands", ext: ".md" },
    context: "AGENTS.md",
    mcp: { file: "opencode.json", format: "opencode" },
  },
} satisfies Record<string, Target>;

export type TargetName = keyof typeof TARGETS;
export const target = (name: TargetName): Target => TARGETS[name];
export const isTarget = (s: string): s is TargetName =>
  Object.hasOwn(TARGETS, s);

/** Targets whose signals exist in `root`, in table order. */
export function detect(root: string): TargetName[] {
  // (a bare .github/ holding workflows is not a Copilot signal: only the listed subpaths are)
  return (Object.keys(TARGETS) as TargetName[]).filter((t) =>
    TARGETS[t].detect.some((p) => existsSync(join(root, p))),
  );
}

/** `--target a,b` (or a list) → target names; `all` expands. */
export function parseTargets(
  spec: string | string[] | undefined,
): TargetName[] | undefined {
  if (spec === undefined) return undefined;
  const list = [spec]
    .flat()
    .flatMap((s) => s.split(","))
    .map((s) => s.trim())
    .filter(Boolean);
  if (!list.length) return undefined;
  if (list.includes("all")) return Object.keys(TARGETS) as TargetName[];
  for (const t of list)
    if (!isTarget(t))
      throw new Error(
        `unknown target ${t} (expected ${Object.keys(TARGETS).join(", ")}, all)`,
      );
  return [...new Set(list)] as TargetName[];
}

/**
 * The effective targets: `--target` > apm.yml `targets:` > project signals > the configured default (`[apm] target`,
 * claude unless set).
 */
export function resolveTargets(o: {
  cli?: TargetName[];
  manifest?: TargetName[];
  root: string;
  fallback: string;
}): {
  targets: TargetName[];
  source: "cli" | "manifest" | "detected" | "default";
} {
  if (o.cli?.length) return { targets: o.cli, source: "cli" };
  if (o.manifest?.length) return { targets: o.manifest, source: "manifest" };
  const found = detect(o.root);
  if (found.length) return { targets: found, source: "detected" };
  return { targets: parseTargets(o.fallback) ?? ["claude"], source: "default" };
}
