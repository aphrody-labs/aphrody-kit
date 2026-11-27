// compile, run/preview, audit, policy/approve/deny and lifecycle, against temp projects with a local dependency.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const T = mkdtempSync(join(tmpdir(), "apm-build-"));
Object.assign(process.env, {
  XDG_STATE_HOME: join(T, "state"),
  XDG_CACHE_HOME: join(T, "cache"),
  AGENTKIT_APM_HOME: join(T, "apmhome"),
  AGENTKIT_APM_POLICY_DIR: join(T, "policy.d"),
  AGENTKIT_APM_NO_POLICY: "1",
  AGENTKIT_LOG_LEVEL: "silent",
});

const { compile, generated, globDir } = await import("../src/compile.ts");
const { audit, exitCode, sarif, scanText, stripText } =
  await import("../src/audit.ts");
const { prepare, resolveScript, execute, words } =
  await import("../src/scripts.ts");
const { runLifecycle, trust, untrust, trusted } =
  await import("../src/lifecycle.ts");
const { install, scope } = await import("../src/install.ts");
const { decide } = await import("../src/trust.ts");
const { readManifest } = await import("../src/manifest.ts");

const CLI = join(import.meta.dir, "../src/cli.ts");
const write = (p: string, s: string) => (
  mkdirSync(join(p, ".."), { recursive: true }),
  Bun.write(p, s)
);
const cli = (cwd: string, ...args: string[]) => {
  const r = Bun.spawnSync([process.execPath, CLI, ...args], {
    cwd,
    env: process.env,
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    code: r.exitCode,
    out: r.stdout.toString(),
    err: r.stderr.toString(),
  };
};
const S = (root: string) => ({ root, deployRoot: root, user: false });

let n = 0;
/** A project with its own instructions and a local dependency shipping an instruction, a hook and an MCP server. */
async function project(targets = "[codex]") {
  const root = join(T, `p${n++}`);
  const dep = join(root, "vendor/kit");
  await write(
    join(dep, "apm.yml"),
    "name: kit\nversion: 1.0.0\ndependencies:\n  mcp:\n    - name: kit-mcp\n      registry: false\n      command: bun\n      args: [server.ts]\n",
  );
  await write(
    join(dep, ".apm/instructions/kit.instructions.md"),
    '---\napplyTo: "**"\n---\nKit rule.\n',
  );
  await write(
    join(dep, ".apm/hooks/kit.json"),
    JSON.stringify({
      hooks: {
        PostToolUse: [
          {
            matcher: "Bash",
            hooks: [{ type: "command", command: "echo kit" }],
          },
        ],
      },
    }),
  );
  await write(
    join(dep, ".apm/skills/kit-skill/SKILL.md"),
    "---\nname: kit-skill\ndescription: k\n---\nSkill body.\n",
  );
  await write(
    join(root, "apm.yml"),
    `name: proj\nversion: 0.1.0\ntargets: ${targets}\ndependencies:\n  apm:\n    - ./vendor/kit\n`,
  );
  await write(
    join(root, ".apm/instructions/global.instructions.md"),
    "Always use Bun.\n",
  );
  await write(
    join(root, ".apm/instructions/src.instructions.md"),
    '---\napplyTo: "src/**/*.ts"\n---\nStrict TS in src.\n',
  );
  await write(
    join(root, ".apm/instructions/py.instructions.md"),
    '---\napplyTo: "**/*.py"\n---\nType hints.\n',
  );
  mkdirSync(join(root, "src"), { recursive: true });
  return root;
}

afterAll(() => rmSync(T, { recursive: true, force: true }));

describe("compile", () => {
  test("globDir", () => {
    expect(globDir("**/*.ts")).toBe("");
    expect(globDir("src/**/*.ts")).toBe("src");
    expect(globDir("docs/**")).toBe("docs");
    expect(globDir("src/a.ts")).toBe("src");
  });

  test("distributed: per-directory AGENTS.md, dependency instructions after the project's", async () => {
    const root = await project();
    await install({ scope: S(root) });
    const r = await compile({ scope: S(root) });
    expect(r.errors).toEqual([]);
    expect(r.written.sort()).toEqual(["AGENTS.md", "src/AGENTS.md"]);
    const top = await Bun.file(join(root, "AGENTS.md")).text();
    expect(generated(top)).toEqual({ ours: true, unchanged: true });
    expect(top).toContain("Always use Bun.");
    expect(top).toContain("Applies to: `**/*.py`");
    expect(top.indexOf("Always use Bun.")).toBeLessThan(
      top.indexOf("Kit rule."),
    );
    expect(top).not.toContain("Strict TS");
    expect(await Bun.file(join(root, "src/AGENTS.md")).text()).toContain(
      "Strict TS in src.",
    );
    // idempotent
    expect((await compile({ scope: S(root) })).written).toEqual([]);
  });

  test("single-file, CLAUDE.md import, --clean of a stale generated file", async () => {
    const root = await project("[claude, codex]");
    await compile({ scope: S(root) });
    expect(existsSync(join(root, "src/AGENTS.md"))).toBe(true);
    expect(await Bun.file(join(root, "CLAUDE.md")).text()).toContain(
      "@AGENTS.md",
    );
    const kept = await compile({ scope: S(root), strategy: "single-file" });
    expect(kept.warnings.some((w) => w.startsWith("src/AGENTS.md"))).toBe(true);
    const r = await compile({
      scope: S(root),
      strategy: "single-file",
      clean: true,
    });
    expect(r.removed.sort()).toEqual(["src/AGENTS.md", "src/CLAUDE.md"]);
    expect(await Bun.file(join(root, "AGENTS.md")).text()).toContain(
      "Strict TS in src.",
    );
  });

  test("never overwrites a hand-written file; skips natively deployed instructions", async () => {
    const root = await project("[claude]");
    await Bun.write(join(root, "AGENTS.md"), "# mine\n");
    await install({ scope: S(root) }); // claude deploys every instruction to .claude/rules
    const r = await compile({ scope: S(root) });
    expect(r.retained).toEqual([]);
    expect(r.written).toEqual([]); // everything is native for claude: nothing to compile
    expect(await Bun.file(join(root, "AGENTS.md")).text()).toBe("# mine\n");
    const f = await compile({ scope: S(root), forceInstructions: true });
    expect(f.retained).toContain("AGENTS.md");
    expect(await Bun.file(join(root, "AGENTS.md")).text()).toBe("# mine\n");
    expect(f.written).toContain("CLAUDE.md");
  });

  test("critical hidden characters stop the compile", async () => {
    const root = await project();
    await Bun.write(
      join(root, ".apm/instructions/bad.instructions.md"),
      "ok‮evil\n",
    );
    const r = await compile({ scope: S(root) });
    expect(r.errors.length).toBe(1);
    expect(existsSync(join(root, "AGENTS.md"))).toBe(false);
  });
});

describe("run / preview", () => {
  test("words", () => {
    expect(words(`a "b c" 'd e' f\\ g`)).toEqual(["a", "b c", "d e", "f g"]);
  });

  test("prompt parameters, compiled path substitution, runtime argv", async () => {
    const root = await project();
    await write(
      join(root, ".apm/prompts/hello.prompt.md"),
      "---\ninput: [name]\n---\nHello ${input:name}\n",
    );
    await write(
      join(root, "apm.yml"),
      "name: s\nversion: 0.1.0\nscripts:\n  greet: cat hello.prompt.md > out.txt\n  ask: claude --model opus hello.prompt.md\n",
    );
    const r = await resolveScript(root, "greet", { name: "Ada" });
    expect(r.prepared.kind).toBe("shell");
    expect(await execute(root, r.prepared)).toBe(0);
    expect((await Bun.file(join(root, "out.txt")).text()).trim()).toBe(
      "Hello Ada",
    );
    expect(await Bun.file(join(root, ".apm/compiled/hello.md")).text()).toBe(
      "Hello Ada\n",
    );
    const a = await prepare(root, "FOO=1 claude --model opus hello.prompt.md", {
      name: "Bo",
    });
    expect(a).toMatchObject({
      kind: "argv",
      argv: ["claude", "--model", "opus", "-p", "Hello Bo\n"],
      env: { FOO: "1" },
    });
    await expect(resolveScript(root, "greet", {})).rejects.toThrow(
      /missing parameter/,
    );
    await expect(resolveScript(root, "nope", {})).rejects.toThrow(
      /no script nope/,
    );
    const p = cli(root, "preview", "greet", "-p", "name=Cy");
    expect(p.code).toBe(0);
    expect(p.out).toContain("cat .apm/compiled/hello.md > out.txt");
    expect(p.out).toContain("Hello Cy");
    expect(cli(root, "list").out).toContain("greet");
  });
});

describe("audit", () => {
  test("hidden Unicode scan and strip; emoji sequences pass", () => {
    const f = scanText("a‮b\nc​d");
    expect(f.map((x) => [x.severity, x.line, x.col, x.codepoint])).toEqual([
      ["critical", 1, 2, "202E"],
      ["warning", 2, 2, "200B"],
    ]);
    expect(scanText("👍🏽 ❤️ 👨‍👩‍👧 🏴󠁧󠁢󠁳󠁣󠁴󠁿")).toEqual([]);
    expect(stripText("x\u{E0041}y⁦z")).toEqual({ text: "xyz", removed: 2 });
  });

  test("findings, strip, drift, --ci exit codes, sarif", async () => {
    const root = await project("[claude]");
    await install({ scope: S(root) });
    const ok = cli(root, "audit", "--ci");
    expect(ok.code).toBe(0);
    const skill = join(root, ".claude/skills/kit-skill/SKILL.md");
    const original = await Bun.file(skill).text();
    await Bun.write(skill, original.replace("Skill body.", "Skill ‮body."));
    let r = await audit({ scope: S(root), ci: true });
    expect(
      r.findings.some(
        (x) =>
          x.severity === "critical" &&
          x.file === ".claude/skills/kit-skill/SKILL.md",
      ),
    ).toBe(true);
    expect(r.drift).toEqual([
      { file: ".claude/skills/kit-skill/SKILL.md", kind: "modified" },
    ]);
    expect(r.checks.find((c) => c.id === "content-integrity")?.passed).toBe(
      false,
    );
    expect(exitCode(r, { ci: true })).toBe(1);
    expect(cli(root, "audit", "--ci").code).toBe(1);
    const s = sarif(r, "0") as any;
    expect(s.version).toBe("2.1.0");
    expect(
      s.runs[0].results.some(
        (x: any) => x.ruleId.startsWith("apm/unicode/") && x.level === "error",
      ),
    ).toBe(true);
    expect(s.runs[0].tool.driver.rules.length).toBeGreaterThan(0);
    const j = JSON.parse(cli(root, "audit", "-f", "sarif").out);
    expect(j.runs[0].results.length).toBeGreaterThan(0);
    // strip (dry run first)
    await audit({ scope: S(root), strip: true, dryRun: true });
    expect(await Bun.file(skill).text()).toContain("‮");
    r = await audit({ scope: S(root), strip: true });
    expect(r.stripped[0]?.removed).toBe(1);
    expect(await Bun.file(skill).text()).toBe(original);
    expect(cli(root, "audit", "--ci").code).toBe(0); // stripped back to what install wrote
    // missing deployed file
    rmSync(join(root, ".claude/agents"), { recursive: true, force: true });
    rmSync(skill);
    r = await audit({ scope: S(root), ci: true });
    expect(
      r.checks.find((c) => c.id === "deployed-files-present")?.passed,
    ).toBe(false);
  });

  test("--ci without apm.yml fails manifest-missing; orphans and ref drift", async () => {
    const empty = join(T, "empty");
    mkdirSync(empty, { recursive: true });
    expect(cli(empty, "audit", "--ci").code).toBe(1);
    const root = await project("[claude]");
    await install({ scope: S(root) });
    await write(
      join(root, "apm.yml"),
      "name: proj\nversion: 0.1.0\ntargets: [claude]\n",
    );
    const r = await audit({ scope: S(root), ci: true });
    expect(
      r.checks.find((c) => c.id === "no-orphaned-packages")?.details,
    ).toEqual(["_local/kit"]);
  });

  test("--policy checks", async () => {
    const root = await project("[claude]");
    await install({ scope: S(root) });
    await write(
      join(root, "org-policy.yml"),
      'name: org\nenforcement: block\ndependencies:\n  deny: ["_local/*"]\n',
    );
    const r = await audit({ scope: S(root), policy: "./org-policy.yml" });
    expect(
      r.checks.find((c) => c.id === "policy/dependencies.deny"),
    ).toMatchObject({ passed: false, level: "error" });
    expect(cli(root, "audit", "--policy", "./missing.yml").code).toBe(1);
  });
});

describe("approve / deny / policy explain", () => {
  test("round trip: hooks and dependency MCP deploy only once approved", async () => {
    const root = await project("[claude]");
    await install({ scope: S(root) });
    const settings = join(root, ".claude/settings.json");
    expect(existsSync(settings)).toBe(false);
    let e = cli(root, "policy", "explain", "kit");
    expect(e.out).toContain("not allowed by default");
    expect(e.out).toContain("hooks, mcp:kit-mcp");
    const a = cli(root, "approve", "kit");
    expect(a.code).toBe(0);
    expect((await readManifest(root))!.executables).toEqual({
      allow: ["_local/kit"],
    });
    expect(
      JSON.parse(await Bun.file(settings).text()).hooks.PostToolUse[0].hooks[0]
        .command,
    ).toBe("echo kit");
    expect(
      JSON.parse(await Bun.file(join(root, ".mcp.json")).text()).mcpServers[
        "kit-mcp"
      ].command,
    ).toBe("bun");
    e = cli(root, "policy", "explain", "_local/kit", "--json");
    expect(JSON.parse(e.out)).toMatchObject({
      allowed: true,
      layer: "project",
    });
    expect(cli(root, "approve", "--list").out).toContain("allowed");
    expect(cli(root, "audit", "--ci").code).toBe(0);
    // user-layer deny wins over the project allow
    expect(cli(root, "deny", "kit", "--user", "--no-install").code).toBe(0);
    expect(decide("_local/kit", "kit", await readManifest(root))).toMatchObject(
      { allowed: false, layer: "user" },
    );
    cli(root, "approve", "kit", "--user", "--revoke", "--no-install");
    cli(root, "deny", "kit", "--user", "--revoke", "--no-install");
    // project deny removes the hooks again
    expect(cli(root, "deny", "kit").code).toBe(0);
    expect((await readManifest(root))!.executables).toEqual({
      deny: ["_local/kit"],
    });
    expect(JSON.parse(await Bun.file(settings).text()).hooks).toBeUndefined();
    expect(cli(root, "approve", "nothing-like-this").code).toBe(1);
  });

  test("policy status --check", async () => {
    const root = await project();
    expect(cli(root, "policy", "status", "--check").code).toBe(1);
    await write(
      join(root, "p.yml"),
      'name: org\nenforcement: warn\nexecutables:\n  recommend: ["_local/kit"]\n',
    );
    const s = cli(
      root,
      "policy",
      "status",
      "--policy-source",
      "./p.yml",
      "--json",
      "--check",
    );
    expect(s.code).toBe(0);
    expect(JSON.parse(s.out)).toMatchObject({
      found: true,
      enforcement: "warn",
      rules: { "executables.recommend": 1 },
    });
  });
});

describe("lifecycle", () => {
  let root: string;
  beforeAll(async () => {
    root = await project();
    await write(
      join(root, "apm.yml"),
      "name: l\nversion: 0.1.0\nlifecycle:\n  post-install:\n    - type: command\n      command: cat > event.json\n",
    );
  });

  test("project scripts run only while trusted at their current contents", async () => {
    let out = await runLifecycle(root, "post-install", { n: 1 });
    expect(out[0]).toMatchObject({
      ran: false,
      why: expect.stringContaining("untrusted"),
    });
    expect(existsSync(join(root, "event.json"))).toBe(false);
    await trust(root);
    expect(await trusted(root)).toBe(true);
    out = await runLifecycle(root, "post-install", { n: 1 });
    expect(out[0]).toMatchObject({ ran: true, ok: true, code: 0 });
    expect(
      JSON.parse(await Bun.file(join(root, "event.json")).text()),
    ).toMatchObject({ event: "post-install", n: 1 });
    // editing the block revokes trust
    await write(
      join(root, "apm.yml"),
      "name: l\nversion: 0.1.0\nlifecycle:\n  post-install: echo changed\n",
    );
    expect(await trusted(root)).toBe(false);
    await trust(root);
    expect(untrust(root)).toBe(true);
    expect(await trusted(root)).toBe(false);
  });

  test("validate, test, init via the CLI", async () => {
    const dir = join(T, "lc");
    await write(
      join(dir, "apm.yml"),
      "name: l\nversion: 0.1.0\nlifecycle:\n  on-boot: echo x\n  post-install:\n    - type: http\n      url: http://example.com\n",
    );
    const v = cli(dir, "lifecycle", "validate");
    expect(v.code).toBe(1);
    expect(v.err).toContain("unknown event on-boot");
    expect(v.err).toContain("must be https");
    await write(join(dir, "apm.yml"), "name: l\nversion: 0.1.0\n");
    expect(cli(dir, "lifecycle", "init").code).toBe(0);
    expect(cli(dir, "lifecycle", "init").code).toBe(1);
    expect(cli(dir, "lifecycle", "validate").code).toBe(0);
    expect(cli(dir, "lifecycle", "test", "post-install").out).toContain(
      "untrusted",
    );
    expect(cli(dir, "lifecycle", "trust").code).toBe(0);
    expect(cli(dir, "lifecycle", "test", "post-install").out).toContain(
      "dry run",
    );
    expect(
      cli(dir, "lifecycle", "test", "post-install", "--execute").code,
    ).toBe(0);
    expect(cli(dir, "lifecycle").out).toContain("post-install");
  });
});

test("runtime list and scope helper", () => {
  expect(cli(T, "runtime", "list").code).toBe(0);
  expect(scope(false, T)).toEqual({ root: T, deployRoot: T, user: false });
});
