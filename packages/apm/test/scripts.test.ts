// The autopilot and pr-description skill scripts (ported from Python): their pure logic and CLIs.
import { $ } from "bun";
import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as fq from "../packages/autopilot/autopilot-issue-triage-scheduler/.apm/skills/autopilot-issue-triage-scheduler/scripts/fetch_queue.ts";
import {
  loadContract,
  planBatch,
  pyJson,
} from "../packages/autopilot/autopilot-issue-triage-scheduler/.apm/skills/autopilot-issue-triage-scheduler/scripts/triage_state.ts";
import {
  check,
  invalidRoles,
} from "../packages/autopilot/autopilot-issue-triage-worker/scripts/check_required_agents.ts";
import * as gate from "../packages/autopilot/autopilot-pr-merge-worker/scripts/owner_touch_gate.ts";
import {
  pyRegex,
  scoreFixture,
  scoreTrigger,
} from "../packages/pr-description-skill/scripts/run_evals.ts";

const PKG = join(import.meta.dir, "../packages");
const tmp = () => mkdtempSync(join(tmpdir(), "apm-scripts-"));
const body =
  "This is a real report with plenty of words to pass every body filter";

describe("triage_state", () => {
  test("plans the marker, classification and removals; skips completed advice in sweeps", async () => {
    const contract = await loadContract();
    const plan = planBatch(
      {
        mode: "sweep",
        repository_labels: [
          "triage/recommended",
          "type/bug",
          "pillar/govern",
          "area/cli",
        ],
        issues: [
          {
            number: 1,
            author: "a",
            labels: ["triage/requested"],
            eligible: true,
            proposed_labels: ["type/bug", "area/cli", "not/allowed"],
          },
          {
            number: 2,
            author: "a",
            labels: ["triage/recommended"],
            eligible: true,
          },
          {
            number: 3,
            author: "b",
            labels: ["bug"],
            eligible: true,
            proposed_labels: ["type/bug"],
          },
          { number: 4, author: "c", labels: [], eligible: false },
        ],
      },
      contract,
    );
    expect(plan).toEqual({
      selected: [
        {
          number: 1,
          add_labels: ["area/cli", "triage/recommended", "type/bug"],
          remove_labels: ["triage/requested"],
        },
        // `bug` aliases to type/bug: the dimension is occupied
        { number: 3, add_labels: ["triage/recommended"], remove_labels: [] },
      ],
      batch_full: false,
      implementation_authorized: false,
    });
  });

  test("two per author, cap, and fail-closed errors", async () => {
    const contract = await loadContract();
    const issues = Array.from({ length: 12 }, (_, i) => ({
      number: i + 1,
      author: `u${i}`,
      labels: [],
      eligible: true,
    }));
    expect(
      planBatch(
        { mode: "sweep", repository_labels: ["triage/recommended"], issues },
        contract,
      ).batch_full,
    ).toBe(true);
    const same = Array.from({ length: 3 }, (_, i) => ({
      number: i + 1,
      author: "x",
      labels: [],
      eligible: true,
    }));
    expect(
      planBatch(
        {
          mode: "sweep",
          repository_labels: ["triage/recommended"],
          issues: same,
        },
        contract,
      ).selected,
    ).toHaveLength(2);
    expect(() =>
      planBatch({ mode: "sweep", repository_labels: [], issues: [] }, contract),
    ).toThrow("unavailable");
    expect(() =>
      planBatch(
        {
          mode: "dispatch",
          repository_labels: ["triage/recommended"],
          issues: [],
        },
        contract,
      ),
    ).toThrow("exactly one");
    expect(() =>
      planBatch({ mode: "nope", repository_labels: [], issues: [] }, contract),
    ).toThrow("mode must be");
    expect(() =>
      planBatch(
        {
          mode: "sweep",
          repository_labels: ["triage/recommended", "type/bug", "type/docs"],
          issues: [
            {
              number: 1,
              author: "a",
              labels: [],
              eligible: true,
              proposed_labels: ["type/bug", "type/docs"],
            },
          ],
        },
        contract,
      ),
    ).toThrow("Conflicting proposed type");
    expect(() =>
      planBatch(
        {
          mode: "sweep",
          scheduled_sweep: true,
          repository_labels: ["triage/recommended"],
          issues: [{ number: 1, author: "a", labels: [], eligible: true }],
        },
        contract,
      ),
    ).toThrow("scope evidence");
  });

  test("pyJson writes what Python's json.dumps(sort_keys=True) writes", () => {
    expect(pyJson({ b: [1, "é"], a: { y: true, x: null } })).toBe(
      '{"a": {"x": null, "y": true}, "b": [1, "\\u00e9"]}',
    );
    expect(pyJson({ a: [], b: {} })).toBe('{"a": [], "b": {}}');
  });
});

describe("fetch_queue", () => {
  const rec = (o: Record<string, unknown>) =>
    fq.normalizeRecord(
      {
        number: 1,
        user: { login: "a" },
        labels: [],
        state: "open",
        body,
        ...o,
      },
      "issue",
    );

  test("skip reasons", () => {
    expect(fq.skipReason(rec({}), "sweep")).toBeUndefined();
    expect(fq.skipReason(rec({ state: "closed" }), "sweep")).toBe("closed");
    expect(fq.skipReason(rec({ merged_at: "2026-01-01" }), "sweep")).toBe(
      "merged",
    );
    expect(fq.skipReason(rec({ locked: true }), "sweep")).toBe("locked");
    expect(fq.skipReason(rec({ body: "  " }), "sweep")).toBe("empty");
    expect(
      fq.skipReason(
        rec({
          body: "<!-- t -->\n### Describe\nA clear and concise description of the bug.",
        }),
        "sweep",
      ),
    ).toBe("template-only");
    expect(fq.skipReason(rec({ draft: true }), "sweep")).toBe("draft");
    expect(fq.skipReason(rec({ draft: true }), "dispatch")).toBeUndefined();
    expect(fq.skipReason(rec({ body: "a".repeat(60) }), "sweep")).toBe("spam");
    expect(
      fq.skipReason(rec({ body: "a".repeat(60) }), "dispatch"),
    ).toBeUndefined();
  });

  test("spam heuristics", () => {
    expect(
      fq.isSpamShaped(
        "see https://example.com/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      ),
    ).toBe(true);
    expect(fq.isSpamShaped("abcabcabcabcabcabcabcabcabcabcabc")).toBe(true);
    expect(fq.isSpamShaped("`only code`")).toBe(true);
    expect(fq.isSpamShaped(body)).toBe(false);
  });

  test("normalizes REST and GraphQL shapes", () => {
    expect(
      fq.normalizeRecord(
        {
          number: "7",
          author: "bot",
          labels: ["x", { name: "y" }, {}],
          state: "MERGED",
          isDraft: true,
        },
        "pr",
      ),
    ).toMatchObject({
      number: 7,
      author: "bot",
      author_type: "User",
      labels: ["x", "y"],
      state: "closed",
      merged: true,
      draft: true,
    });
  });

  test("lists through the runner, excluding labels via search, and stops when the plan is full", async () => {
    const calls: string[][] = [];
    const runner = (args: string[]) => {
      calls.push(args);
      return [
        {
          items: [
            {
              number: 1,
              user: { login: "a" },
              labels: [],
              state: "open",
              body,
            },
            {
              number: 2,
              pull_request: {},
              user: { login: "b" },
              state: "open",
              body,
            },
          ],
        },
      ];
    };
    const records = await fq.listPages("issue", "o/r", runner, [
      "triage/recommended",
    ]);
    expect(records.map((r) => r.number)).toEqual([1]);
    expect(decodeURIComponent(calls[0]!.at(-1)!)).toContain(
      '-label:"triage/recommended"',
    );
    const batch = await fq.accumulateForPlan(
      records,
      "sweep",
      ["triage/recommended"],
      await loadContract(),
    );
    expect(batch.issues).toEqual([
      { number: 1, author: "a", labels: [], eligible: true },
    ]);
  });

  test("scheduled sweep requires complete evidence and marks scope records", async () => {
    const contract = await loadContract();
    const runner = (args: string[]) => {
      const path = args.at(-1)!;
      if (path.startsWith("/search/issues"))
        return {
          items: [{ number: 5 }],
          incomplete_results: false,
          total_count: 1,
        };
      if (path.endsWith("/issues/5"))
        return {
          number: 5,
          user: { login: "a" },
          labels: [],
          comments: 1,
          state: "open",
          body,
        };
      if (path.includes("/comments"))
        return [
          [{ id: 1, body: "<!-- apm-scope:v1 -->", user: { login: "m" } }],
        ];
      throw new Error(path);
    };
    const out: fq.Record_[] = [];
    for await (const r of fq.scheduledRecords("o/r", contract, runner))
      out.push(r);
    expect(out[0]!.has_scope_record).toBe(true);
    const bad = (args: string[]) =>
      args.at(-1)!.startsWith("/search")
        ? { items: [], incomplete_results: true, total_count: 0 }
        : null;
    await expect(
      (async () => {
        for await (const _ of fq.scheduledRecords("o/r", contract, bad));
      })(),
    ).rejects.toThrow("incomplete");
  });

  test("CLI over --records-json", async () => {
    const dir = tmp();
    writeFileSync(
      join(dir, "r.json"),
      JSON.stringify([
        { number: 3, user: { login: "a" }, labels: [], state: "open", body },
      ]),
    );
    const script = join(
      PKG,
      "autopilot/autopilot-pr-triage-scheduler/.apm/skills/autopilot-pr-triage-scheduler/scripts/fetch_queue.ts",
    );
    const r =
      await $`bun ${script} --kind pr --mode sweep --records-json ${join(dir, "r.json")}`.quiet();
    expect(JSON.parse(r.stdout.toString())).toEqual({
      issues: [{ author: "a", eligible: true, labels: [], number: 3 }],
      mode: "sweep",
      repository_labels: ["triage/recommended"],
      skipped: [],
    });
    expect(
      (await $`bun ${script} --kind pr --mode dispatch`.nothrow().quiet())
        .exitCode,
    ).toBe(1);
    expect(
      (await $`bun ${script} --kind nope --mode sweep`.nothrow().quiet())
        .exitCode,
    ).toBe(2);
  });
});

describe("check_required_agents", () => {
  test("reports available and missing roles", async () => {
    const dir = tmp();
    mkdirSync(join(dir, "agents"));
    writeFileSync(join(dir, "agents/doc-writer.agent.md"), "");
    expect(
      check(join(dir, "agents"), ["doc-writer", "apm-ceo", "doc-writer"]),
    ).toEqual({
      agents_dir: join(dir, "agents"),
      available_roles: ["doc-writer"],
      missing_roles: ["apm-ceo"],
      ready: false,
    });
    expect(invalidRoles(["ok-role", "Bad_Role", "-x"])).toEqual([
      "Bad_Role",
      "-x",
    ]);
    const script = join(
      PKG,
      "autopilot/autopilot-pr-review-worker/scripts/check_required_agents.ts",
    );
    const r =
      await $`bun ${script} --agents-dir ${join(dir, "agents")} doc-writer`.quiet();
    expect(r.stdout.toString().trim()).toBe(
      `{"agents_dir": "${join(dir, "agents")}", "available_roles": ["doc-writer"], "missing_roles": [], "ready": true}`,
    );
    expect(
      (
        await $`bun ${script} --agents-dir ${join(dir, "agents")} apm-ceo`
          .nothrow()
          .quiet()
      ).exitCode,
    ).toBe(1);
  });
});

describe("owner_touch_gate", () => {
  const TABLE = `# Architecture
${gate.TABLE_START}
| Decision / fact | Canonical owner | Owner path selectors |
| --- | --- | --- |
| Auth flow | src/core | \`src/core/auth*.py\`; \`src/core/token.py\` |
| Docs | docs | \`docs/*.md\` |
${gate.TABLE_END}
`;

  test("fnmatchcase", () => {
    expect(gate.fnmatchcase("src/a/b.py", "src/*.py")).toBe(true);
    expect(gate.fnmatchcase("src/a.py", "src/?.py")).toBe(true);
    expect(gate.fnmatchcase("src/a.py", "src/[!b].py")).toBe(true);
    expect(gate.fnmatchcase("src/b.py", "src/[!b].py")).toBe(false);
    expect(gate.fnmatchcase("SRC/a.py", "src/*.py")).toBe(false);
    expect(gate.fnmatchcase("a]", "[]]a")).toBe(false);
    expect(gate.fnmatchcase("]a", "[]]a")).toBe(true);
  });

  test("parses the owner table and rejects drift", () => {
    const rows = gate.parseOwnerTable(new TextEncoder().encode(TABLE));
    expect(rows.map((r) => [r.decision, r.selectors])).toEqual([
      ["Auth flow", ["src/core/auth*.py", "src/core/token.py"]],
      ["Docs", ["docs/*.md"]],
    ]);
    expect(rows[0]!.id).toMatch(/^legacy-[0-9a-f]{64}$/);
    expect(() =>
      gate.parseOwnerTable(
        new TextEncoder().encode(TABLE.replace("Canonical owner", "Owner")),
      ),
    ).toThrow("header drifted");
    expect(() =>
      gate.parseOwnerTable(
        new TextEncoder().encode(TABLE.replace("`docs/*.md`", "`../x`")),
      ),
    ).toThrow("repository-relative");
    expect(() => gate.validateSelector("dir/")).toThrow("file-oriented");
  });

  test("strict JSON rejects duplicate fields", () => {
    expect(gate.parseStrictJson('{"a": [1, {"b": "x"}], "c": null}')).toEqual({
      a: [1, { b: "x" }],
      c: null,
    });
    expect(() => gate.parseStrictJson('{"a": 1, "a": 2}')).toThrow(
      "duplicate JSON field: a",
    );
    expect(() => gate.parseStrictJson('{"a": 1,}')).toThrow();
  });

  test("detects owner touches across a real commit pair and verifies completion evidence", async () => {
    const repo = tmp();
    const git = (...a: string[]) =>
      $`git -c user.email=a@b -c user.name=a -C ${repo} ${a}`.quiet();
    await git("init", "-q");
    for (const [p, c] of [
      [".apm/instructions/architecture.instructions.md", TABLE],
      ["src/core/auth.py", "a\n"],
      ["src/core/token.py", "t\n"],
      ["docs/x.md", "d\n"],
      ["other.txt", "o\n"],
    ] as const) {
      mkdirSync(join(repo, p, ".."), { recursive: true });
      writeFileSync(join(repo, p), c);
    }
    await git("add", "-A");
    await git("commit", "-qm", "base");
    writeFileSync(join(repo, "src/core/auth.py"), "a\nb\n");
    writeFileSync(join(repo, "other.txt"), "z\n");
    await git("commit", "-qam", "head");
    const report = gate.buildReport(repo, "HEAD~1", "HEAD");
    expect(report.changed_files).toEqual(["other.txt", "src/core/auth.py"]);
    expect(report.touched_owners).toEqual([
      {
        decision: "Auth flow",
        owner: "src/core",
        selectors: ["src/core/auth*.py", "src/core/token.py"],
        matched_files: ["src/core/auth.py"],
      },
    ]);
    const evidence = (tests: unknown[]) => ({
      status: "ready-to-merge",
      architecture_evidence: {
        version: "2",
        owner_touch_report: report,
        classification: "owner-extension",
        functional_tests: tests,
      },
    });
    const t = {
      test_id: "t1",
      outcome: "passed",
      head_sha: report.head_sha,
      command: "bun test",
      run_evidence: "ok",
      owner_decisions: ["Auth flow"],
    };
    expect(gate.verifyCompletion(evidence([t]), report)).toMatchObject({
      verified: true,
      touched_owner_count: 1,
      functional_test_ids: ["t1"],
    });
    expect(() => gate.verifyCompletion(evidence([]), report)).toThrow(
      "missing executed functional evidence",
    );
    expect(() =>
      gate.verifyCompletion(evidence([{ ...t, outcome: "failed" }]), report),
    ).toThrow("did not pass");
    expect(gate.verifyCompletion({ status: "blocked" }, report)).toEqual({
      verified: true,
      terminal_evidence_required: false,
      status: "blocked",
    });
    const script = join(
      PKG,
      "autopilot/autopilot-pr-merge-worker/scripts/owner_touch_gate.ts",
    );
    const cli =
      await $`bun ${script} detect --repo-root ${repo} --base HEAD~1 --head HEAD`.quiet();
    expect(JSON.parse(cli.stdout.toString())).toEqual(
      JSON.parse(JSON.stringify(report)),
    );
    expect(cli.stdout.toString()).toStartWith('{\n  "base_sha": ');
  });
});

describe("run_evals", () => {
  const manifest = {
    stop_list: ["commit message"],
    trigger_keywords_primary: ["pr description"],
    trigger_keywords_secondary: ["pr", "body", "write", "draft"],
  };
  test("trigger scoring", () => {
    expect(scoreTrigger("Write the PR   description", manifest)).toEqual([
      true,
      { reason: "primary_match", match: "pr description" },
    ]);
    expect(
      scoreTrigger(
        "write a commit message for this pr description",
        manifest,
      )[0],
    ).toBe(false);
    expect(scoreTrigger("draft the body of this pr", manifest)).toEqual([
      true,
      { reason: "secondary_threshold", hits: ["body", "draft", "pr"] },
    ]);
    expect(scoreTrigger("draft a body", manifest)).toEqual([
      false,
      { reason: "no_match", hits: ["body", "draft"] },
    ]);
  });
  test("content scoring and Python inline flags", () => {
    const rubric = [
      { id: "tldr", pattern: "(?im)^## TL;DR", weight: 2 },
      { id: "why", pattern: "WHY", weight: 1 },
      { id: "slop", pattern: "delve", weight: -3 },
    ];
    expect(scoreFixture("## tl;dr\nWHY delve", rubric)).toEqual({
      score: 0,
      anchors_hit: ["tldr", "why", "slop"],
      anchors_missed: [],
    });
    expect(scoreFixture("nothing", rubric)).toEqual({
      score: 0,
      anchors_hit: [],
      anchors_missed: ["tldr", "why"],
    });
    expect(pyRegex("(?s)a.b").test("a\nb")).toBe(true);
  });
  test("a missing manifest is a runner error (exit 2)", async () => {
    const script = join(PKG, "pr-description-skill/scripts/run_evals.ts");
    expect(
      (
        await $`bun ${script} --manifest ${join(tmp(), "none.json")} --no-write --quiet`
          .nothrow()
          .quiet()
      ).exitCode,
    ).toBe(2);
  });
});
