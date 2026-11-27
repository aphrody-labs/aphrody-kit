// Marketplaces, authoring, pack/bundles, publish, plugin init and the generated reference, against temp dirs and
// local file:// git repositories (no network).
import { $ } from "bun";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const T = mkdtempSync(join(tmpdir(), "apm-market-"));
Object.assign(process.env, {
  XDG_STATE_HOME: join(T, "state"),
  XDG_CACHE_HOME: join(T, "cache"),
  AGENTKIT_CONFIG_DIR: join(T, "config"),
  AGENTKIT_APM_NO_POLICY: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
});

const mkt = await import("../src/marketplace.ts");
const {
  buildCatalog,
  render,
  resolvePackage,
  validateBlock,
  versionsIn,
  tagRegex,
  migrate,
} = await import("../src/authoring.ts");
const { pack, bundleDep, publish, unpack } = await import("../src/pack.ts");
const { discover } = await import("../src/primitives.ts");
const { main, APM } = await import("../src/cli.ts");
const { reference, walk } = await import("../src/docs.ts");
const { refs } = await import("../src/git.ts");
const { parseDep } = await import("../src/ref.ts");
const { auditMarketplace } = await import("../src/commands/market.ts");

const write = (path: string, text: string) => Bun.write(path, text);
const PLUGIN = join(T, "plugin-repo");
const MARKET = join(T, "market");

/** Run `agentkit apm …` in `cwd`; stdout and the exit code. */
async function apm(cwd: string, ...argv: string[]) {
  const prev = process.cwd();
  const chunks: string[] = [];
  const orig = process.stdout.write.bind(process.stdout);
  process.chdir(cwd);
  process.stdout.write = ((s: string) => (
    chunks.push(String(s)),
    true
  )) as typeof process.stdout.write;
  try {
    const code = await main(argv);
    return { code, out: chunks.join("") };
  } finally {
    process.stdout.write = orig;
    process.chdir(prev);
  }
}

beforeAll(async () => {
  // a plugin repository with three releases
  await write(
    join(PLUGIN, ".claude-plugin/plugin.json"),
    JSON.stringify({ name: "tool" }),
  );
  await write(
    join(PLUGIN, "skills/tool/SKILL.md"),
    "---\nname: tool\ndescription: a tool\n---\nv1\n",
  );
  await $`git init -q -b main && git add -A && git commit -qm v1 && git tag v1.0.0`.cwd(
    PLUGIN,
  );
  await write(
    join(PLUGIN, "skills/tool/SKILL.md"),
    "---\nname: tool\ndescription: a tool\n---\nv1.1\n",
  );
  await $`git commit -qam v1.1 && git tag v1.1.0`.cwd(PLUGIN);
  await write(
    join(PLUGIN, "skills/tool/SKILL.md"),
    "---\nname: tool\ndescription: a tool\n---\nv2\n",
  );
  await $`git commit -qam v2 && git tag v2.0.0 && git tag tool-v2.0.0`.cwd(
    PLUGIN,
  );
  // a local marketplace: one relative plugin, one remote
  await write(
    join(MARKET, "plugins/local-one/skills/one/SKILL.md"),
    "---\nname: one\ndescription: one\n---\n",
  );
  await write(
    join(MARKET, ".claude-plugin/marketplace.json"),
    JSON.stringify({
      name: "acme",
      owner: { name: "Acme" },
      plugins: [
        {
          name: "local-one",
          source: "./plugins/local-one",
          description: "a local plugin",
        },
        {
          name: "tool",
          source: { source: "url", url: `file://${PLUGIN}`, ref: "v1.0.0" },
          description: "the tool",
          keywords: ["cli"],
        },
      ],
    }),
  );
});
afterAll(() => rm(T, { recursive: true, force: true }));

describe("marketplace (consumer)", () => {
  test("add, list, browse, search", async () => {
    const r = await mkt.add(MARKET);
    expect(r.name).toBe("acme");
    expect(r.warnings).toEqual([]);
    expect(mkt.list().map((m) => m.name)).toEqual(["acme"]);
    expect((await mkt.catalog("acme")).plugins.map((p) => p.name)).toEqual([
      "local-one",
      "tool",
    ]);
    expect(
      (await mkt.searchPlugins("cli")).map((p) => `${p.name}@${p.marketplace}`),
    ).toEqual(["tool@acme"]);
    const browse = await apm(T, "marketplace", "browse", "acme");
    expect(browse.out).toContain("local-one@acme");
    expect(browse.out).toContain("tool@acme");
  });

  test("resolvePlugin: relative sources resolve in the marketplace, remote ones to git", async () => {
    const local = await mkt.resolvePlugin(parseDep("local-one@acme"));
    expect(local.kind).toBe("local");
    expect(local.abs).toBe(join(MARKET, "plugins/local-one"));
    expect(local.alias).toBe("local-one");
    const remote = await mkt.resolvePlugin(parseDep("tool@acme"));
    expect(remote.kind).toBe("git");
    expect(remote.ref).toBe("v1.0.0");
    expect((await mkt.resolvePlugin(parseDep("tool@acme#v2.0.0"))).ref).toBe(
      "v2.0.0",
    );
    await expect(mkt.resolvePlugin(parseDep("nope@acme"))).rejects.toThrow(
      /no such plugin/,
    );
  });

  test("validate and audit", async () => {
    expect(
      mkt.problems({
        name: "x",
        plugins: [
          { name: "a", source: "./a" },
          { name: "a", source: "./b" },
        ],
      }),
    ).toEqual(["plugins[1].name: duplicate a"]);
    const f = await auditMarketplace("acme");
    expect(
      f.some((x) => x.plugin === "tool" && /not pinned/.test(x.message)),
    ).toBe(true);
    expect(
      (await apm(T, "marketplace", "audit", "acme", "--strict")).code,
    ).toBe(1);
  });

  test("update keeps the last catalog when the source breaks; remove", async () => {
    const gone = join(T, "gone-market");
    await write(
      join(gone, "marketplace.json"),
      JSON.stringify({
        name: "gone",
        owner: { name: "G" },
        plugins: [{ name: "g", source: "./g" }],
      }),
    );
    await mkt.add(gone);
    await rm(gone, { recursive: true });
    const r = await mkt.update();
    expect(r.find((x) => x.name === "acme")!.ok).toBe(true);
    expect(r.find((x) => x.name === "gone")!.ok).toBe(false);
    expect((await mkt.catalog("gone")).plugins.map((p) => p.name)).toEqual([
      "g",
    ]);
    expect((await apm(T, "marketplace", "update", "gone")).code).toBe(1);
    mkt.remove("gone");
    expect(mkt.remove("acme")).toBe(true);
    expect(mkt.list()).toEqual([]);
  });

  test("a local apm.yml is a live catalog", async () => {
    const dir = join(T, "live");
    await write(
      join(dir, "apm.yml"),
      `name: live\nversion: 1.0.0\nmarketplace:\n  owner:\n    name: Me\n  packages:\n    - name: p1\n      source: ./p1\n`,
    );
    await mkdir(join(dir, "p1"), { recursive: true });
    await mkt.add(join(dir, "apm.yml"), { name: "live" });
    expect((await mkt.catalog("live")).plugins.map((p) => p.name)).toEqual([
      "p1",
    ]);
    await write(
      join(dir, "apm.yml"),
      `name: live\nversion: 1.0.0\nmarketplace:\n  owner:\n    name: Me\n  packages:\n    - name: p1\n      source: ./p1\n    - name: p2\n      source: ./p2\n`,
    );
    expect((await mkt.catalog("live")).plugins.map((p) => p.name)).toEqual([
      "p1",
      "p2",
    ]);
    expect((await mkt.resolvePlugin(parseDep("p2@live"))).abs).toBe(
      join(dir, "p2"),
    );
    mkt.remove("live");
  });
});

describe("authoring", () => {
  const m = () => ({
    name: "cat",
    version: "1.0.0",
    description: "d",
    marketplace: {
      owner: { name: "Acme", url: "https://acme.example" },
      metadata: { homepage: "https://acme.example" },
      packages: [
        {
          name: "local-tool",
          source: "./plugins/local-tool",
          description: "local",
        },
        {
          name: "tool",
          source: `file://${PLUGIN}`,
          version: "^1.0.0",
          description: "range",
        },
        { name: "pinned", source: `file://${PLUGIN}`, ref: "v2.0.0" },
      ],
    },
  });

  test("tag patterns", () => {
    expect(tagRegex("{name}-v{version}", "tool").exec("tool-v2.0.0")?.[1]).toBe(
      "2.0.0",
    );
    expect(tagRegex("v{version}", "tool").exec("tool-v2.0.0")).toBeNull();
  });

  test("version ranges pick the best tag; refs pin commits; authoring keys are stripped", async () => {
    const { catalog, errors } = await buildCatalog(m());
    expect(errors).toEqual([]);
    const [local, tool, pinned] = catalog.plugins;
    expect(local).toEqual({
      name: "local-tool",
      description: "local",
      source: "./plugins/local-tool",
    });
    expect(tool!.version).toBe("1.1.0");
    expect(tool!.source).toMatchObject({
      source: "url",
      url: `file://${PLUGIN}`,
      ref: "v1.1.0",
    });
    expect((tool!.source as { sha: string }).sha).toMatch(/^[0-9a-f]{40}$/);
    expect(pinned!.source).toMatchObject({ ref: "v2.0.0" });
    expect(catalog.metadata).toEqual({ homepage: "https://acme.example" });
    expect(JSON.parse(await render(m()))).toMatchObject({
      name: "cat",
      owner: { name: "Acme" },
    });
  });

  test("schema errors", () => {
    expect(
      validateBlock({
        owner: {},
        packages: [
          { name: "x", source: "o/r" },
          { name: "y", source: "./y", bogus: 1 },
        ],
      }),
    ).toEqual([
      "marketplace.owner.name: required",
      "marketplace.packages[0]: a remote package needs version or ref",
      "marketplace.packages[1].bogus: unknown key",
    ]);
  });

  test("outdated data: versions newest first, ranges against them", async () => {
    const all = await refs(parseDep(`file://${PLUGIN}`));
    expect(versionsIn(all, "tool", "v{version}").map((v) => v.tag)).toEqual([
      "v2.0.0",
      "v1.1.0",
      "v1.0.0",
    ]);
    expect(
      (
        await resolvePackage(
          { name: "tool", source: `file://${PLUGIN}`, version: "~1.0.0" },
          m().marketplace,
        )
      ).ref,
    ).toBe("v1.0.0");
  });

  test("pack --marketplace-only, check, outdated, migrate", async () => {
    const dir = join(T, "author");
    await mkdir(join(dir, "plugins/local-tool"), { recursive: true });
    await write(join(dir, "apm.yml"), Bun.YAML.stringify(m(), null, 2));
    const r = await pack(dir, { marketplaceOnly: true });
    expect(r.marketplace).toEqual([".claude-plugin/marketplace.json"]);
    expect(
      (await Bun.file(join(dir, ".claude-plugin/marketplace.json")).json())
        .plugins,
    ).toHaveLength(3);
    expect((await apm(dir, "marketplace", "check")).code).toBe(0);
    const out = (await apm(dir, "marketplace", "outdated")).out;
    expect(out).toContain("newer outside range");
    // migrate a legacy marketplace.yml
    const legacy = join(T, "legacy");
    await write(join(legacy, "apm.yml"), "name: legacy\nversion: 1.0.0\n");
    await write(
      join(legacy, "marketplace.yml"),
      "owner:\n  name: Old\nplugins:\n  - name: a\n    source: ./a\n",
    );
    expect(
      (await migrate(legacy, { name: "legacy", version: "1.0.0" })).marketplace
        ?.packages?.[0]?.name,
    ).toBe("a");
    expect((await apm(legacy, "marketplace", "migrate", "--yes")).code).toBe(0);
    expect(existsSync(join(legacy, "marketplace.yml"))).toBe(false);
    expect(
      Bun.YAML.parse(await Bun.file(join(legacy, "apm.yml")).text()),
    ).toMatchObject({
      marketplace: { owner: { name: "Old" } },
    });
  });

  test("marketplace init and package add/set/remove", async () => {
    const dir = join(T, "edit");
    await mkdir(join(dir, "plugins/x"), { recursive: true });
    expect((await apm(dir, "marketplace", "init", "--owner", "Me")).code).toBe(
      0,
    );
    expect(
      (await apm(dir, "marketplace", "package", "add", "./plugins/x")).code,
    ).toBe(0);
    expect(
      (
        await apm(
          dir,
          "marketplace",
          "package",
          "add",
          `file://${PLUGIN}`,
          "--name",
          "tool",
          "--version",
          "^2.0.0",
        )
      ).code,
    ).toBe(0);
    expect(
      (await apm(dir, "marketplace", "package", "set", "tool", "--ref", "main"))
        .code,
    ).toBe(0);
    const y = Bun.YAML.parse(await Bun.file(join(dir, "apm.yml")).text()) as {
      marketplace: {
        packages: { name: string; ref?: string; version?: string }[];
      };
    };
    const tool = y.marketplace.packages.find((p) => p.name === "tool")!;
    expect(tool.ref).toMatch(/^[0-9a-f]{40}$/); // the branch pinned to its commit
    expect(tool.version).toBeUndefined();
    expect((await apm(dir, "marketplace", "package", "remove", "x")).code).toBe(
      0,
    );
    expect(
      (
        Bun.YAML.parse(await Bun.file(join(dir, "apm.yml")).text()) as typeof y
      ).marketplace.packages.map((p) => p.name),
    ).toEqual(["tool"]);
  });
});

describe("pack and bundles", () => {
  const proj = join(T, "proj");
  beforeAll(async () => {
    await write(
      join(proj, "apm.yml"),
      "name: kit\nversion: 0.2.0\ndescription: a kit\nauthor: Me\ndependencies:\n  mcp:\n    - name: echo\n      registry: false\n      command: bun\n      args: [echo.ts]\n",
    );
    await write(
      join(proj, ".apm/skills/s1/SKILL.md"),
      "---\nname: s1\ndescription: skill one\n---\nS1\n",
    );
    await write(join(proj, ".apm/skills/s1/ref.md"), "ref\n");
    await write(
      join(proj, ".apm/agents/rev.agent.md"),
      "---\ndescription: reviews\n---\nReview.\n",
    );
    await write(
      join(proj, ".apm/prompts/go.prompt.md"),
      "---\ndescription: go\n---\nGo.\n",
    );
    await write(
      join(proj, ".apm/instructions/ts.instructions.md"),
      "---\napplyTo: '**/*.ts'\n---\nTS\n",
    );
  });

  test("plugin directory through the shared generator", async () => {
    const r = await pack(proj);
    expect(r.bundle).toBe(join(proj, "build/kit"));
    expect(r.files).toEqual([
      ".claude-plugin/plugin.json",
      ".mcp.json",
      "agents/rev.md",
      "commands/go.md",
      "skills/s1/SKILL.md",
      "skills/s1/ref.md",
    ]);
    expect(r.skipped).toEqual([
      "instruction ts: Claude plugins have no place for it",
    ]);
    expect(
      await Bun.file(join(proj, "build/kit/.claude-plugin/plugin.json")).json(),
    ).toEqual({
      name: "kit",
      version: "0.2.0",
      description: "a kit",
      author: { name: "Me" },
    });
    expect(
      await Bun.file(join(proj, "build/kit/agents/rev.md")).text(),
    ).toContain("name: rev");
    expect(
      (await Bun.file(join(proj, "build/kit/.mcp.json")).json()).mcpServers
        .echo,
    ).toEqual({
      command: "bun",
      args: ["echo.ts"],
    });
  });

  test("archive round-trips through bundleDep", async () => {
    const r = await pack(proj, { archive: true });
    expect(r.archive).toBe(join(proj, "build/kit-0.2.0.tar.gz"));
    const consumer = join(T, "consumer");
    await mkdir(consumer, { recursive: true });
    const dir = await bundleDep(r.archive!, consumer);
    expect(dir).toBe(join(consumer, ".apm/bundles/kit-0.2.0/kit"));
    expect(
      (await discover(dir!)).map((p) => `${p.kind}:${p.name}`).sort(),
    ).toEqual(["agent:rev", "command:go", "skill:s1"]);
    expect(await bundleDep(join(proj, "build/kit"), consumer)).toBe(
      join(proj, "build/kit"),
    );
    expect(await bundleDep(proj, consumer)).toBeUndefined();
  });

  test("agent-plugin refuses agents; legacy apm bundle unpacks, plugin bundles do not", async () => {
    await expect(
      pack(proj, { format: "agent-plugin", dryRun: true }),
    ).rejects.toThrow(/skills and MCP only/);
    const r = await pack(proj, { format: "apm", out: join(T, "legacy-out") });
    expect(r.files).toContain(".apm/skills/s1/SKILL.md");
    const target = join(T, "unpacked");
    await mkdir(join(target, ".claude"), { recursive: true });
    const legacyProj = join(T, "legacy-src");
    await write(
      join(legacyProj, "apm.yml"),
      "name: old\nversion: 1.0.0\ndependencies: {}\n",
    );
    await write(
      join(legacyProj, ".apm/skills/z/SKILL.md"),
      "---\nname: z\ndescription: z\n---\n",
    );
    const b = await pack(legacyProj, { format: "apm", archive: true });
    expect(await unpack(b.archive!, { out: target, warn: () => {} })).toEqual([
      ".claude/skills/z/",
    ]);
    await expect(
      unpack(join(proj, "build/kit"), { out: target, warn: () => {} }),
    ).rejects.toThrow(/plugin bundle/);
  });

  test("nothing to pack without dependencies: or marketplace:", async () => {
    const dir = join(T, "empty");
    await write(join(dir, "apm.yml"), "name: e\nversion: 1.0.0\n");
    await expect(pack(dir)).rejects.toThrow(/nothing to pack/);
  });
});

describe("publish", () => {
  test("PUTs the archive with the registry token", async () => {
    const seen: { url: string; auth: string | null; bytes: number }[] = [];
    using server = Bun.serve({
      port: 0,
      async fetch(req) {
        seen.push({
          url: new URL(req.url).pathname,
          auth: req.headers.get("authorization"),
          bytes: (await req.arrayBuffer()).byteLength,
        });
        return new Response(null, { status: seen.length > 1 ? 409 : 201 });
      },
    });
    const dir = join(T, "pub");
    await write(
      join(dir, "apm.yml"),
      `name: pub\nversion: 1.2.3\nregistries:\n  corp: ${server.url.href}\n`,
    );
    await write(
      join(dir, ".apm/skills/p/SKILL.md"),
      "---\nname: p\ndescription: p\n---\n",
    );
    await expect(publish(dir, { pkg: "acme/pub" })).rejects.toThrow(
      /experimental/,
    );
    process.env.AGENTKIT_APM_FLAG_REGISTRIES = "1";
    process.env.AGENTKIT_APM_REGISTRY_CORP_TOKEN = "tok";
    try {
      expect(
        await publish(dir, { pkg: "acme/pub", dryRun: true }),
      ).toMatchObject({
        published: false,
        registry: "corp",
      });
      const r = await publish(dir, { pkg: "acme/pub" });
      expect(r.published).toBe(true);
      expect(seen[0]).toMatchObject({
        url: "/v1/packages/acme/pub/versions/1.2.3",
        auth: "Bearer tok",
      });
      expect(seen[0]!.bytes).toBeGreaterThan(0);
      await expect(publish(dir, { pkg: "acme/pub" })).rejects.toThrow(
        /already published/,
      );
    } finally {
      delete process.env.AGENTKIT_APM_FLAG_REGISTRIES;
      delete process.env.AGENTKIT_APM_REGISTRY_CORP_TOKEN;
    }
  });
});

describe("plugin init, doctor, reference", () => {
  test("plugin init scaffolds a packable plugin", async () => {
    const dir = join(T, "scaffold");
    await mkdir(dir, { recursive: true });
    expect(
      (await apm(dir, "plugin", "init", "mine", "--description", "mine")).code,
    ).toBe(0);
    expect(await Bun.file(join(dir, "mine/plugin.json")).json()).toMatchObject({
      name: "mine",
      version: "0.1.0",
    });
    const r = await pack(join(dir, "mine"));
    expect(r.files).toContain("skills/mine/SKILL.md");
    expect(
      (await apm(dir, "plugin", "init", "agent", "--format", "agent-plugin"))
        .code,
    ).toBe(0);
    expect(
      (await Bun.file(join(dir, "agent/plugin.json")).json()).$schema,
    ).toContain("agent-plugins.org");
    expect(
      (
        await apm(
          dir,
          "plugin",
          "init",
          "x",
          "--format",
          "agent-plugin",
          "--claude-plugin",
        )
      ).code,
    ).toBe(2);
  });

  test("the reference names every command and option", () => {
    const text = reference();
    const paths = walk(APM).map(([p]) => p);
    expect(paths).toContain("agentkit apm marketplace package add");
    expect(paths).toContain("agentkit apm pack");
    for (const p of paths) expect(text).toContain(`\`${p}`);
    expect(text).toContain("`--marketplace-only`");
  });
});
