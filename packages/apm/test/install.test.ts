import { beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { install, scope } from "../src/install.ts";
import { readLock } from "../src/lockfile.ts";
import { readManifest, writeManifest, type Manifest } from "../src/manifest.ts";
import { apm, commit, repo, sandbox, skill, write } from "./fixture.ts";

let T: string;
let URL_A: string;
const read = (p: string) => Bun.file(p).text();

beforeAll(async () => {
  T = sandbox();
  // a monorepo of two packages: kit (tagged) depends on its sibling ../shared, which ships an MCP server and hooks
  URL_A = await repo(
    join(T, "upstream"),
    {
      "kit/apm.yml":
        "name: kit\nversion: 1.0.0\ndependencies:\n  apm:\n    - ../shared\n",
      "kit/.apm/skills/review/SKILL.md": skill("review"),
      "kit/.apm/skills/extra/SKILL.md": skill("extra"),
      "kit/.apm/agents/critic.agent.md":
        "---\ndescription: critic\n---\nCriticize.\n",
      "kit/.apm/prompts/ship.prompt.md":
        "---\ndescription: ship it\n---\nShip.\n",
      "kit/.apm/instructions/ts.instructions.md":
        "---\napplyTo: '**/*.ts'\n---\nUse Bun.\n",
      "shared/apm.yml":
        "name: shared\nversion: 0.2.0\ndependencies:\n  mcp:\n    - name: shared-tools\n      registry: false\n      command: bun\n      args: [tools.ts]\n",
      "shared/SKILL.md": skill("shared"),
      "shared/hooks/hooks.json": JSON.stringify({
        hooks: {
          Stop: [
            {
              hooks: [
                {
                  type: "command",
                  command: "bun ${CLAUDE_PLUGIN_ROOT}/stop.ts",
                },
              ],
            },
          ],
        },
      }),
    },
    "v1.0.0",
  );
});

async function project(
  name: string,
  m: Partial<Manifest>,
  files: Record<string, string> = {},
) {
  const root = join(T, name);
  await mkdir(root, { recursive: true });
  await write(root, files);
  await writeManifest(root, { name, version: "0.1.0", ...m });
  return root;
}

describe("install", () => {
  test("resolves a tagged git package and its in-repo sibling, deploys to every target, locks commits", async () => {
    const root = await project("p1", {
      targets: ["claude", "copilot", "codex", "cursor"],
      dependencies: { apm: [`${URL_A}/kit#v1.0.0`] },
    });
    const r = await install({ scope: scope(false, root) });
    expect(r.nodes.map((n) => [n.key, n.depth])).toEqual([
      [`file${join(T, "upstream").toLowerCase()}/kit`, 1],
      [`file${join(T, "upstream").toLowerCase()}/shared`, 2],
    ]);
    expect(r.nodes[0]!.remote!.sha).toBe(r.nodes[1]!.remote!.sha);
    for (const f of [
      ".claude/skills/review/SKILL.md",
      ".claude/skills/shared/SKILL.md",
      ".claude/agents/critic.md",
      ".claude/commands/ship.md",
      ".claude/rules/ts.md",
      ".github/skills/review/SKILL.md",
      ".github/agents/critic.agent.md",
      ".github/prompts/ship.prompt.md",
      ".github/instructions/ts.instructions.md",
      ".agents/skills/review/SKILL.md",
      ".cursor/rules/ts.mdc",
      "apm_modules/upstream/kit/apm.yml",
      "apm_modules/upstream/shared/SKILL.md",
    ])
      expect(existsSync(join(root, f))).toBe(true);
    expect(await read(join(root, ".claude/rules/ts.md"))).toContain(
      'paths:\n  - "**/*.ts"',
    );
    expect(await read(join(root, ".cursor/rules/ts.mdc"))).toContain(
      'globs: "**/*.ts"',
    );
    expect(await read(join(root, ".claude/agents/critic.md"))).toStartWith(
      "---\nname: critic\ndescription: critic\n---",
    );
    expect(await read(join(root, ".gitignore"))).toBe("apm_modules/\n");
    // the dependency's self-defined MCP server and hooks wait for approval
    expect(r.skipped.map((s) => s.what).sort()).toEqual([
      "hooks",
      "mcp shared-tools",
    ]);
    expect(existsSync(join(root, ".mcp.json"))).toBe(false);
    const lock = (await readLock(root))!;
    expect(lock.dependencies[0]!.resolved_ref).toBe("v1.0.0");
    expect(lock.dependencies[0]!.resolved_commit).toMatch(/^[0-9a-f]{40}$/);
    expect(lock.dependencies[1]!.resolved_by).toBe(lock.dependencies[0]!.key);
    expect(lock.file_hashes![".claude/skills/review/SKILL.md"]).toMatch(
      /^sha256:/,
    );
    // a second install changes nothing
    const before = await read(join(root, "apm.lock.yaml"));
    await install({ scope: scope(false, root) });
    expect(await read(join(root, "apm.lock.yaml"))).toBe(before);
  });

  test("approved executables deploy hooks and MCP; uninstall removes everything apm wrote", async () => {
    const root = await project(
      "p2",
      {
        targets: ["claude"],
        dependencies: { apm: [`${URL_A}/kit#v1.0.0`] },
        executables: { allow: ["shared"] },
      },
      {
        ".claude/settings.json": JSON.stringify({
          permissions: { allow: ["Bash"] },
        }),
      },
    );
    const r = await install({ scope: scope(false, root) });
    expect(r.skipped).toEqual([]);
    const settings = JSON.parse(
      await read(join(root, ".claude/settings.json")),
    );
    expect(settings.permissions).toEqual({ allow: ["Bash"] });
    expect(settings.hooks.Stop[0].hooks[0].command).toBe(
      "bun apm_modules/upstream/shared/stop.ts",
    );
    expect(
      JSON.parse(await read(join(root, ".mcp.json"))).mcpServers[
        "shared-tools"
      ],
    ).toEqual({
      command: "bun",
      args: ["tools.ts"],
    });
    await writeManifest(root, {
      ...(await readManifest(root))!,
      dependencies: { apm: [] },
    });
    const r2 = await install({ scope: scope(false, root) });
    expect(r2.removed.sort()).toContain(".claude/skills/review/");
    expect(existsSync(join(root, ".claude/skills/review"))).toBe(false);
    expect(existsSync(join(root, "apm_modules/upstream/kit"))).toBe(false);
    expect(JSON.parse(await read(join(root, ".claude/settings.json")))).toEqual(
      { permissions: { allow: ["Bash"] } },
    );
    expect(JSON.parse(await read(join(root, ".mcp.json"))).mcpServers).toEqual(
      {},
    );
  });

  test("locked commits are reused; update and --refresh move them; --frozen refuses drift", async () => {
    const up = join(T, "moving");
    const url = await repo(up, { "SKILL.md": skill("moving", "v1") });
    const root = await project("p3", {
      targets: ["claude"],
      dependencies: { apm: [`${url}#main`] },
    });
    const first = await install({ scope: scope(false, root) });
    await commit(up, { "SKILL.md": skill("moving", "v2") });
    const again = await install({ scope: scope(false, root) });
    expect(again.nodes[0]!.remote!.sha).toBe(first.nodes[0]!.remote!.sha);
    expect(await read(join(root, ".claude/skills/moving/SKILL.md"))).toContain(
      "v1",
    );
    const moved = await install({ scope: scope(false, root), update: true });
    expect(moved.nodes[0]!.remote!.sha).not.toBe(first.nodes[0]!.remote!.sha);
    expect(await read(join(root, ".claude/skills/moving/SKILL.md"))).toContain(
      "v2",
    );
    expect(
      await install({ scope: scope(false, root), frozen: true }).then(
        () => "ok",
      ),
    ).toBe("ok");
    await writeManifest(root, {
      ...(await readManifest(root))!,
      dependencies: { apm: [`${url}#other`] },
    });
    await expect(
      install({ scope: scope(false, root), frozen: true }),
    ).rejects.toThrow(/--frozen/);
  });

  test("never overwrites files apm did not write unless forced; local .apm content wins collisions", async () => {
    const pkg = join(T, "collide");
    await write(pkg, {
      "skills/mine/SKILL.md": skill("mine", "theirs"),
      "skills/own/SKILL.md": skill("own", "dep"),
    });
    const root = await project(
      "p4",
      { targets: ["claude"], dependencies: { apm: ["../collide"] } },
      {
        ".claude/skills/mine/SKILL.md": "hand written",
        ".apm/skills/own/SKILL.md": skill("own", "local"),
      },
    );
    const r = await install({ scope: scope(false, root) });
    expect(await read(join(root, ".claude/skills/mine/SKILL.md"))).toBe(
      "hand written",
    );
    expect(await read(join(root, ".claude/skills/own/SKILL.md"))).toContain(
      "local",
    );
    expect(r.warnings.join("\n")).toMatch(
      /mine\/: exists and apm did not write it/,
    );
    await install({ scope: scope(false, root), force: true });
    expect(await read(join(root, ".claude/skills/mine/SKILL.md"))).toContain(
      "theirs",
    );
  });

  test("skills subset and per-dependency targets", async () => {
    const root = await project("p5", {
      targets: ["claude", "copilot"],
      dependencies: {
        apm: [
          {
            git: `${URL_A}/kit`,
            ref: "v1.0.0",
            skills: ["review"],
            targets: ["claude"],
          },
        ],
      },
    });
    await install({ scope: scope(false, root) });
    expect(existsSync(join(root, ".claude/skills/review"))).toBe(true);
    expect(existsSync(join(root, ".claude/skills/extra"))).toBe(false);
    expect(existsSync(join(root, ".github/skills/review"))).toBe(false);
    // the sibling is a separate dependency: it reaches both targets
    expect(existsSync(join(root, ".github/skills/shared"))).toBe(true);
  });

  test("project MCP servers in every target's format, user entries kept", async () => {
    const mcp = [
      {
        name: "kb",
        registry: false,
        url: "https://kb.example/mcp",
        headers: { Authorization: "Bearer ${KB_TOKEN}" },
      },
      {
        name: "local",
        registry: false,
        command: "bun",
        args: ["srv.ts"],
        env: { KEY: "<KEY>" },
      },
    ] as Manifest["dependencies"] extends infer D
      ? D extends { mcp?: infer M }
        ? M
        : never
      : never;
    const root = await project(
      "p6",
      {
        targets: ["claude", "codex", "cursor", "opencode", "copilot"],
        dependencies: { mcp },
      },
      {
        ".cursor/mcp.json": JSON.stringify({
          mcpServers: { kb: { url: "mine" } },
        }),
        ".codex/config.toml":
          'model = "o3"\n\n[mcp_servers.other]\ncommand = "x"\n',
      },
    );
    const r = await install({ scope: scope(false, root) });
    const claude = JSON.parse(await read(join(root, ".mcp.json"))).mcpServers;
    expect(claude.kb).toEqual({
      type: "http",
      url: "https://kb.example/mcp",
      headers: { Authorization: "Bearer ${KB_TOKEN}" },
    });
    expect(claude.local).toEqual({
      command: "bun",
      args: ["srv.ts"],
      env: { KEY: "${KEY}" },
    });
    expect(
      JSON.parse(await read(join(root, ".cursor/mcp.json"))).mcpServers.kb,
    ).toEqual({ url: "mine" });
    expect(r.warnings.join("\n")).toMatch(
      /server kb exists and apm did not write it/,
    );
    const codex = Bun.TOML.parse(
      await read(join(root, ".codex/config.toml")),
    ) as Record<string, any>;
    expect(codex.model).toBe("o3");
    expect(codex.mcp_servers.other).toEqual({ command: "x" });
    expect(codex.mcp_servers.local).toEqual({
      command: "bun",
      args: ["srv.ts"],
      env: { KEY: "${KEY}" },
    });
    expect(
      JSON.parse(await read(join(root, "opencode.json"))).mcp.local,
    ).toEqual({
      type: "local",
      command: ["bun", "srv.ts"],
      environment: { KEY: "${KEY}" },
    });
    expect(
      JSON.parse(await read(join(root, ".vscode/mcp.json"))).servers.local.type,
    ).toBe("stdio");
    // dropping a server removes only it
    await writeManifest(root, {
      ...(await readManifest(root))!,
      dependencies: { mcp: [mcp![0]!] },
    });
    await install({ scope: scope(false, root) });
    expect(
      Object.keys(JSON.parse(await read(join(root, ".mcp.json"))).mcpServers),
    ).toEqual(["kb"]);
    const codex2 = Bun.TOML.parse(
      await read(join(root, ".codex/config.toml")),
    ) as Record<string, any>;
    expect(Object.keys(codex2.mcp_servers).sort()).toEqual(["kb", "other"]);
  });

  test("user scope installs under APM_HOME and deploys under the home directory", async () => {
    const s = scope(true);
    await mkdir(s.root, { recursive: true });
    await writeManifest(s.root, {
      name: "user",
      version: "0.1.0",
      targets: ["claude"],
      dependencies: { apm: [`${URL_A}/kit#v1.0.0`] },
      executables: { allow: ["*"] },
    });
    await install({ scope: s });
    expect(
      existsSync(join(s.deployRoot, ".claude/skills/review/SKILL.md")),
    ).toBe(true);
    expect(existsSync(join(s.root, "apm_modules/upstream/kit"))).toBe(true);
    expect(
      JSON.parse(await read(join(s.deployRoot, ".claude.json"))).mcpServers[
        "shared-tools"
      ].command,
    ).toBe("bun");
    expect(
      JSON.parse(await read(join(s.deployRoot, ".claude/settings.json"))).hooks
        .Stop[0].hooks[0].command,
    ).toBe(`bun ${join(s.root, "apm_modules/upstream/shared")}/stop.ts`);
  });
});

describe("cli", () => {
  test("install PKG writes apm.yml; deps, why, find, view --file, export-patch, lock export, uninstall, prune", async () => {
    const root = join(T, "cli");
    await mkdir(join(root, ".claude"), { recursive: true });
    let r = await apm(root, "install", `${URL_A}/kit#v1.0.0`, "--skill", "*");
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("Installed 2 package(s)");
    const m = (await readManifest(root))!;
    expect(m.dependencies!.apm).toEqual([
      {
        git: `file://${join(T, "upstream")}`,
        path: "kit",
        ref: "v1.0.0",
        skills: ["*"],
      },
    ]);
    r = await apm(root, "install", `${URL_A}/kit#v1.0.0`, "--skill", "*");
    expect(r.stdout).toContain("already in apm.yml");
    r = await apm(root, "deps", "list");
    expect(r.stdout).toMatch(/upstream\/kit\s+v1\.0\.0\s+[0-9a-f]{7}\s+direct/);
    r = await apm(root, "deps", "why", "shared");
    expect(r.stdout.trim()).toMatch(/kit → .*shared$/);
    r = await apm(root, "find", ".claude/skills/review/SKILL.md");
    expect(r.stdout).toContain("upstream/kit v1.0.0@");
    await Bun.write(
      join(root, ".claude/skills/review/SKILL.md"),
      skill("review", "edited"),
    );
    r = await apm(root, "view", "--file", ".claude/skills/review/SKILL.md");
    expect(r.stdout).toContain("modified");
    r = await apm(root, "export-patch", "--dry-run");
    expect(r.stdout).toContain("+edited");
    expect(r.stdout).toContain("--- a/kit/.apm/skills/review/SKILL.md");
    r = await apm(root, "lock", "export", "-f", "spdx");
    expect(JSON.parse(r.stdout).packages.length).toBe(2);
    await mkdir(join(root, "apm_modules/stray/pkg"), { recursive: true });
    r = await apm(root, "prune");
    expect(r.stdout).toContain("removed apm_modules/stray");
    r = await apm(root, "uninstall", `${URL_A}/kit`);
    expect(r.code).toBe(0);
    expect(existsSync(join(root, ".claude/skills/review"))).toBe(false);
    expect((await readManifest(root))!.dependencies!.apm).toEqual([]);
    r = await apm(root, "uninstall", "nope/nope");
    expect(r.code).toBe(1);
  });

  test("help and usage errors", async () => {
    let r = await apm(T, "--help");
    expect(r.stdout).toContain("install");
    r = await apm(T, "install", "--bogus");
    expect(r.code).toBe(2);
    r = await apm(T, "deps", "nope");
    expect(r.code).toBe(2);
    r = await apm(T, "--version");
    expect(r.stdout).toMatch(/^agentkit apm \d/);
  });
});
