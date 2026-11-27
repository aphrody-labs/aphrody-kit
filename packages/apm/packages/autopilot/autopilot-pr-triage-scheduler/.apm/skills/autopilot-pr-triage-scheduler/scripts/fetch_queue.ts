#!/usr/bin/env bun
// Fetch and filter triage candidates; never write GitHub or authorize work.
//
// Reads already-fetched records (`--records-json`) or lists them via `gh`. Prints the issue-shaped batch JSON that
// `triage_state.ts` consumes. `--kind pr` uses the same schema; `number` is the pull request number.
import { parseArgs } from "node:util";
import {
  loadContract,
  planBatch,
  pyJson,
  SCHEDULED_DECIDED_LABELS,
  type Batch,
  type Contract,
} from "./triage_state.ts";

export const PAGE_SIZE = 100;
// Python `re` semantics: URL_RE is re.ASCII (\S = not ASCII whitespace); `.` is one code point, never a newline
const URL_RE = /https?:\/\/[^ \t\n\r\f\v]+/g;
const IDENTICAL_RUN_RE = /(.)\1{49}/u;
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
const FENCE_MARKUP_RE = /```[\s\S]*?```|`[^`]+`|!\[[^\]]*\]\([^)]*\)|\[[^\]]*\]\([^)]*\)/g;
const LINE_MARKUP_RE = /^[#>*].*$/gm;
const HEADING_RE = /^\s{0,3}#{1,6}\s.*$/gm;
const BOLD_HEADING_RE = /^\s*\*\*[^*]+\*\*\s*$/gm;
const PLACEHOLDER_RE =
  /a clear and concise description.*$|steps to reproduce the behavior:.*$|please complete the following information.*$|if applicable, add any error logs.*$|add any other context.*$|reporting and investigating a bug need no permission.*$/gim;

export type Kind = "issue" | "pr";
export type Mode = "sweep" | "label-event" | "dispatch";
export type Record_ = {
  number: number;
  author: string;
  author_type: string;
  labels: string[];
  body: unknown;
  state: "open" | "closed";
  locked: boolean;
  draft: boolean;
  merged: boolean;
  kind: Kind;
  has_scope_record?: boolean;
  context?: unknown;
};
export type Runner = (args: string[]) => unknown;

const test = (re: RegExp, s: string) => {
  re.lastIndex = 0;
  return re.test(s);
};
/** Count alphanumeric characters (Python str.isalnum). */
const alnumCount = (text: string) => (text.match(/[\p{L}\p{N}]/gu) ?? []).length;

/** Remove comments, fences, links, and heading markers for body heuristics. */
export const stripMarkup = (body: string) =>
  body.replace(HTML_COMMENT_RE, " ").replace(FENCE_MARKUP_RE, " ").replace(LINE_MARKUP_RE, " ");

/** True when the body is missing or only whitespace. */
export const isEmptyBody = (body: string | null | undefined) => body === null || body === undefined || !body.trim();

/** True when the body is issue-form scaffolding without reporter content. */
export function isTemplateOnly(body: string): boolean {
  if (isEmptyBody(body)) return false;
  const scaffold =
    test(HTML_COMMENT_RE, body) || test(HEADING_RE, body) || test(BOLD_HEADING_RE, body) || test(PLACEHOLDER_RE, body);
  if (!scaffold) return false;
  const text = body
    .replace(HTML_COMMENT_RE, " ")
    .replace(HEADING_RE, " ")
    .replace(BOLD_HEADING_RE, " ")
    .replace(PLACEHOLDER_RE, " ");
  return alnumCount(text) < 20;
}

/** Non-overlapping occurrences of `token` in `text` (Python str.count). */
function count(text: string, token: string): number {
  let n = 0;
  for (let i = text.indexOf(token); i >= 0; i = text.indexOf(token, i + token.length)) n++;
  return n;
}

/** True when the body matches the published spam heuristics. */
export function isSpamShaped(body: string): boolean {
  if (isEmptyBody(body)) return false;
  if (IDENTICAL_RUN_RE.test(body)) return true;
  const chars = Array.from(body);
  const total = chars.length;
  const urlChars = [...body.matchAll(URL_RE)].reduce((n, m) => n + Array.from(m[0]).length, 0);
  if (total && urlChars / total > 0.8) return true;
  if (total >= 3) {
    let best = 0;
    for (let i = 0; i < total - 2; i++) best = Math.max(best, count(body, chars.slice(i, i + 3).join("")));
    if ((best * 3) / total > 0.7) return true;
  }
  return alnumCount(stripMarkup(body)) < 20;
}

/**
 * A skip token, or undefined when state/body filters pass. Bot-authored issues and PRs stay eligible so automations
 * are triaged like any other contribution. Completed-advice markers stay eligible; `planBatch` owns that sweep skip
 * plus the per-author quota.
 */
export function skipReason(record: Record_, mode: Mode | string): string | undefined {
  if (record.state !== "open") return record.merged ? "merged" : "closed";
  if (record.merged) return "merged";
  if (record.locked) return "locked";
  const body = record.body;
  if (typeof body !== "string" || isEmptyBody(body)) return "empty";
  if (isTemplateOnly(body)) return "template-only";
  if (mode === "sweep" && record.draft) return "draft";
  if (mode === "sweep" && isSpamShaped(body)) return "spam";
  return undefined;
}

/** Map a GitHub REST issue or pull item into the planner's record shape. */
export function normalizeRecord(raw: Record<string, any>, kind: Kind): Record_ {
  const user = raw.user || raw.author || {};
  let login: string;
  let authorType: string;
  if (typeof user === "string") [login, authorType] = [user, "User"];
  else [login, authorType] = [String(user.login || user.name || ""), String(user.type || user.__typename || "User")];
  const labels: string[] = [];
  for (const l of raw.labels || []) {
    if (typeof l === "string") labels.push(l);
    else if (l && typeof l === "object" && l.name) labels.push(String(l.name));
  }
  let state = String(raw.state || "open").toLowerCase();
  const merged = !!(raw.merged || raw.merged_at || state === "merged");
  if (merged) state = "closed";
  const number = Number.parseInt(String(raw.number), 10);
  if (Number.isNaN(number)) throw new Error(`invalid literal for int(): ${JSON.stringify(raw.number)}`);
  return {
    number,
    author: login,
    author_type: authorType,
    labels,
    body: raw.body,
    state: state === "open" ? "open" : "closed",
    locked: !!raw.locked,
    draft: !!(raw.draft || raw.isDraft),
    merged,
    kind,
  };
}

/** Annotate eligibility and emit `triage_state.ts` stdin JSON. */
export function buildBatch(
  records: Record_[],
  mode: Mode | string,
  repositoryLabels: string[],
  o: { scheduledSweep?: boolean } = {},
) {
  if (!["sweep", "label-event", "dispatch"].includes(mode))
    throw new Error("mode must be sweep, label-event, or dispatch");
  const issues: Record<string, unknown>[] = [];
  const skipped: { number: number; reason: string }[] = [];
  for (const r of records) {
    const reason = skipReason(r, mode);
    const item: Record<string, unknown> = {
      number: r.number,
      author: r.author,
      labels: [...r.labels],
      eligible: reason === undefined,
    };
    if (o.scheduledSweep) item.has_scope_record = r.has_scope_record ?? null;
    issues.push(item);
    if (reason !== undefined) skipped.push({ number: r.number, reason });
  }
  const batch: Batch & Record<string, unknown> = {
    mode,
    repository_labels: [...repositoryLabels],
    issues: issues as Batch["issues"],
    skipped,
  };
  if (o.scheduledSweep) batch.scheduled_sweep = true;
  return batch;
}

/** gh from PATH (never a project-controlled binary in the working directory). */
function trustedGh(): string {
  const gh = Bun.which("gh", { PATH: process.env.PATH ?? "" });
  if (!gh) throw new Error("gh is not runnable");
  return gh;
}

/** Run `gh` and parse JSON; throw on failure. */
export async function ghJson(args: string[]): Promise<unknown> {
  const p = Bun.spawn([trustedGh(), ...args], { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code !== 0) throw new Error((err || out || "gh failed").trim());
  try {
    return JSON.parse(out);
  } catch (e) {
    throw new Error(`gh returned invalid JSON: ${(e as Error).message}`);
  }
}

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

/** Flatten a GitHub issue-search payload into a list of items. */
export function searchItems(raw: unknown): unknown[] {
  if (isObj(raw) && Array.isArray(raw.items)) return [...raw.items];
  if (Array.isArray(raw)) {
    const items: unknown[] = [];
    for (const page of raw) {
      if (isObj(page) && Array.isArray(page.items)) items.push(...page.items);
      else if (isObj(page) && "number" in page) items.push(page);
      else throw new Error("GitHub search response must include items");
    }
    return items;
  }
  throw new Error("GitHub search response must include items");
}

/**
 * Paginate open issues or pulls oldest-first via `gh api`. Sweep passes `processing.read_reviewed` so already-advised
 * items (`triage/recommended`, `status/triaged`) are excluded at GitHub and never downloaded.
 */
export async function listPages(
  kind: Kind,
  repo: string,
  runner: Runner = ghJson,
  excludeLabels: string[] = [],
): Promise<Record_[]> {
  let items: unknown[];
  if (excludeLabels.length) {
    const negatives = excludeLabels.map((n) => `-label:"${n}"`).join(" ");
    const search = `repo:${repo} ${kind === "issue" ? "is:issue" : "is:pr"} is:open ${negatives}`;
    items = searchItems(
      await runner([
        "api",
        "--paginate",
        `/search/issues?q=${encodeURIComponent(search)}&sort=created&order=asc&per_page=${PAGE_SIZE}`,
      ]),
    );
  } else {
    const raw = await runner([
      "api",
      "--paginate",
      `/repos/${repo}/${kind === "issue" ? "issues" : "pulls"}?state=open&sort=created&direction=asc&per_page=${PAGE_SIZE}`,
    ]);
    if (!Array.isArray(raw)) throw new Error("GitHub list response must be a JSON array");
    items = raw;
  }
  const records: Record_[] = [];
  for (const item of items) {
    if (!isObj(item) || !("number" in item)) throw new Error("GitHub list items must include number");
    if (kind === "issue" && item.pull_request) continue;
    records.push(normalizeRecord(item, kind));
  }
  return records;
}

/** Fetch one issue or pull by number. */
export async function getOne(kind: Kind, repo: string, number: number, runner: Runner = ghJson): Promise<Record_> {
  const raw = await runner(["api", `/repos/${repo}/${kind === "issue" ? "issues" : "pulls"}/${number}`]);
  if (!isObj(raw) || !("number" in raw)) throw new Error("GitHub item response must include number");
  if (kind === "issue" && raw.pull_request) throw new Error(`#${number} is a pull request; use --kind pr`);
  return normalizeRecord(raw, kind);
}

/** Repository label names (`complete`: every page must be present and well-formed). */
export async function listRepoLabels(
  repo: string,
  runner: Runner = ghJson,
  o: { complete?: boolean } = {},
): Promise<string[]> {
  const args = ["api", "--paginate", ...(o.complete ? ["--slurp"] : [])];
  let raw = await runner([...args, `/repos/${repo}/labels?per_page=${PAGE_SIZE}`]);
  if (!Array.isArray(raw)) throw new Error("GitHub labels response must be a JSON array");
  if (o.complete) {
    if (!raw.length || raw.some((p) => !Array.isArray(p)))
      throw new Error("Scheduled repository label pages are incomplete");
    raw = (raw as unknown[][]).flat();
    if ((raw as unknown[]).some((i) => !isObj(i) || typeof i.name !== "string" || !i.name))
      throw new Error("Scheduled repository label definitions are incomplete");
  }
  return (raw as unknown[]).filter((i): i is Record<string, any> => isObj(i) && !!i.name).map((i) => String(i.name));
}

const isPosInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;

/** Fetch complete current evidence before the scheduled planner spends a slot. */
export async function* scheduledRecords(
  repo: string,
  contract: Contract,
  runner: Runner = ghJson,
): AsyncGenerator<Record_> {
  const excluded = new Set([...contract.processing.read_reviewed, ...SCHEDULED_DECIDED_LABELS]);
  const negatives = [...excluded]
    .sort()
    .map((n) => `-label:"${n}"`)
    .join(" ");
  const query = encodeURIComponent(`repo:${repo} is:issue is:open ${negatives}`);
  const seen = new Set<number>();
  for (let page = 1; page <= 10; page++) {
    const result = await runner([
      "api",
      `/search/issues?q=${query}&sort=created&order=asc&per_page=${PAGE_SIZE}&page=${page}`,
    ]);
    if (
      !isObj(result) ||
      !Array.isArray(result.items) ||
      result.incomplete_results !== false ||
      !Number.isInteger(result.total_count) ||
      typeof result.total_count !== "number"
    )
      throw new Error("Scheduled issue search is incomplete; retry the sweep");
    for (const candidate of result.items as unknown[]) {
      const number = isObj(candidate) ? candidate.number : undefined;
      if (!isPosInt(number)) throw new Error("Scheduled issue search item has no positive number");
      if (seen.has(number) || (candidate as Record<string, any>).pull_request) continue;
      seen.add(number);
      const raw = await runner(["api", `/repos/${repo}/issues/${number}`]);
      if (
        !isObj(raw) ||
        raw.number !== number ||
        !Array.isArray(raw.labels) ||
        raw.labels.some((l: unknown) => !isObj(l) || typeof l.name !== "string" || !l.name) ||
        !Number.isInteger(raw.comments) ||
        raw.comments < 0 ||
        raw.pull_request
      )
        throw new Error(`Scheduled issue #${number} metadata is incomplete`);
      const record = normalizeRecord(raw, "issue");
      if (skipReason(record, "sweep") || record.labels.some((l) => excluded.has(l))) {
        yield record;
        continue;
      }
      const pages = await runner([
        "api",
        "--paginate",
        "--slurp",
        `/repos/${repo}/issues/${number}/comments?per_page=${PAGE_SIZE}`,
      ]);
      if (!Array.isArray(pages) || !pages.length || pages.some((p) => !Array.isArray(p)))
        throw new Error(`Scheduled issue #${number} comment history is incomplete`);
      const comments = (pages as unknown[][]).flat() as Record<string, any>[];
      if (
        comments.some(
          (c) => !isObj(c) || !Number.isInteger(c.id) || typeof c.body !== "string" || !isObj(c.user) || !c.user.login,
        ) ||
        comments.length !== raw.comments
      )
        throw new Error(`Scheduled issue #${number} comment evidence is incomplete`);
      if (new Set(comments.map((c) => c.id)).size !== comments.length)
        throw new Error(`Scheduled issue #${number} comment pages overlap; retry the sweep`);
      // Presence is an exclusion, never an interpretation of approval authority.
      record.has_scope_record = [record.body, ...comments.map((c) => c.body)].some(
        (b) => typeof b === "string" && b.includes("apm-scope:v1"),
      );
      record.context = { ...raw, comments };
      yield record;
    }
    if ((page - 1) * PAGE_SIZE + result.items.length >= result.total_count) return;
    if (result.items.length < PAGE_SIZE) throw new Error("Scheduled issue search ended early; retry the sweep");
  }
  throw new Error("Scheduled issue search exceeds GitHub's 1000-result window; narrow the queue");
}

/** Keep oldest-first records until `planBatch` is full or input ends. */
export async function accumulateForPlan(
  records: Iterable<Record_> | AsyncIterable<Record_>,
  mode: Mode | string,
  repositoryLabels: string[],
  contract: Contract,
  o: { scheduledSweep?: boolean } = {},
) {
  const chosen: Record_[] = [];
  let lastBatch: ReturnType<typeof buildBatch> | undefined;
  let lastPlan: ReturnType<typeof planBatch> | undefined;
  for await (const r of records) {
    chosen.push(r);
    lastBatch = buildBatch(chosen, mode, repositoryLabels, o);
    if (mode === "sweep") {
      lastPlan = planBatch(lastBatch, contract);
      if (lastPlan.batch_full) break;
    }
  }
  lastBatch ??= buildBatch([], mode, repositoryLabels, o);
  if (o.scheduledSweep) {
    lastPlan ??= planBatch(lastBatch, contract);
    const selected = new Set(lastPlan.selected.map((s) => s.number));
    lastBatch.contexts = chosen.filter((r) => selected.has(r.number)).map((r) => r.context);
    lastBatch.selection_counts = { scanned: chosen.length, selected: selected.size };
  }
  return lastBatch;
}

/** owner/name from GITHUB_REPOSITORY or `gh`. */
async function defaultRepo(): Promise<string> {
  const env = (process.env.GITHUB_REPOSITORY ?? "").trim();
  if (env) return env;
  const data = await ghJson(["repo", "view", "--json", "nameWithOwner"]);
  if (!isObj(data) || !data.nameWithOwner) throw new Error("Unable to resolve --repo");
  return String(data.nameWithOwner);
}

const USAGE =
  "usage: fetch_queue.ts --kind {issue,pr} --mode {sweep,label-event,dispatch} [--repo REPO] [--scheduled-sweep] [--number NUMBER] [--records-json RECORDS_JSON] [--labels-json LABELS_JSON]";

const readPayload = async (src: string) => (src === "-" ? Bun.stdin.text() : Bun.file(src).text());

/** CLI: filter records or fetch them, then print a planner batch. */
export async function main(argv: string[]): Promise<number> {
  let values: Record<string, any>;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        kind: { type: "string" },
        mode: { type: "string" },
        repo: { type: "string", default: "" },
        "scheduled-sweep": { type: "boolean" },
        number: { type: "string", multiple: true },
        "records-json": { type: "string", default: "" },
        "labels-json": { type: "string", default: "" },
        help: { type: "boolean", short: "h" },
      },
    }));
    if (values.help) {
      console.log(`${USAGE}\n\nFetch and filter triage candidates; never write GitHub or authorize work.`);
      return 0;
    }
    if (!["issue", "pr"].includes(values.kind)) throw new Error(`argument --kind: expected one of issue, pr`);
    if (!["sweep", "label-event", "dispatch"].includes(values.mode))
      throw new Error(`argument --mode: expected one of sweep, label-event, dispatch`);
    for (const n of values.number ?? [])
      if (!/^[-+]?\d+$/.test(n.trim())) throw new Error(`argument --number: invalid int value: '${n}'`);
  } catch (e) {
    console.error(`${USAGE}\nfetch_queue.ts: error: ${(e as Error).message}`);
    return 2;
  }
  const kind = values.kind as Kind;
  const mode = values.mode as Mode;
  const numbers: number[] = (values.number ?? []).map((n: string) => Number.parseInt(n, 10));
  const scheduled = !!values["scheduled-sweep"];
  const recordsJson: string = values["records-json"];
  const labelsJson: string = values["labels-json"];
  let batch: Awaited<ReturnType<typeof accumulateForPlan>>;
  try {
    if (scheduled && (kind !== "issue" || mode !== "sweep" || recordsJson || numbers.length))
      throw new Error("--scheduled-sweep requires a live issue sweep without records or numbers");
    if (mode !== "sweep" && !(numbers.length || recordsJson))
      throw new Error("Explicit requests require --number or --records-json");
    if (mode !== "sweep" && numbers.length && numbers.length !== 1)
      throw new Error("Explicit requests require exactly one --number");
    const contract = await loadContract();
    let records: Iterable<Record_> | AsyncIterable<Record_>;
    if (scheduled) records = scheduledRecords(values.repo || (await defaultRepo()), contract);
    else if (recordsJson) {
      const raw = JSON.parse(await readPayload(recordsJson));
      if (!Array.isArray(raw)) throw new Error("--records-json must be a JSON array");
      records = raw.map((i) => normalizeRecord(i, kind));
    } else if (numbers.length) records = [await getOne(kind, values.repo || (await defaultRepo()), numbers[0]!)];
    else
      records = await listPages(
        kind,
        values.repo || (await defaultRepo()),
        ghJson,
        mode === "sweep" ? [...contract.processing.read_reviewed] : [],
      );
    let repositoryLabels: string[];
    if (labelsJson) {
      const raw = JSON.parse(await readPayload(labelsJson));
      if (!Array.isArray(raw)) throw new Error("--labels-json must be a JSON array");
      repositoryLabels = raw.map(String);
    } else if (recordsJson) repositoryLabels = [contract.processing.active_write_reviewed];
    else repositoryLabels = await listRepoLabels(values.repo || (await defaultRepo()), ghJson, { complete: scheduled });
    batch = await accumulateForPlan(records, mode, repositoryLabels, contract, { scheduledSweep: scheduled });
    if (mode !== "sweep" && batch.issues.length !== 1) throw new Error("Explicit requests require exactly one issue");
  } catch (e) {
    console.error(`[x] Triage queue fetch failed: ${(e as Error).message}`);
    return 1;
  }
  console.log(pyJson(batch));
  return 0;
}

if (import.meta.main) process.exitCode = await main(Bun.argv.slice(2));
