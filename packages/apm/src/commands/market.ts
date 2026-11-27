// Marketplace, distribution and readiness commands: marketplace (consumer and authoring), search, pack, unpack,
// publish, plugin init, doctor.
import { $ } from "bun";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import { pluginManifest } from "../../../plugin/src/marketplace.ts";
import { credential } from "../auth.ts";
import {
  block,
  buildCatalog,
  isFullSha,
  isLocalSource,
  LEGACY_FILE,
  migrate,
  OUTPUTS,
  outputs,
  resolvePackage,
  validateBlock,
  versionsIn,
} from "../authoring.ts";
import {
  confirm,
  DRY,
  JSON_OPT,
  str,
  table,
  TARGET,
  UsageError,
  VERBOSE,
  YES,
  type Cmd,
  type Ctx,
} from "../command.ts";
import { refs } from "../git.ts";
import {
  nameOf,
  readManifest,
  requireManifest,
  writeManifest,
  type Manifest,
  type MarketplaceBlock,
  type MarketplacePackage,
} from "../manifest.ts";
import * as mkt from "../marketplace.ts";
import { pack, parseFormat, publish, unpack } from "../pack.ts";
import { parseDep } from "../ref.ts";
import { parseTargets } from "../targets.ts";

const OFFLINE = {
  type: "boolean",
  help: "No network: local entries and pinned SHAs only",
} as const;
const wrap = (s: string, width = 76, indent = "    ") =>
  s.split(/\s+/).reduce<string[]>((lines, w) => {
    const last = lines.at(-1);
    if (last !== undefined && (last + w).length < width)
      lines[lines.length - 1] = `${last}${last.trim() ? " " : ""}${w}`;
    else lines.push(`${indent}${w}`);
    return lines;
  }, []);

// ---- consumer ----

async function add(c: Ctx) {
  const [source] = c.positionals;
  if (!source)
    throw new UsageError(
      "name a source: owner/repo[#ref], a git URL, a marketplace.json URL, a directory or an apm.yml",
    );
  const src =
    /^(\.{1,2}\/|\/|~\/)/.test(source) || existsSync(source)
      ? resolve(source)
      : source;
  const r = await mkt.add(src, {
    name: str(c.values.name),
    ref: str(c.values.ref),
  });
  for (const w of r.warnings)
    c.err(`warning: ${w} (agentkit apm marketplace validate ${r.name})`);
  c.out(
    `Added marketplace ${r.name} (${r.catalog.plugins?.length ?? 0} plugins)`,
  );
}

async function browse(c: Ctx) {
  const [name] = c.positionals;
  if (!name) throw new UsageError("name a marketplace");
  const cat = await mkt.catalog(name);
  if (c.values.json) return c.out(JSON.stringify(cat.plugins, null, 2));
  for (const p of cat.plugins) {
    c.out(`${p.name}@${name}${p.version ? ` ${p.version}` : ""}`);
    if (p.description) for (const l of wrap(p.description)) c.out(l);
  }
  if (!cat.plugins.length) c.out(`${name} lists no plugins`);
}

async function updateCmd(c: Ctx) {
  const r = await mkt.update(c.positionals[0]);
  for (const x of r)
    c.out(
      x.ok
        ? `${x.name}: ${x.plugins} plugins`
        : `${x.name}: failed, kept the last catalog: ${x.error}`,
    );
  return r.some((x) => !x.ok) ? 1 : 0;
}

async function validate(c: Ctx) {
  const [name] = c.positionals;
  if (!name) throw new UsageError("name a marketplace");
  const p = mkt.problems(await mkt.catalog(name));
  for (const x of p) c.out(x);
  if (!p.length) c.out(`${name}: valid`);
  return p.length ? 1 : 0;
}

type Finding = { plugin: string; level: "warn" | "error"; message: string };
/** Supply-chain audit of a registered marketplace's plugin sources. */
export async function auditMarketplace(name: string): Promise<Finding[]> {
  const cat = await mkt.catalog(name);
  const out: Finding[] = mkt
    .problems(cat)
    .map((m) => ({ plugin: "-", level: "error", message: m }));
  const others = new Map<string, string>();
  for (const m of mkt.list())
    if (m.name !== name && m.data)
      for (const p of (JSON.parse(m.data) as mkt.Catalog).plugins ?? [])
        others.set(p.name, m.name);
  for (const p of cat.plugins ?? []) {
    const s = p.source;
    if (
      typeof s === "string" &&
      (s.startsWith("./") || s.startsWith("../") || !s.includes("/"))
    ) {
      const rel = s.replace(/^\.\//, "");
      if (rel.split("/").includes("..") || s.startsWith("/"))
        out.push({
          plugin: p.name,
          level: "error",
          message: `source ${s} leaves the marketplace root`,
        });
    } else if (typeof s === "string")
      out.push({
        plugin: p.name,
        level: "warn",
        message: `source ${s} is not pinned`,
      });
    else if (s && typeof s === "object") {
      if (!s.sha && !isFullSha(s.ref))
        out.push({
          plugin: p.name,
          level: "warn",
          message: `${s.source} source ${"repo" in s ? s.repo : s.url} is not pinned to a commit (sha)`,
        });
      if (
        "path" in s &&
        s.path &&
        (s.path.split("/").includes("..") || s.path.startsWith("/"))
      )
        out.push({
          plugin: p.name,
          level: "error",
          message: `path ${s.path} escapes the repository`,
        });
      if ("url" in s && /^http:\/\//.test(s.url))
        out.push({
          plugin: p.name,
          level: "error",
          message: `insecure http:// source ${s.url}`,
        });
    }
    const shadow = others.get(p.name);
    if (shadow)
      out.push({
        plugin: p.name,
        level: "warn",
        message: `name also published by marketplace ${shadow} (install with an explicit @${name})`,
      });
  }
  return out;
}

// ---- authoring ----

async function manifestOrScaffold(
  root: string,
): Promise<{ m: Manifest; created: boolean }> {
  const m = await readManifest(root);
  if (m) return { m, created: false };
  return {
    m: { name: nameOf(root), version: "0.1.0", description: "" },
    created: true,
  };
}

async function init(c: Ctx) {
  const root = process.cwd();
  const { m, created } = await manifestOrScaffold(root);
  if (m.marketplace && !c.values.force) {
    c.out("apm.yml already has a marketplace: block (--force replaces it)");
    return 1;
  }
  if (existsSync(join(root, LEGACY_FILE)))
    throw new Error(`${LEGACY_FILE} exists: agentkit apm marketplace migrate`);
  const owner =
    str(c.values.owner) ??
    (await $`git -C ${root} config user.name`.quiet().nothrow()).stdout
      .toString()
      .trim() ??
    "";
  m.marketplace = {
    ...(str(c.values.name) &&
      str(c.values.name) !== m.name && { name: str(c.values.name) }),
    owner: { name: owner || "OWNER" },
    packages: [],
  };
  await writeManifest(root, m);
  c.out(
    `${created ? "Created apm.yml with" : "Added"} a marketplace: block; add plugins with agentkit apm marketplace package add <source>, build with agentkit apm pack`,
  );
  if (!owner) c.err("set marketplace.owner.name in apm.yml");
  return 0;
}

async function migrateCmd(c: Ctx) {
  const root = process.cwd();
  const { m } = await manifestOrScaffold(root);
  const next = await migrate(root, m);
  if (c.values["dry-run"]) {
    c.out(Bun.YAML.stringify({ marketplace: next.marketplace }, null, 2));
    return 0;
  }
  if (
    !c.values.yes &&
    !confirm(`Fold ${LEGACY_FILE} into apm.yml and delete it?`, true)
  )
    return 1;
  await writeManifest(root, next);
  await rm(join(root, LEGACY_FILE));
  c.out(
    `Moved ${LEGACY_FILE} into apm.yml marketplace: (${next.marketplace!.packages?.length ?? 0} packages)`,
  );
  return 0;
}

async function check(c: Ctx) {
  const m = await requireManifest(process.cwd());
  if (!m.marketplace) throw new Error("apm.yml has no marketplace: block");
  const problems = validateBlock(m.marketplace);
  for (const p of problems) c.out(`error: ${p}`);
  if (problems.length) return 1;
  const b = block(m)!;
  let bad = 0;
  for (const p of b.packages ?? []) {
    try {
      const r = await resolvePackage(p, b, { offline: !!c.values.offline });
      if (c.values.verbose || r.local)
        c.out(
          `ok ${p.name}${r.local ? " (local)" : ` ${r.ref ?? ""}${r.sha ? `@${r.sha.slice(0, 7)}` : ""}`}`,
        );
      if (r.local && !existsSync(join(process.cwd(), p.source)))
        throw new Error(`${p.name}: ${p.source} does not exist`);
    } catch (e) {
      bad++;
      c.out(`error: ${(e as Error).message}`);
    }
  }
  c.out(
    bad
      ? `${bad} problem(s)`
      : `marketplace ${b.name ?? m.name}: ${b.packages?.length ?? 0} package(s) resolve`,
  );
  return bad ? 1 : 0;
}

async function outdated(c: Ctx) {
  const m = await requireManifest(process.cwd());
  const b = block(m);
  if (!b) throw new Error("apm.yml has no marketplace: block");
  const rows: string[][] = [];
  for (const p of b.packages ?? []) {
    if (isLocalSource(p.source)) continue;
    let all: Map<string, string>;
    try {
      all = await refs(parseDep(p.source));
    } catch (e) {
      rows.push([
        p.name,
        p.version ?? p.ref ?? "",
        "?",
        "?",
        (e as Error).message.split("\n")[0]!,
      ]);
      continue;
    }
    const versions = versionsIn(
      all,
      p.name,
      p.tag_pattern ?? b.build?.tagPattern,
      !!(p.include_prerelease ?? c.values["include-prerelease"]),
    );
    const latest = versions[0];
    const current = p.ref
      ? versions.find((v) => v.tag === p.ref)
      : versions.find((v) => Bun.semver.satisfies(v.version, p.version!));
    let status = "up to date";
    if (!latest) status = "no version tags";
    else if (p.ref && !current)
      status = isFullSha(p.ref) ? "pinned (sha)" : "pinned (branch)";
    else if (current && Bun.semver.order(latest.version, current.version) > 0)
      status =
        p.version && Bun.semver.satisfies(latest.version, p.version)
          ? "update in range"
          : "newer outside range";
    if (status !== "up to date" || c.values.verbose)
      rows.push([
        p.name,
        p.version ?? p.ref ?? "",
        current?.tag ?? "-",
        latest?.tag ?? "-",
        status,
      ]);
  }
  c.out(
    rows.length
      ? table(rows, ["PACKAGE", "DECLARED", "CURRENT", "LATEST", "STATUS"])
      : "All marketplace packages are current",
  );
  return 0;
}

/** `package add|set`: the entry fields the flags describe. */
async function entryFrom(
  c: Ctx,
  base: Partial<MarketplacePackage>,
): Promise<MarketplacePackage> {
  const e = { ...base } as MarketplacePackage;
  for (const k of [
    "description",
    "version",
    "subdir",
    "tag_pattern",
  ] as const) {
    const v = str(c.values[k.replace("_", "-")]);
    if (v !== undefined) e[k] = v;
  }
  const ref = str(c.values.ref);
  if (ref !== undefined) {
    e.ref = ref;
    delete e.version;
  } else if (str(c.values.version) !== undefined) delete e.ref;
  if (
    !c.values["no-verify"] &&
    !isLocalSource(e.source) &&
    e.ref &&
    !isFullSha(e.ref)
  ) {
    // a branch pins to its current commit; a tag stays a tag
    const all = await refs(parseDep(e.source));
    if (!all.has(`refs/tags/${e.ref}`)) {
      const sha = all.get(`refs/heads/${e.ref}`);
      if (!sha) throw new Error(`${e.source} has no tag or branch ${e.ref}`);
      e.ref = sha;
    }
  }
  return e;
}

async function pkgAdd(c: Ctx) {
  const [source] = c.positionals;
  if (!source)
    throw new UsageError(
      "name a source: owner/repo, host/owner/repo, an https URL or ./path",
    );
  const root = process.cwd();
  const m = await requireManifest(root);
  const b = m.marketplace;
  if (!b)
    throw new Error(
      "apm.yml has no marketplace: block (agentkit apm marketplace init)",
    );
  const local = isLocalSource(source);
  if (local && !existsSync(join(root, source)))
    throw new Error(`${source} does not exist`);
  const name =
    str(c.values.name) ??
    (local ? basename(source) : parseDep(source).repo!.split("/").at(-1)!);
  const list = (b.packages ??= []);
  if (list.some((p) => p.name === name))
    throw new Error(
      `${name} is already listed (agentkit apm marketplace package set ${name})`,
    );
  const e = await entryFrom(c, { name, source });
  if (!local && !e.version && !e.ref)
    throw new UsageError("a remote package needs --version RANGE or --ref REF");
  if (!local && !c.values["no-verify"]) await resolvePackage(e, b);
  list.push(e);
  const problems = validateBlock(b);
  if (problems.length) throw new Error(problems.join("\n"));
  await writeManifest(root, m);
  c.out(`Added ${name}`);
}

async function pkgSet(c: Ctx) {
  const [name] = c.positionals;
  if (!name) throw new UsageError("name the package");
  const root = process.cwd();
  const m = await requireManifest(root);
  const list = m.marketplace?.packages ?? [];
  const i = list.findIndex((p) => p.name === name);
  if (i < 0) throw new Error(`${name} is not in marketplace.packages`);
  const source = str(c.values.source);
  list[i] = await entryFrom(c, { ...list[i]!, ...(source && { source }) });
  const problems = validateBlock(m.marketplace);
  if (problems.length) throw new Error(problems.join("\n"));
  await writeManifest(root, m);
  c.out(`Updated ${name}`);
}

async function pkgRemove(c: Ctx) {
  const [name] = c.positionals;
  if (!name) throw new UsageError("name the package");
  const root = process.cwd();
  const m = await requireManifest(root);
  const list = m.marketplace?.packages ?? [];
  if (!list.some((p) => p.name === name))
    throw new Error(`${name} is not in marketplace.packages`);
  m.marketplace!.packages = list.filter((p) => p.name !== name);
  await writeManifest(root, m);
  c.out(`Removed ${name}`);
}

const ENTRY_OPTS = {
  version: {
    type: "string",
    arg: "RANGE",
    help: "Semver range picked from tags",
  },
  ref: {
    type: "string",
    help: "Tag, branch (pinned to its commit) or full SHA",
  },
  description: { type: "string", help: "Plugin description" },
  subdir: {
    type: "string",
    arg: "PATH",
    help: "Subdirectory of the repository",
  },
  "tag-pattern": {
    type: "string",
    arg: "PATTERN",
    help: "Tag layout, e.g. {name}-v{version}",
  },
  "no-verify": { type: "boolean", help: "Do not resolve the source now" },
} satisfies Cmd["options"];

// ---- pack / plugin / doctor ----

async function packCmd(c: Ctx) {
  const r = await pack(process.cwd(), {
    out: str(c.values.output),
    format: parseFormat(str(c.values.format)),
    archive: !!c.values.archive,
    dryRun: !!c.values["dry-run"],
    marketplaceOnly: !!c.values["marketplace-only"],
    checkVersions: !!c.values["check-versions"],
    offline: !!c.values.offline,
    includePrerelease: !!c.values["include-prerelease"],
  });
  const rel = (p: string) => relative(process.cwd(), p) || ".";
  const dry = c.values["dry-run"] ? " (dry run)" : "";
  for (const w of r.warnings) c.err(`warning: ${w}`);
  for (const s of r.skipped) c.err(`skipped ${s}`);
  if (c.values.verbose) for (const f of r.files) c.out(`  ${f}`);
  if (r.bundle)
    c.out(`Packed ${r.files.length} file(s) → ${rel(r.bundle)}/${dry}`);
  if (r.archive)
    c.out(`Packed ${r.files.length} file(s) → ${rel(r.archive)}${dry}`);
  for (const p of r.marketplace) c.out(`Wrote ${p}${dry}`);
}

async function pluginInit(c: Ctx) {
  const [name] = c.positionals;
  if (
    name !== undefined &&
    (!name.trim() || /[\\/]/.test(name) || name === "..")
  )
    throw new UsageError(
      `plugin name ${JSON.stringify(name)}: no path separators`,
    );
  const root = name ? resolve(name) : process.cwd();
  const format = parseFormat(
    str(c.values.format) ?? (c.values["claude-plugin"] ? "plugin" : undefined),
  );
  if (format === "apm")
    throw new UsageError(
      "--format takes plugin, claude, claude-plugin or agent-plugin",
    );
  const id = name ?? nameOf(root);
  if (existsSync(join(root, "plugin.json")) && !c.values.force)
    throw new Error(
      `${join(root, "plugin.json")} exists (--force replaces it)`,
    );
  await mkdir(join(root, ".apm/skills", id), { recursive: true });
  const meta = {
    name: id,
    version: "0.1.0",
    description: str(c.values.description) ?? "",
    author: { name: str(c.values.author) ?? "" },
  };
  const manifest =
    format === "agent-plugin"
      ? `${JSON.stringify({ $schema: (await import("../pack.ts")).AGENT_PLUGIN_SCHEMA, ...meta }, null, 2)}\n`
      : pluginManifest(meta);
  await Bun.write(join(root, "plugin.json"), manifest);
  if (!existsSync(join(root, "apm.yml")))
    await writeManifest(root, {
      name: id,
      version: "0.1.0",
      description: meta.description,
      dependencies: {},
    });
  const skill = join(root, ".apm/skills", id, "SKILL.md");
  if (!existsSync(skill))
    await Bun.write(
      skill,
      `---\nname: ${id}\ndescription: What ${id} does and when to use it.\n---\n\n# ${id}\n`,
    );
  c.out(
    `Scaffolded ${format === "agent-plugin" ? "an Agent Plugin" : "a Claude plugin"} in ${relative(process.cwd(), root) || "."}: plugin.json, apm.yml, .apm/skills/${id}/SKILL.md; build it with agentkit apm pack`,
  );
}

/** Readiness checks: git, network, auth, marketplaces, marketplace block and its output coverage. */
export async function doctor(root: string, verbose = false) {
  const rows: { check: string; ok: boolean | "info"; detail: string }[] = [];
  const git = Bun.which("git");
  const gv = git
    ? (await $`git --version`.quiet().nothrow()).stdout.toString().trim()
    : "";
  rows.push({
    check: "git",
    ok: !!git,
    detail: git ? gv : "not on PATH (install git)",
  });
  try {
    const r = await fetch("https://github.com", {
      method: "HEAD",
      signal: AbortSignal.timeout(5000),
    });
    rows.push({
      check: "network",
      ok: r.ok || r.status < 500,
      detail: `github.com HTTP ${r.status}`,
    });
  } catch (e) {
    rows.push({
      check: "network",
      ok: false,
      detail: `github.com: ${(e as Error).message}`,
    });
  }
  const cred = await credential("github.com");
  rows.push({
    check: "auth",
    ok: cred ? true : "info",
    detail: cred
      ? `github.com via ${cred.source}`
      : "no github.com token (public repositories only; agentkit apm auth github.com)",
  });
  const markets = mkt.list();
  const stale = markets.filter((m) => !m.data);
  rows.push({
    check: "marketplaces",
    ok: stale.length ? false : "info",
    detail: markets.length
      ? `${markets.length} registered${stale.length ? `; never fetched: ${stale.map((m) => m.name).join(", ")}` : ""}`
      : "none registered",
  });
  const m = await readManifest(root).catch((e) => {
    rows.push({ check: "apm.yml", ok: false, detail: (e as Error).message });
    return undefined;
  });
  if (m?.marketplace) {
    const problems = validateBlock(m.marketplace);
    rows.push({
      check: "marketplace block",
      ok: !problems.length,
      detail: problems.length
        ? problems.join("; ")
        : `${(m.marketplace as MarketplaceBlock).packages?.length ?? 0} package(s)`,
    });
    const have = outputs(block(m)!).map((o) => o.name);
    const missing = (Object.keys(OUTPUTS) as (keyof typeof OUTPUTS)[]).filter(
      (o) => !have.includes(o),
    );
    rows.push({
      check: "format coverage",
      ok: "info",
      detail: `configured: ${have.join(", ")}${missing.length ? `; also supported: ${missing.join(", ")} (add outputs: {${missing.map((x) => `${x}: {}`).join(", ")}})` : ""}`,
    });
    if (verbose) {
      const { errors } = await buildCatalog(m, { offline: true }).catch(
        (e) => ({ errors: [(e as Error).message] }),
      );
      rows.push({
        check: "offline build",
        ok: !errors.length,
        detail: errors.join("; ") || "ok",
      });
    }
  }
  return rows;
}

export const commands: Record<string, Cmd> = {
  marketplace: {
    summary:
      "Register, browse and audit plugin marketplaces; author one in apm.yml's marketplace: block",
    default: "list",
    sub: {
      add: {
        summary:
          "Register a marketplace: owner/repo[#ref], host/owner/repo, a git URL, a marketplace.json URL, a directory, or a local apm.yml (read live)",
        args: "SOURCE",
        options: {
          name: {
            type: "string",
            help: "Register under this name (default: the catalog's)",
          },
          ref: {
            type: "string",
            help: "Git ref of the marketplace repository",
          },
        },
        run: add,
      },
      list: {
        summary: "List registered marketplaces",
        options: { json: JSON_OPT },
        async run(c) {
          const all = mkt.list();
          if (c.values.json)
            return c.out(
              JSON.stringify(
                all.map(({ data, ...m }) => ({
                  ...m,
                  plugins: data
                    ? (JSON.parse(data) as mkt.Catalog).plugins.length
                    : undefined,
                })),
                null,
                2,
              ),
            );
          c.out(
            all.length
              ? table(
                  all.map((m) => [
                    m.name,
                    `${m.source}${m.ref ? `#${m.ref}` : ""}`,
                    m.data
                      ? String(
                          (JSON.parse(m.data) as mkt.Catalog).plugins.length,
                        )
                      : "-",
                    m.fetched_at
                      ? new Date(m.fetched_at).toISOString().slice(0, 16)
                      : "never",
                  ]),
                  ["NAME", "SOURCE", "PLUGINS", "FETCHED"],
                )
              : "No marketplaces (agentkit apm marketplace add <source>)",
          );
        },
      },
      browse: {
        summary:
          "List a marketplace's plugins by install name (plugin@marketplace)",
        args: "NAME",
        options: { json: JSON_OPT },
        run: browse,
      },
      update: {
        summary:
          "Refetch one or every marketplace; a failure keeps the last catalog and exits 1",
        args: "[NAME]",
        run: updateCmd,
      },
      remove: {
        summary: "Unregister a marketplace",
        args: "NAME",
        aliases: ["rm"],
        async run(c) {
          const [name] = c.positionals;
          if (!name) throw new UsageError("name a marketplace");
          if (!mkt.remove(name)) throw new Error(`no marketplace ${name}`);
          c.out(`Removed marketplace ${name}`);
        },
      },
      validate: {
        summary:
          "Check a marketplace's catalog: structure, plugin sources, duplicate names",
        args: "NAME",
        run: validate,
      },
      audit: {
        summary:
          "Supply-chain audit of a marketplace's plugin sources: containment, pinning, insecure URLs, shadowed names",
        args: "NAME",
        options: {
          strict: { type: "boolean", help: "Exit 1 on warnings too" },
          json: JSON_OPT,
        },
        async run(c) {
          const [name] = c.positionals;
          if (!name) throw new UsageError("name a marketplace");
          const f = await auditMarketplace(name);
          if (c.values.json) c.out(JSON.stringify(f, null, 2));
          else
            c.out(
              f.length
                ? table(
                    f.map((x) => [x.level, x.plugin, x.message]),
                    ["LEVEL", "PLUGIN", "FINDING"],
                  )
                : `${name}: no findings`,
            );
          return f.some((x) => x.level === "error" || c.values.strict) ? 1 : 0;
        },
      },
      init: {
        summary:
          "Add a marketplace: block to apm.yml (creating apm.yml when missing)",
        options: {
          name: {
            type: "string",
            help: "Marketplace name (default: the package name)",
          },
          owner: {
            type: "string",
            help: "owner.name (default: git user.name)",
          },
          force: {
            type: "boolean",
            short: "f",
            help: "Replace an existing block",
          },
        },
        run: init,
      },
      migrate: {
        summary: `Fold a legacy ${LEGACY_FILE} into apm.yml's marketplace: block and delete it`,
        options: {
          "dry-run": DRY,
          yes: YES,
          force: { type: "boolean", short: "f", help: "Same as --yes" },
        },
        run: (c) =>
          migrateCmd({
            ...c,
            values: { ...c.values, yes: c.values.yes || c.values.force },
          }),
      },
      check: {
        summary:
          "Validate the marketplace: block and check every remote ref resolves",
        options: { offline: OFFLINE, verbose: VERBOSE },
        run: check,
      },
      outdated: {
        summary:
          "Packages with newer tags, within or outside their version range (tag_pattern aware)",
        options: {
          "include-prerelease": {
            type: "boolean",
            help: "Count prerelease tags",
          },
          verbose: VERBOSE,
        },
        run: outdated,
      },
      package: {
        summary: "Edit marketplace.packages in apm.yml",
        sub: {
          add: {
            summary:
              "Add a plugin entry (remote sources need --version or --ref)",
            args: "SOURCE",
            options: {
              name: {
                type: "string",
                help: "Entry name (default: the repository or directory name)",
              },
              ...ENTRY_OPTS,
            },
            run: pkgAdd,
          },
          set: {
            summary: "Change fields of a plugin entry",
            args: "NAME",
            options: {
              source: { type: "string", help: "New source" },
              ...ENTRY_OPTS,
            },
            run: pkgSet,
          },
          remove: {
            summary: "Remove a plugin entry",
            args: "NAME",
            options: { yes: YES },
            aliases: ["rm"],
            run: pkgRemove,
          },
        },
      },
    },
  },
  search: {
    summary:
      "Search registered marketplaces' plugins by name, description and keywords",
    args: "QUERY[@MARKETPLACE]",
    options: { json: JSON_OPT },
    async run(c) {
      const [q = ""] = c.positionals;
      const at = q.lastIndexOf("@");
      const [query, market] =
        at > 0 ? [q.slice(0, at), q.slice(at + 1)] : [q, undefined];
      const hits = await mkt.searchPlugins(query, market);
      if (c.values.json) return c.out(JSON.stringify(hits, null, 2));
      c.out(
        hits.length
          ? table(
              hits.map((p) => [
                `${p.name}@${p.marketplace}`,
                p.version ?? "",
                (p.description ?? "").replaceAll(/\s+/g, " ").slice(0, 70),
              ]),
              ["PLUGIN", "VERSION", "DESCRIPTION"],
            )
          : `No plugins match ${q}`,
      );
    },
  },
  pack: {
    summary:
      "Build a Claude Code plugin (or --format agent-plugin/apm bundle) from apm.yml, and marketplace.json from its marketplace: block",
    notes:
      "A bundle is built when apm.yml has a `dependencies:` mapping (even `{}`): the package's primitives plus its installed non-dev dependencies, self-defined MCP servers in .mcp.json. The marketplace: block compiles to .claude-plugin/marketplace.json (and .github/plugin/marketplace.json with `outputs: {copilot: {}}`).",
    options: {
      output: {
        type: "string",
        short: "o",
        arg: "DIR",
        help: "Output directory (default build/)",
      },
      format: {
        type: "string",
        arg: "FORMAT",
        help: "plugin (default; also claude, claude-plugin), agent-plugin, apm (legacy)",
      },
      archive: {
        type: "boolean",
        help: "Write <name>-<version>.tar.gz instead of a directory",
      },
      "marketplace-only": { type: "boolean", help: "Only marketplace.json" },
      "check-versions": {
        type: "boolean",
        help: "Fail unless local package versions follow marketplace.versioning.strategy",
      },
      offline: OFFLINE,
      "include-prerelease": {
        type: "boolean",
        help: "Let version ranges pick prerelease tags",
      },
      "dry-run": DRY,
      verbose: VERBOSE,
    },
    run: packCmd,
  },
  unpack: {
    summary:
      "Deprecated: deploy a legacy --format apm bundle (plugin bundles install with `agentkit apm install <bundle>`)",
    args: "BUNDLE",
    options: {
      output: {
        type: "string",
        short: "o",
        arg: "DIR",
        help: "Project to deploy into (default .)",
      },
      target: TARGET,
      force: {
        type: "boolean",
        short: "f",
        help: "Overwrite files apm did not write",
      },
      "dry-run": DRY,
    },
    async run(c) {
      const [bundle] = c.positionals;
      if (!bundle) throw new UsageError("name the bundle");
      c.err(
        "unpack is deprecated: pack plugin bundles and install them with agentkit apm install <bundle>",
      );
      const files = await unpack(bundle, {
        out: resolve(str(c.values.output) ?? "."),
        targets: parseTargets(str(c.values.target)),
        dryRun: !!c.values["dry-run"],
        force: !!c.values.force,
        warn: c.err,
      });
      for (const f of files) c.out(`  ${f}`);
      c.out(
        `Deployed ${files.length} file(s)${c.values["dry-run"] ? " (dry run)" : ""}`,
      );
    },
  },
  publish: {
    summary:
      "Experimental: upload apm.yml + .apm/ as a .tar.gz to a registry (PUT /v1/packages/OWNER/REPO/versions/VERSION)",
    notes:
      "Needs `agentkit apm experimental enable registries`. Registries come from apm.yml `registries:` and `config set registry.<name>.url`; the token from AGENTKIT_APM_REGISTRY_<NAME>_TOKEN or the keychain entry agentkit-apm/registry:<name>.",
    options: {
      package: {
        type: "string",
        arg: "OWNER/REPO",
        help: "Registry package identity (required)",
      },
      registry: {
        type: "string",
        arg: "NAME",
        help: "Registry to publish to (required when several are configured)",
      },
      archive: {
        type: "string",
        arg: "PATH",
        help: "Upload this pre-built archive",
      },
      "dry-run": DRY,
      verbose: VERBOSE,
    },
    async run(c) {
      const pkg = str(c.values.package);
      if (!pkg) throw new UsageError("--package OWNER/REPO is required");
      const r = await publish(process.cwd(), {
        pkg,
        registry: str(c.values.registry),
        archive: str(c.values.archive),
        dryRun: !!c.values["dry-run"],
      });
      c.out(
        `${r.published ? "Published" : "Would publish"} ${r.bytes} bytes to ${r.registry}: ${r.url}`,
      );
    },
  },
  plugin: {
    summary: "Plugin projects",
    sub: {
      init: {
        summary:
          "Scaffold a plugin project: plugin.json, apm.yml (dependencies: {}) and a starter skill",
        args: "[NAME]",
        options: {
          format: {
            type: "string",
            arg: "FORMAT",
            help: "plugin|claude|claude-plugin (default) or agent-plugin",
          },
          "claude-plugin": {
            type: "boolean",
            help: "Same as --format claude-plugin",
          },
          description: { type: "string", help: "Plugin description" },
          author: { type: "string", help: "Author name" },
          force: {
            type: "boolean",
            short: "f",
            help: "Replace an existing plugin.json",
          },
        },
        async run(c) {
          if (c.values.format && c.values["claude-plugin"])
            throw new UsageError(
              "--format and --claude-plugin are mutually exclusive",
            );
          await pluginInit(c);
        },
      },
    },
  },
  doctor: {
    summary:
      "Check readiness: git, network, GitHub auth, registered marketplaces, the marketplace: block and its output coverage",
    options: { verbose: VERBOSE, json: JSON_OPT },
    async run(c) {
      const rows = await doctor(process.cwd(), !!c.values.verbose);
      if (c.values.json) c.out(JSON.stringify(rows, null, 2));
      else
        c.out(
          table(
            rows.map((r) => [
              r.ok === "info" ? "[i]" : r.ok ? "[ok]" : "[x]",
              r.check,
              r.detail,
            ]),
          ),
        );
      return rows.some((r) => r.ok === false) ? 1 : 0;
    },
  },
};
