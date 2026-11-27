#!/usr/bin/env bun
// ASCII-only. Run pr-description-skill evals.
//
// Two eval families are exercised:
//   * TRIGGER EVALS score the SKILL.md `description:` against should-fire and should-not-fire queries via a
//     deterministic keyword/bigram matcher that approximates dispatcher behavior without a live LLM.
//   * CONTENT EVALS score pre-recorded `with_skill` and `without_skill` fixtures against per-scenario regex rubrics;
//     the delta between the two scores is reported per scenario.
//
// Non-interactive; structured JSON on stdout, diagnostics on stderr. Exit codes: 0 = all gates met, 1 = one or more
// gates failed, 2 = runner error (manifest or fixture missing, parse error).
//
//   bun .agents/skills/pr-description-skill/scripts/run_evals.ts [--filter all|triggers|content] [--split all|train|val]
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

export const SCHEMA_VERSION = 1;
export const SKILL_DIR = resolve(import.meta.dir, "..");
export const EVALS_DIR = join(SKILL_DIR, "evals");

type Manifest = Record<string, any>;
type Check = { id: string; pattern: string; weight: number | string };

let log = (msg: string) => console.error(msg);

class RunnerError extends Error {}

async function loadJson(path: string): Promise<any> {
  if (!existsSync(path)) {
    log(`[x] missing file: ${path}`);
    throw new RunnerError(path);
  }
  try {
    return JSON.parse(await Bun.file(path).text());
  } catch (e) {
    log(`[x] invalid JSON in ${path}: ${(e as Error).message}`);
    throw new RunnerError(path);
  }
}

// ---- trigger evals ----

const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * (predicted_fire, diagnostic) for one query. Deterministic dispatcher approximation:
 * 1. lowercase + collapse whitespace; 2. any `stop_list` phrase → no fire (beats everything);
 * 3. any `trigger_keywords_primary` phrase → fire; 4. otherwise fire iff at least 3 distinct
 * `trigger_keywords_secondary` words are present and one of them is `pr` or `pull`.
 */
export function scoreTrigger(query: string, manifest: Manifest): [boolean, Record<string, unknown>] {
  const q = normalize(query);
  for (const stop of manifest.stop_list) if (q.includes(stop)) return [false, { reason: "stop_list_hit", match: stop }];
  for (const kw of manifest.trigger_keywords_primary)
    if (q.includes(kw)) return [true, { reason: "primary_match", match: kw }];
  const hits = [
    ...new Set(
      (manifest.trigger_keywords_secondary as string[]).filter((k) => new RegExp(`\\b${escape(k)}\\b`, "u").test(q)),
    ),
  ].sort();
  if (hits.some((t) => t === "pr" || t === "pull") && hits.length >= 3)
    return [true, { reason: "secondary_threshold", hits }];
  return [false, { reason: "no_match", hits }];
}

export async function runTriggerEvals(manifest: Manifest, split: string) {
  let triggers = (await loadJson(join(EVALS_DIR, manifest.triggers_manifest))).items as Record<string, any>[];
  if (split !== "all") triggers = triggers.filter((t) => t.split === split);
  const rows: Record<string, unknown>[] = [];
  let fireTotal = 0;
  let fireCorrect = 0;
  let noFireTotal = 0;
  let noFireCorrect = 0;
  for (const item of triggers) {
    const [predicted, diag] = scoreTrigger(item.query, manifest);
    const expected = item.expected === "fire";
    const passed = predicted === expected;
    rows.push({
      id: item.id,
      split: item.split,
      query: item.query,
      expected: item.expected,
      predicted: predicted ? "fire" : "no_fire",
      passed,
      diagnostic: diag,
    });
    if (expected) (fireTotal++, passed && fireCorrect++);
    else (noFireTotal++, passed && noFireCorrect++);
  }
  const fireRate = fireTotal ? fireCorrect / fireTotal : 0;
  const noFireRate = noFireTotal ? noFireCorrect / noFireTotal : 0;
  const gates = manifest.gates.triggers;
  const fireMet = fireRate >= gates.should_fire_rate_min;
  const noFireMet = noFireRate >= 1 - gates.should_not_fire_rate_max;
  return {
    split,
    should_fire_correct_rate: fireRate,
    should_not_fire_correct_rate: noFireRate,
    should_fire_gate: { min: gates.should_fire_rate_min, met: fireMet },
    should_not_fire_gate: { max_miss_rate: gates.should_not_fire_rate_max, met: noFireMet },
    rows,
    passed: fireMet && noFireMet,
  };
}

// ---- content evals ----

/** A rubric pattern written for Python `re`: a leading `(?ims)` group becomes JS flags. */
export function pyRegex(pattern: string): RegExp {
  const m = /^\(\?([aiLmsux]+)\)/.exec(pattern);
  const flags = m ? [...new Set(m[1]!.split("").filter((f) => "ims".includes(f)))].join("") : "";
  return new RegExp(m ? pattern.slice(m[0].length) : pattern, `${flags}u`);
}

export function scoreFixture(text: string, rubric: Check[]) {
  let score = 0;
  const hit: string[] = [];
  const missed: string[] = [];
  for (const check of rubric) {
    const weight = Math.trunc(Number(check.weight));
    if (pyRegex(check.pattern).test(text)) {
      score += weight;
      hit.push(check.id);
    } else if (weight >= 0) missed.push(check.id); // a penalty pattern that does not match is good: no change
  }
  return { score, anchors_hit: hit, anchors_missed: missed };
}

export async function runContentEval(scenarioPath: string) {
  const scenario = await loadJson(scenarioPath);
  const fixtures = scenario.fixtures;
  const withPath = resolve(dirname(scenarioPath), fixtures.with_skill);
  const withoutPath = resolve(dirname(scenarioPath), fixtures.without_skill);
  for (const p of [withPath, withoutPath])
    if (!existsSync(p)) {
      log(`[x] missing fixture: ${p}`);
      throw new RunnerError(p);
    }
  const withScore = scoreFixture(await Bun.file(withPath).text(), scenario.rubric);
  const withoutScore = scoreFixture(await Bun.file(withoutPath).text(), scenario.rubric);
  return {
    id: scenario.id,
    summary: scenario.summary,
    with_skill: withScore,
    without_skill: withoutScore,
    delta_score: withScore.score - withoutScore.score,
    delta_anchors: [...new Set(withScore.anchors_hit)].filter((a) => !withoutScore.anchors_hit.includes(a)).length,
  };
}

export async function runContentEvals(manifest: Manifest) {
  const deltaMin = Math.trunc(Number(manifest.gates.content.delta_min_anchors));
  const scenarios: Record<string, unknown>[] = [];
  let all = true;
  for (const rel of manifest.content_manifests) {
    const r = await runContentEval(join(EVALS_DIR, rel));
    const passed = r.delta_anchors >= deltaMin;
    if (!passed) all = false;
    scenarios.push({ ...r, passed });
  }
  return { delta_min_anchors: deltaMin, scenarios, passed: all };
}

/** Python datetime.now(timezone.utc).isoformat(): microseconds and +00:00. */
const isoUtc = (d = new Date()) =>
  `${d.toISOString().slice(0, 19)}.${String(d.getUTCMilliseconds() * 1000).padStart(6, "0")}+00:00`;

const USAGE =
  "usage: run_evals.ts [-h] [--filter {all,triggers,content}] [--split {all,train,val}] [--manifest MANIFEST] [--results-dir RESULTS_DIR] [--quiet] [--no-write]";

export async function main(argv: string[]): Promise<number> {
  let values: Record<string, any>;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        filter: { type: "string", default: "all" },
        split: { type: "string", default: "val" },
        manifest: { type: "string", default: join(EVALS_DIR, "evals.json") },
        "results-dir": { type: "string", default: join(EVALS_DIR, "results") },
        quiet: { type: "boolean" },
        "no-write": { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    }));
    if (values.help) {
      console.log(`${USAGE}\n\nRun pr-description-skill evals (triggers + content).`);
      return 0;
    }
    if (!["all", "triggers", "content"].includes(values.filter))
      throw new Error(`argument --filter: invalid choice: '${values.filter}'`);
    if (!["all", "train", "val"].includes(values.split))
      throw new Error(`argument --split: invalid choice: '${values.split}'`);
  } catch (e) {
    console.error(`${USAGE}\nrun_evals.ts: error: ${(e as Error).message}`);
    return 2;
  }
  if (values.quiet) log = () => {};
  try {
    const manifest = await loadJson(values.manifest);
    if (manifest.schema_version !== SCHEMA_VERSION)
      log(`[!] schema_version mismatch: manifest=${manifest.schema_version ?? "None"} runner=${SCHEMA_VERSION}`);
    const summary: Record<string, unknown> = {
      schema_version: SCHEMA_VERSION,
      skill: manifest.skill ?? null,
      timestamp_utc: isoUtc(),
      filter: values.filter,
      split: values.split,
    };
    let passed = true;
    if (values.filter === "all" || values.filter === "triggers") {
      log("[>] running trigger evals");
      const t = await runTriggerEvals(manifest, values.split);
      summary.triggers = t;
      if (!t.passed) passed = false;
    }
    if (values.filter === "all" || values.filter === "content") {
      log("[>] running content evals");
      const c = await runContentEvals(manifest);
      summary.content = c;
      if (!c.passed) passed = false;
    }
    summary.passed = passed;
    if (!values["no-write"]) {
      mkdirSync(values["results-dir"], { recursive: true });
      const ts = String(summary.timestamp_utc).replaceAll(":", "-").replace("+00-00", "Z");
      const out = join(values["results-dir"], `${ts}.json`);
      await Bun.write(out, `${JSON.stringify(summary, null, 2)}\n`);
      summary.result_file = relative(resolve(SKILL_DIR, "../../.."), resolve(out));
      log(`[+] wrote ${out}`);
    }
    console.log(JSON.stringify(summary, null, 2));
    return passed ? 0 : 1;
  } catch (e) {
    if (e instanceof RunnerError) return 2;
    throw e;
  }
}

if (import.meta.main) process.exitCode = await main(Bun.argv.slice(2));
