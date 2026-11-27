#!/usr/bin/env bun
// Plan advisory metadata from JSON on stdin; never call GitHub or authorize work.
import { join } from "node:path";

export const SCHEDULED_DECIDED_LABELS: ReadonlySet<string> = new Set(["status/accepted", "status/declined"]);
export const SCHEDULED_SWEEP_CAP = 5;

export type Contract = {
  classification_labels: string[];
  legacy_read_aliases: Record<string, string>;
  processing: { active_write_reviewed: string; read_reviewed: string[]; removable: string[] };
  [k: string]: unknown;
};
type Issue = {
  number: unknown;
  author: string;
  labels: string[];
  eligible: unknown;
  proposed_labels?: string[];
  has_scope_record?: unknown;
};
export type Batch = {
  mode: string;
  scheduled_sweep?: unknown;
  repository_labels: string[];
  issues: Issue[];
  [k: string]: unknown;
};
export type Plan = {
  selected: { number: number; add_labels: string[]; remove_labels: string[] }[];
  batch_full: boolean;
  implementation_authorized: false;
};

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const sorted = (s: Iterable<string>) => [...s].sort();

/** JSON as Python's json.dumps(sort_keys=True) writes it: `, ` and `: ` separators (or `indent`), ASCII only. */
export function pyJson(v: unknown, indent?: number, depth = 0): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "string")
    return JSON.stringify(v).replace(/[\u0080-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  if (typeof v !== "object") return JSON.stringify(v);
  const pad = indent === undefined ? "" : `\n${" ".repeat(indent * (depth + 1))}`;
  const end = indent === undefined ? "" : `\n${" ".repeat(indent * depth)}`;
  const sep = indent === undefined ? ", " : ",";
  const items = Array.isArray(v)
    ? v.map((x) => pyJson(x, indent, depth + 1))
    : Object.keys(v)
        .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
        .sort()
        .map((k) => `${pyJson(k)}: ${pyJson((v as Record<string, unknown>)[k], indent, depth + 1)}`);
  const [open, close] = Array.isArray(v) ? ["[", "]"] : ["{", "}"];
  return items.length ? `${open}${pad}${items.join(`${sep}${pad}`)}${end}${close}` : `${open}${close}`;
}

/**
 * Select from accumulated oldest-first pages and plan only permitted labels. Input issues have number, author,
 * labels (names), eligible (the caller's body/state filter), and optional proposed_labels. Explicit requests ignore
 * completed-advice markers, but never eligibility or label-availability checks.
 */
export function planBatch(data: Batch, contract: Contract): Plan {
  const mode = data.mode;
  if (!["sweep", "label-event", "dispatch"].includes(mode))
    throw new Error("mode must be sweep, label-event, or dispatch");
  const scheduled = data.scheduled_sweep ?? false;
  if (typeof scheduled !== "boolean" || (scheduled && mode !== "sweep"))
    throw new Error("scheduled_sweep must be a boolean used only in sweep mode");
  const cap = scheduled ? SCHEDULED_SWEEP_CAP : 10;
  const processing = contract.processing;
  const marker = processing.active_write_reviewed;
  const repositoryLabels = new Set(data.repository_labels);
  if (!repositoryLabels.has(marker))
    throw new Error(`Active processing label ${marker} is unavailable; no labels created`);
  if (mode !== "sweep" && data.issues.length !== 1) throw new Error("Explicit requests require exactly one issue");

  const completed = new Set(processing.read_reviewed);
  const allowed = new Set(contract.classification_labels.filter((l) => repositoryLabels.has(l)));
  const aliases = contract.legacy_read_aliases;
  const selected: Plan["selected"] = [];
  const perAuthor = new Map<string, number>();
  const seen = new Set<number>();
  for (const issue of data.issues) {
    const number = issue.number;
    if (!isInt(number) || number <= 0) throw new Error("Issue number must be a positive integer");
    if (seen.has(number)) continue;
    seen.add(number);
    const existing = new Set(issue.labels);
    if (issue.eligible !== true || (mode === "sweep" && [...existing].some((l) => completed.has(l)))) continue;
    if (scheduled) {
      if ([...existing].some((l) => SCHEDULED_DECIDED_LABELS.has(l))) continue;
      // Exclusions above precede this check: skipped records have no scope evidence.
      if (typeof issue.has_scope_record !== "boolean")
        throw new Error(`Scheduled issue #${number} needs complete scope evidence`);
      if (issue.has_scope_record) continue;
    }
    const author = issue.author;
    if (mode === "sweep" && (perAuthor.get(author) ?? 0) >= 2) continue;
    const normalized = new Set([...existing, ...[...existing].map((l) => aliases[l] ?? l)]);
    const occupied = new Set([...normalized].map((l) => l.split("/", 1)[0]!));
    const proposed = new Set((issue.proposed_labels ?? []).filter((l) => allowed.has(l)));
    const additions = new Set([...proposed].filter((l) => !occupied.has(l.split("/", 1)[0]!)));
    for (const dimension of ["type", "pillar"])
      if ([...additions].filter((l) => l.startsWith(`${dimension}/`)).length > 1)
        throw new Error(`Conflicting proposed ${dimension} labels`);
    if (additions.size > 6) throw new Error("At most six classification labels may be proposed");
    additions.add(marker);
    selected.push({
      number,
      add_labels: sorted([...additions].filter((l) => !existing.has(l))),
      remove_labels: sorted([...existing].filter((l) => processing.removable.includes(l))),
    });
    perAuthor.set(author, (perAuthor.get(author) ?? 0) + 1);
    if (selected.length === cap) break;
  }
  return { selected, batch_full: selected.length === cap, implementation_authorized: false };
}

export async function loadContract(): Promise<Contract> {
  return (await Bun.file(join(import.meta.dir, "../assets/label-contract.json")).json()) as Contract;
}

/** Read a normalized batch and emit a JSON plan or an actionable error. */
export async function main(argv: string[]): Promise<number> {
  if (argv.includes("-h") || argv.includes("--help")) {
    console.log(
      "usage: triage_state.ts < batch.json\n\nPlan advisory metadata from JSON on stdin; never call GitHub or authorize work.",
    );
    return 0;
  }
  if (argv.length) {
    console.error(
      `usage: triage_state.ts < batch.json\ntriage_state.ts: error: unrecognized arguments: ${argv.join(" ")}`,
    );
    return 2;
  }
  let result: Plan;
  try {
    result = planBatch(JSON.parse(await Bun.stdin.text()) as Batch, await loadContract());
  } catch (e) {
    console.error(`[x] Triage metadata planning failed: ${(e as Error).message}`);
    return 1;
  }
  console.log(pyJson(result));
  return 0;
}

if (import.meta.main) process.exitCode = await main(Bun.argv.slice(2));
