import { beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import {
  addDep,
  manifestTargets,
  removeDeps,
  stringify,
  validate,
  deps,
  type Manifest,
} from "../src/manifest.ts";
import { display, installDir, key, parseDep } from "../src/ref.ts";
import { get, setting, set, unset, flag, setFlag } from "../src/store.ts";
import { detect, parseTargets, resolveTargets } from "../src/targets.ts";
import { discover, frontmatter, files } from "../src/primitives.ts";
import { sandbox, write } from "./fixture.ts";

let T: string;
beforeAll(() => {
  T = sandbox();
});

describe("dependency references", () => {
  test.each([
    [
      "microsoft/apm-sample-package",
      "microsoft/apm-sample-package",
      "microsoft/apm-sample-package",
      undefined,
    ],
    [
      "microsoft/apm-sample-package#v1.0.0",
      "microsoft/apm-sample-package",
      "microsoft/apm-sample-package",
      "v1.0.0",
    ],
    [
      "acme/repo/skills/review#main",
      "acme/repo/skills/review",
      "acme/repo/skills/review",
      "main",
    ],
    ["https://github.com/acme/repo.git", "acme/repo", "acme/repo", undefined],
    [
      "git@github.com:acme/repo.git#abc1234",
      "acme/repo",
      "acme/repo",
      "abc1234",
    ],
    [
      "gitlab.com/group/sub/repo",
      "gitlab.com/group/sub/repo",
      "group/sub/repo",
      undefined,
    ],
    [
      "ssh://git@bitbucket.example.com:7999/project/repo.git#v1",
      "bitbucket.example.com/project/repo",
      "project/repo",
      "v1",
    ],
    [
      "dev.azure.com/org/project/_git/repo",
      "dev.azure.com/org/project/_git/repo",
      "org/project/_git/repo",
      undefined,
    ],
  ])("%s", (spec, k, dir, ref) => {
    const d = parseDep(spec);
    expect(d.kind).toBe("git");
    expect(key(d)).toBe(k);
    expect(installDir(d)).toBe(dir);
    expect(d.ref).toBe(ref);
  });

  test("clone URLs", () => {
    expect(parseDep("acme/repo").url).toBe("https://github.com/acme/repo.git");
    expect(parseDep("gitlab.com/g/r").url).toBe("https://gitlab.com/g/r.git");
    expect(parseDep("file:///srv/mirror/x.git#v2").url).toBe(
      "file:///srv/mirror/x.git",
    );
    expect(parseDep("git@host.example:g/r.git").url).toBe(
      "git@host.example:g/r.git",
    );
    expect(installDir(parseDep("acme/repo/skills/a.prompt.md"))).toBe(
      "acme/repo/a",
    );
  });

  test("long runs of '/', '#' and '.' parse in linear time", () => {
    const n = 200_000;
    const t = performance.now();
    parseDep(`file:///srv/x${"/".repeat(n)}y`);
    parseDep(`git@h:g/r${"#".repeat(n)}`);
    installDir(parseDep(`acme/repo/${".".repeat(n)}.md`));
    expect(performance.now() - t).toBeLessThan(2000);
  });

  test("local paths anchor at the declaring package", () => {
    const d = parseDep("../sibling", "/work/pkgs/a");
    expect(d.kind).toBe("local");
    expect(d.abs).toBe("/work/pkgs/sibling");
    expect(key(d)).toBe("_local/sibling");
    expect(parseDep(".\\win\\pkg", "/w").abs).toBe("/w/win/pkg");
  });

  test("marketplace and object forms", () => {
    const m = parseDep("review-kit@acme#v1");
    expect([m.kind, m.name, m.marketplace, m.ref]).toEqual([
      "marketplace",
      "review-kit",
      "acme",
      "v1",
    ]);
    const o = parseDep({
      git: "https://gitlab.com/acme/repo.git",
      path: "instructions/security",
      ref: "v2.0",
      alias: "acme-sec",
    });
    expect([o.path, o.ref, installDir(o)]).toEqual([
      "instructions/security",
      "v2.0",
      "acme-sec",
    ]);
    expect(() => parseDep({ git: "a/b", version: "1" })).toThrow(/use ref/);
    expect(() => parseDep({ git: "a/b", bogus: 1 })).toThrow(/unknown field/);
    expect(parseDep({ git: "a/b", "x-note": 1 }).repo).toBe("a/b");
    expect(() => parseDep({ git: "a/b", path: "x", marketplace: "m" })).toThrow(
      /exactly one/,
    );
    expect(() => parseDep({ path: "./x", skills: ["*", "y"] })).toThrow(
      /alone/,
    );
    expect(() => parseDep({ path: "./x", alias: ".." })).toThrow(/alias/);
  });

  test("display round-trips the shorthand", () => {
    for (const s of [
      "acme/repo#v1",
      "acme/repo/sub/dir",
      "gitlab.com/g/s/r#main",
      "./local",
      "kit@market",
    ])
      expect(display(parseDep(s))).toBe(s);
  });

  test("a single primitive file is a virtual package named after the file", () => {
    const d = parseDep("acme/repo/agents/review.agent.md");
    expect(d.path).toBe("agents/review.agent.md");
    expect(installDir(d)).toBe("acme/repo/review");
  });
});

describe("manifest", () => {
  test("validates required fields, types and targets", () => {
    expect(() => validate({ version: "1" })).toThrow(/name/);
    expect(() => validate({ name: "x" })).toThrow(/version/);
    expect(() => validate({ name: "x", version: 1, type: "bogus" })).toThrow(
      /type/,
    );
    expect(validate({ name: "x", version: 1 }).version).toBe("1");
    expect(manifestTargets({ targets: ["claude", "copilot"] })).toEqual([
      "claude",
      "copilot",
    ]);
    expect(manifestTargets({ target: "opencode,claude" })).toEqual([
      "opencode",
      "claude",
    ]);
    expect(() => manifestTargets({ target: "bogus" })).toThrow(
      /unknown target/,
    );
    expect(() => manifestTargets({ target: [] })).toThrow(/empty/);
    expect(() => manifestTargets({ target: ["all", "claude"] })).toThrow(
      /alone/,
    );
    expect(manifestTargets({ target: "all" })!.length).toBe(6);
    expect(manifestTargets({})).toBeUndefined();
  });

  test("add, replace and remove declarations", () => {
    const m: Manifest = { name: "p", version: "0.1.0" };
    expect(addDep(m, parseDep("acme/repo#v1"))).toBe(true);
    expect(addDep(m, parseDep("acme/repo#v1"))).toBe(false);
    expect(addDep(m, parseDep("acme/repo#v2"))).toBe(true);
    expect(m.dependencies!.apm).toEqual(["acme/repo#v2"]);
    addDep(m, parseDep("./tools"), true);
    expect(deps(m, "/w").map(key)).toEqual(["acme/repo", "_local/tools"]);
    expect(deps(m, "/w", { prod: true }).map(key)).toEqual(["acme/repo"]);
    expect(removeDeps(m, "/w", (d) => key(d) === "acme/repo").length).toBe(1);
    expect(m.dependencies!.apm).toEqual([]);
  });

  test("stringify keeps canonical order and unknown keys", () => {
    const text = stringify({
      dependencies: { apm: ["a/b"] },
      "x-extra": 1,
      version: "1",
      name: "n",
    } as unknown as Manifest);
    expect(text.indexOf("name:")).toBeLessThan(text.indexOf("version:"));
    expect(text.indexOf("dependencies:")).toBeLessThan(text.indexOf("x-extra"));
    expect(Bun.YAML.parse(text)).toEqual({
      name: "n",
      version: "1",
      dependencies: { apm: ["a/b"] },
      "x-extra": 1,
    });
  });
});

describe("targets", () => {
  test("detection, explicit lists and precedence", async () => {
    const root = join(T, "targets");
    await write(root, {
      ".claude/settings.json": "{}",
      ".cursor/rules/a.mdc": "",
      "GEMINI.md": "",
    });
    expect(detect(root)).toEqual(["claude", "cursor", "gemini"]);
    expect(parseTargets("claude, copilot")).toEqual(["claude", "copilot"]);
    expect(() => parseTargets("nope")).toThrow(/unknown target/);
    expect(
      resolveTargets({
        cli: ["codex"],
        manifest: ["claude"],
        root,
        fallback: "claude",
      }),
    ).toEqual({
      targets: ["codex"],
      source: "cli",
    });
    expect(
      resolveTargets({ manifest: ["copilot"], root, fallback: "claude" })
        .source,
    ).toBe("manifest");
    expect(resolveTargets({ root, fallback: "claude" }).source).toBe(
      "detected",
    );
    expect(
      resolveTargets({ root: join(T, "empty"), fallback: "opencode" }),
    ).toEqual({
      targets: ["opencode"],
      source: "default",
    });
  });
});

describe("settings", () => {
  test("default < config set < env", () => {
    expect(setting("target")).toEqual({ value: "claude", from: "default" });
    set("target", "copilot");
    expect(setting("target")).toEqual({ value: "copilot", from: "config set" });
    process.env.AGENTKIT_APM_TARGET = "codex";
    expect(setting("target")).toEqual({ value: "codex", from: "env" });
    delete process.env.AGENTKIT_APM_TARGET;
    expect(unset("target")).toBe(true);
    expect(get("target")).toBe("claude");
  });

  test("experimental flags", () => {
    expect(flag("registries")).toBe(false);
    setFlag("registries", true);
    expect(flag("registries")).toBe(true);
    setFlag("registries", undefined);
    expect(flag("registries")).toBe(false);
  });
});

describe("primitives", () => {
  test("frontmatter", () => {
    expect(frontmatter("---\na: 1\n---\nbody")).toEqual({
      meta: { a: 1 },
      body: "body",
    });
    expect(frontmatter("no front")).toEqual({ meta: {}, body: "no front" });
    expect(frontmatter("---\n: [\n---\nx").meta).toEqual({});
  });

  test("APM layout, skill package and plugin layout", async () => {
    const root = join(T, "prims");
    await write(root, {
      "apm.yml": "name: p\nversion: 1.0.0\n",
      "SKILL.md": "---\nname: root-skill\n---\nRoot",
      "assets/a.md": "asset",
      ".apm/skills/inner/SKILL.md": "---\nname: inner\n---\n",
      ".apm/agents/rev.agent.md": "---\ndescription: r\n---\n",
      ".apm/prompts/go.prompt.md": "Go",
      ".apm/instructions/ts.instructions.md": "---\napplyTo: '**/*.ts'\n---\n",
      ".apm/hooks/h.json": "{}",
      "skills/collected/SKILL.md": "---\nname: collected\n---\n",
      "commands/cmd.md": "c",
    });
    const p = await discover(root);
    expect(p.map((x) => `${x.kind}:${x.name}`).sort()).toEqual([
      "agent:rev",
      "command:cmd",
      "hook:h",
      "instruction:ts",
      "prompt:go",
      "skill:collected",
      "skill:inner",
      "skill:root-skill",
    ]);
    const rootSkill = p.find((x) => x.name === "root-skill")!;
    expect(await files(rootSkill)).toEqual(["SKILL.md", "assets/a.md"]);
    expect((await discover(root, { apmOnly: true })).length).toBe(5);
  });
});
