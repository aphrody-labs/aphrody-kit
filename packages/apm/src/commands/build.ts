// Build and governance commands: compile, run, preview, list, runtime, audit, policy, approve, deny, lifecycle.
import { existsSync, watch } from "node:fs";
import { join } from "node:path";
import {
  audit,
  exitCode,
  markdown,
  sarif,
  text as auditText,
} from "../audit.ts";
import {
  DRY,
  GLOBAL,
  JSON_OPT,
  str,
  strs,
  table,
  TARGET,
  UsageError,
  VERBOSE,
  YES,
  type Cmd,
  type Ctx,
} from "../command.ts";
import { compile, type CompileResult } from "../compile.ts";
import { install, scope } from "../install.ts";
import { readLock, type Lock, type LockedDep } from "../lockfile.ts";
import {
  discoverScripts,
  EVENTS,
  isEvent,
  runLifecycle,
  STARTER,
  trust,
  trusted,
  untrust,
} from "../lifecycle.ts";
import {
  MODULES,
  readManifest,
  requireManifest,
  writeManifest,
  type Manifest,
} from "../manifest.ts";
import { isSelfDefined, serverKey } from "../mcp.ts";
import { loadPolicy, type Policy } from "../policy.ts";
import { discover } from "../primitives.ts";
import {
  active,
  installCommand,
  installed,
  isRuntime,
  RUNTIMES,
  setup,
  version,
  type RuntimeName,
} from "../runtime.ts";
import { execute, params, resolveScript } from "../scripts.ts";
import { parseTargets } from "../targets.ts";
import { decide, setUserList, userList } from "../trust.ts";

const VERSION_: string =
  (await Bun.file(new URL("../../package.json", import.meta.url)).json())
    .version ?? "0.0.0";

// ---- compile ----

function printCompile(c: Ctx, r: CompileResult, dry: boolean) {
  for (const w of r.warnings) c.err(`[!] ${w}`);
  for (const e of r.errors) c.err(`[x] ${e}`);
  const verb = dry ? "would write" : "wrote";
  for (const f of r.written) c.out(`${verb} ${f}`);
  for (const f of r.removed) c.out(`${dry ? "would remove" : "removed"} ${f}`);
  if (c.values.verbose) for (const f of r.unchanged) c.out(`unchanged ${f}`);
  c.out(
    `${r.written.length} written, ${r.unchanged.length} unchanged, ${r.retained.length} retained, ${r.removed.length} removed → ${r.targets.join(", ")}`,
  );
}

async function runCompile(c: Ctx): Promise<number> {
  const s = scope(!!c.values.global);
  if (s.user && c.values.target)
    throw new UsageError(
      "-g takes its targets from $APM_HOME/apm.yml, not --target",
    );
  const strategy = str(c.values.strategy);
  if (strategy && strategy !== "distributed" && strategy !== "single-file")
    throw new UsageError("--strategy takes distributed or single-file");
  const opts = {
    scope: s,
    targets: parseTargets(str(c.values.target)),
    strategy: strategy as "distributed" | "single-file" | undefined,
    output: str(c.values.output),
    chatmode: str(c.values.chatmode),
    dryRun: !!c.values["dry-run"],
    clean: !!c.values.clean,
    forceInstructions: !!c.values["force-instructions"],
    policy: str(c.values.policy),
    validate: !!c.values.validate,
  };
  if (opts.validate) {
    const r = await compile(opts);
    for (const w of r.warnings) c.err(`[!] ${w}`);
    for (const e of r.errors) c.err(`[x] ${e}`);
    c.out(
      r.errors.length ? `${r.errors.length} error(s)` : "Sources are valid",
    );
    return r.errors.length ? 1 : 0;
  }
  if (c.values.watch) {
    if (opts.clean) c.err("[!] --clean is ignored in watch mode");
    const once = async () =>
      printCompile(c, await compile({ ...opts, clean: false }), opts.dryRun);
    await once();
    let timer: Timer | undefined;
    const w = watch(s.root, { recursive: true }, (_e, f) => {
      const p = String(f ?? "").replaceAll("\\", "/");
      if (
        !(
          p === "apm.yml" ||
          p.startsWith(".apm/") ||
          p.startsWith(`${MODULES}/`)
        ) ||
        p.startsWith(".apm/compiled/")
      )
        return;
      clearTimeout(timer);
      timer = setTimeout(
        () => void once().catch((e) => c.err(`[x] ${(e as Error).message}`)),
        200,
      );
    });
    c.err(`watching ${s.root} (Ctrl-C stops)`);
    await new Promise<void>((done) =>
      process.once("SIGINT", () => (w.close(), done())),
    );
    return 0;
  }
  const hooks = !opts.dryRun && !s.user;
  if (hooks)
    await runLifecycle(s.root, "pre-compile", { targets: opts.targets });
  const r = await compile(opts);
  printCompile(c, r, opts.dryRun);
  if (r.errors.length) return 1;
  if (hooks) await runLifecycle(s.root, "post-compile", { written: r.written });
  return 0;
}

// ---- run / preview / list ----

async function runScript(c: Ctx): Promise<number> {
  const root = scope(false).root;
  const r = await resolveScript(
    root,
    c.positionals[0],
    params(strs(c.values.param)),
  );
  const extra = c.rest.length ? c.rest : c.positionals.slice(1);
  const p = r.prepared;
  if (extra.length) {
    if (p.kind === "argv") p.argv.push(...extra);
    else
      p.command = `${p.command} ${extra.map((a) => (/^[\w./:=@-]+$/.test(a) ? a : `'${a.replaceAll("'", `'\\''`)}'`)).join(" ")}`;
  }
  return execute(root, p);
}

async function runPreview(c: Ctx): Promise<number> {
  const root = scope(false).root;
  const r = await resolveScript(
    root,
    c.positionals[0],
    params(strs(c.values.param)),
  );
  const p = r.prepared;
  c.out(`script: ${r.name}\noriginal: ${r.command}`);
  if (p.kind === "argv")
    c.out(
      `runs: ${p.argv.map((a, i) => (i && p.compiled.some((x) => x.content === a) ? "<compiled prompt>" : a)).join(" ")}`,
    );
  else c.out(`runs: ${p.command}`);
  for (const x of p.compiled) c.out(`\n--- ${x.path}\n${x.content}`);
  return 0;
}

// ---- policy / approve / deny ----

async function policyFor(c: Ctx, root: string): Promise<Policy | undefined> {
  return loadPolicy({
    root,
    source: str(c.values.policy) ?? str(c.values["policy-source"]),
    noCache: !!c.values["no-cache"],
  });
}

const findPkg = (lock: Lock | undefined, spec: string) =>
  lock?.dependencies.find(
    (d) =>
      d.key === spec ||
      d.name === spec ||
      d.key.endsWith(`/${spec}`) ||
      d.marketplace === spec,
  );

/** What executables an installed package ships: hooks, self-defined MCP servers. */
async function executables(root: string, d: LockedDep): Promise<string[]> {
  const dir = join(root, MODULES, d.install_path);
  if (!existsSync(dir)) return d.hooks ? ["hooks"] : [];
  const out: string[] = [];
  if ((await discover(dir)).some((p) => p.kind === "hook")) out.push("hooks");
  const m = await readManifest(dir).catch(() => undefined);
  for (const s of m?.dependencies?.mcp ?? [])
    if (isSelfDefined(s)) out.push(`mcp:${serverKey(s)}`);
  return out;
}

async function approval(c: Ctx, kind: "allow" | "deny"): Promise<number> {
  const s = scope(!!c.values.global);
  const lock = await readLock(s.root);
  const m = await readManifest(s.root);
  const policy = s.user
    ? undefined
    : await policyFor(c, s.root).catch(() => undefined);
  if (c.values.list) {
    const rows: string[][] = [];
    for (const d of lock?.dependencies ?? []) {
      const ex = await executables(s.root, d);
      if (!ex.length) continue;
      const dec = decide(d.key, d.name, m, policy?.executables);
      rows.push([
        d.key,
        ex.join(", "),
        dec.allowed ? "allowed" : "not allowed",
        `${dec.layer}${dec.pattern ? ` (${dec.pattern})` : ""}`,
      ]);
    }
    c.out(
      rows.length
        ? table(rows, ["PACKAGE", "EXECUTABLES", "DECISION", "LAYER"])
        : "No installed package ships hooks or self-defined MCP servers",
    );
    return 0;
  }
  const specs = [...c.positionals];
  if (c.values.recommended)
    specs.push(...(policy?.executables?.recommend ?? []));
  if (!specs.length)
    throw new UsageError(
      `name packages (or --list${kind === "allow" ? ", --recommended" : ""})`,
    );
  const keys = specs.map((spec) => {
    if (/[*?[]/.test(spec)) return spec;
    const d = findPkg(lock, spec);
    if (!d && !c.values.force)
      throw new Error(
        `${spec}: not installed (a glob pattern, or --force, records it anyway)`,
      );
    return d?.key ?? spec;
  });
  const other = kind === "allow" ? "deny" : "allow";
  const revoke = !!c.values.revoke;
  if (c.values.user) {
    const mine = new Set(userList(kind));
    const theirs = new Set(userList(other));
    for (const k of keys)
      revoke ? mine.delete(k) : (mine.add(k), theirs.delete(k));
    setUserList(kind, [...mine]);
    setUserList(other, [...theirs]);
  } else {
    if (!m) throw new Error(`no apm.yml in ${s.root}`);
    const ex = (m.executables ??= {});
    const mine = new Set(ex[kind] ?? []);
    const theirs = new Set(ex[other] ?? []);
    for (const k of keys)
      revoke ? mine.delete(k) : (mine.add(k), theirs.delete(k));
    ex[kind] = [...mine].sort();
    ex[other] = [...theirs].sort();
    if (!ex.allow?.length) delete ex.allow;
    if (!ex.deny?.length) delete ex.deny;
    if (!Object.keys(ex).length) delete m.executables;
    await writeManifest(s.root, m);
  }
  c.out(
    `${revoke ? "revoked" : kind === "allow" ? "approved" : "denied"} ${keys.join(", ")}${c.values.user ? " (user)" : " (apm.yml)"}`,
  );
  if (c.values["no-install"] || !m) return 0;
  const r = await install({ scope: s });
  for (const sk of r.skipped)
    c.err(`skipped ${sk.what} of ${sk.key}: ${sk.why}`);
  c.out(
    `Reinstalled: ${r.deployed.length} file(s), ${r.mcp.length} MCP server(s)`,
  );
  return 0;
}

const APPROVAL_OPTS = {
  user: {
    type: "boolean",
    help: "Write the personal layer (this machine) instead of apm.yml",
  },
  list: {
    type: "boolean",
    help: "Show every installed package with executables and its decision",
  },
  revoke: { type: "boolean", help: "Remove the entry instead of adding it" },
  "no-install": { type: "boolean", help: "Do not reinstall afterwards" },
  force: {
    type: "boolean",
    short: "f",
    help: "Record a package that is not installed",
  },
  policy: { type: "string", arg: "SOURCE", help: "Policy source" },
  global: GLOBAL,
} satisfies Cmd["options"];

function rulesOf(p: Policy): Record<string, number> {
  const n = (v: unknown) => (Array.isArray(v) ? v.length : 0);
  return {
    "dependencies.allow": n(p.dependencies?.allow),
    "dependencies.deny": n(p.dependencies?.deny),
    "dependencies.require": n(p.dependencies?.require),
    "mcp.allow": n(p.mcp?.allow),
    "mcp.deny": n(p.mcp?.deny),
    "executables.allow": n(p.executables?.allow),
    "executables.deny": n(p.executables?.deny),
    "executables.recommend": n(p.executables?.recommend),
    "manifest.required_fields": n(p.manifest?.required_fields),
  };
}

async function policyStatus(c: Ctx): Promise<number> {
  const s = scope(!!c.values.global);
  let p: Policy | undefined;
  let error: string | undefined;
  if (!s.user)
    try {
      p = await policyFor(c, s.root);
    } catch (e) {
      error = (e as Error).message;
    }
  const info = {
    found: !!p,
    source:
      p?.source ??
      (s.user
        ? "none (user scope)"
        : (str(c.values["policy-source"]) ?? "auto (git remote)")),
    enforcement: p?.enforcement ?? (p ? "warn" : undefined),
    cached: p?.cached,
    cache_age_s: p?.fetched_at
      ? Math.round((Date.now() - p.fetched_at) / 1000)
      : undefined,
    chain: p?.chain ?? [],
    rules: p ? rulesOf(p) : {},
    error,
  };
  if (c.values.json || str(c.values.output) === "json")
    c.out(JSON.stringify(info, null, 2));
  else {
    c.out(
      `policy: ${p ? (p.name ?? "(unnamed)") : "none"}${error ? ` (${error})` : ""}`,
    );
    c.out(
      table(
        Object.entries({
          source: info.source,
          enforcement: info.enforcement ?? "-",
          cached: info.cached === undefined ? "-" : String(info.cached),
          "cache age":
            info.cache_age_s === undefined ? "-" : `${info.cache_age_s}s`,
          extends: info.chain.slice(1).join(" → ") || "-",
        }).map(([k, v]) => [`  ${k}`, String(v)]),
      ),
    );
    for (const [k, v] of Object.entries(info.rules))
      if (v) c.out(`  ${k}: ${v}`);
  }
  return c.values.check && !p ? 1 : 0;
}

async function policyExplain(c: Ctx): Promise<number> {
  const s = scope(!!c.values.global);
  const [spec] = c.positionals;
  if (!spec) throw new UsageError("name an installed package");
  const lock = await readLock(s.root);
  const d = findPkg(lock, spec);
  if (!d) throw new Error(`${spec}: not installed`);
  const m = await readManifest(s.root);
  const p = s.user
    ? undefined
    : await policyFor(c, s.root).catch(() => undefined);
  const dec = decide(d.key, d.name, m, p?.executables);
  const ex = await executables(s.root, d);
  if (c.values.json)
    return (
      c.out(
        JSON.stringify({ package: d.key, executables: ex, ...dec }, null, 2),
      ),
      0
    );
  c.out(
    `${d.key}: ${dec.allowed ? "allowed" : "not allowed"} by ${dec.layer}${dec.pattern ? ` (${dec.pattern})` : ""}`,
  );
  c.out(`  executables: ${ex.join(", ") || "none"}`);
  if (dec.shadowed.length) c.out(`  shadowed: ${dec.shadowed.join(", ")}`);
  if (!dec.allowed && dec.layer === "default")
    c.out(`  approve: agentkit apm approve ${d.key}`);
  return 0;
}

// ---- lifecycle ----

async function lifecycleList(c: Ctx): Promise<number> {
  const root = scope(false).root;
  const { scripts, problems } = await discoverScripts(root);
  const ok = await trusted(root);
  const rows = scripts.map((s) => [
    s.event,
    s.source + (s.source === "project" && !ok ? " (untrusted)" : ""),
    s.type,
    s.command ?? s.url ?? "",
    s.description ?? "",
  ]);
  c.out(
    rows.length
      ? table(rows, ["EVENT", "SOURCE", "TYPE", "RUNS", "DESCRIPTION"])
      : "No lifecycle scripts",
  );
  for (const p of problems) c.err(`[!] ${p}`);
  return 0;
}

export const commands: Record<string, Cmd> = {
  compile: {
    summary:
      "Compile AGENTS.md / CLAUDE.md / GEMINI.md from the project's and installed packages' instructions",
    notes:
      "distributed (default) writes each instruction to the AGENTS.md of the directory its applyTo names; single-file writes one root file. CLAUDE.md imports the AGENTS.md beside it (@AGENTS.md). Instructions every consuming target already has natively (.claude/rules, .github/instructions, .cursor/rules) are left out unless --force-instructions. Files without the APM generated marker are never overwritten.",
    options: {
      global: GLOBAL,
      target: TARGET,
      output: {
        type: "string",
        short: "o",
        arg: "PATH",
        help: "Root output file (instead of AGENTS.md)",
      },
      strategy: {
        type: "string",
        arg: "distributed|single-file",
        help: "Placement strategy (default: apm.yml compilation.strategy, else distributed)",
      },
      chatmode: {
        type: "string",
        arg: "NAME",
        help: "Prepend this chatmode to the root file",
      },
      "force-instructions": {
        type: "boolean",
        help: "Include instructions the targets already deploy natively",
      },
      "dry-run": DRY,
      watch: {
        type: "boolean",
        help: "Recompile when apm.yml, .apm/ or apm_modules/ change",
      },
      validate: {
        type: "boolean",
        help: "Check sources (hidden Unicode, empty instructions); write nothing",
      },
      clean: {
        type: "boolean",
        help: "Remove generated context files this compile no longer produces",
      },
      policy: {
        type: "string",
        arg: "SOURCE",
        help: "Policy source (file, URL, owner/repo, org, none)",
      },
      verbose: VERBOSE,
    },
    run: runCompile,
  },
  run: {
    summary:
      "Run an apm.yml script (default start); prompts it names are compiled first (experimental)",
    args: "[SCRIPT] [-- ARGS...]",
    options: {
      param: {
        type: "string",
        short: "p",
        multiple: true,
        arg: "NAME=VALUE",
        help: "Prompt parameter",
      },
    },
    run: runScript,
  },
  preview: {
    summary:
      "Show what a script would run, with its compiled prompts, without running it",
    args: "[SCRIPT]",
    options: {
      param: {
        type: "string",
        short: "p",
        multiple: true,
        arg: "NAME=VALUE",
        help: "Prompt parameter",
      },
    },
    run: runPreview,
  },
  list: {
    summary: "List apm.yml scripts",
    async run(c) {
      const m = await readManifest(scope(false).root);
      const rows = Object.entries(m?.scripts ?? {}).map(([k, v]) => [k, v]);
      c.out(
        rows.length
          ? table(rows, ["SCRIPT", "COMMAND"])
          : "No scripts in apm.yml",
      );
    },
  },
  runtime: {
    summary:
      "Manage agent runtimes `run` uses (claude, codex, copilot, gemini, llm)",
    default: "list",
    sub: {
      setup: {
        summary: "Install a runtime (bun add -g; llm with uv)",
        args: "RUNTIME",
        options: {
          version: { type: "string", arg: "V", help: "Version to install" },
          vanilla: {
            type: "boolean",
            help: "Accepted for compatibility (no APM-specific configuration is written)",
          },
        },
        async run(c) {
          const [n] = c.positionals;
          if (!n || !isRuntime(n))
            throw new UsageError(
              `name a runtime: ${Object.keys(RUNTIMES).join(", ")}`,
            );
          c.out(
            `$ ${installCommand(n, { version: str(c.values.version) }).join(" ")}`,
          );
          return setup(n, { version: str(c.values.version) });
        },
      },
      list: {
        summary: "Show installed runtimes",
        options: { json: JSON_OPT },
        async run(c) {
          const rows = await Promise.all(
            (Object.keys(RUNTIMES) as RuntimeName[]).map(async (n) => ({
              name: n,
              path: installed(n),
              version: await version(n),
            })),
          );
          if (c.values.json) return (c.out(JSON.stringify(rows, null, 2)), 0);
          c.out(
            table(
              rows.map((r) => [
                r.name,
                r.path ? "installed" : "-",
                r.version ?? "",
                r.path ?? "",
              ]),
              ["RUNTIME", "STATUS", "VERSION", "PATH"],
            ),
          );
        },
      },
      remove: {
        summary: "Remove a runtime",
        args: "RUNTIME",
        options: { yes: YES },
        async run(c) {
          const [n] = c.positionals;
          if (!n || !isRuntime(n))
            throw new UsageError(
              `name a runtime: ${Object.keys(RUNTIMES).join(", ")}`,
            );
          c.out(`$ ${installCommand(n, { remove: true }).join(" ")}`);
          return setup(n, { remove: true });
        },
      },
      status: {
        summary:
          "Show the active runtime ([apm] runtime when installed, else the first installed)",
        async run(c) {
          const a = active();
          c.out(
            a
              ? `active: ${a} (${installed(a)})`
              : "no runtime installed (agentkit apm runtime setup claude)",
          );
          return a ? 0 : 1;
        },
      },
    },
  },
  audit: {
    summary:
      "Scan deployed files and packages for hidden Unicode and drift; --ci adds the lockfile checks, --policy the org rules",
    args: "[PKG]",
    options: {
      global: GLOBAL,
      file: { type: "string", arg: "PATH", help: "Scan one file (any file)" },
      strip: {
        type: "boolean",
        help: "Remove hidden characters from the scanned deployed files",
      },
      "dry-run": DRY,
      ci: {
        type: "boolean",
        help: "Run the baseline checks; exit 1 on any failure or drift",
      },
      policy: {
        type: "string",
        arg: "SOURCE",
        help: "Check against a policy (file, URL, owner/repo, org)",
      },
      "no-cache": { type: "boolean", help: "Refetch the policy" },
      "no-drift": { type: "boolean", help: "Skip the drift comparison" },
      format: {
        type: "string",
        short: "f",
        arg: "text|json|sarif|markdown",
        help: "Report format (default text)",
      },
      output: {
        type: "string",
        short: "o",
        arg: "PATH",
        help: "Write the report to a file",
      },
      verbose: VERBOSE,
    },
    async run(c) {
      if (c.values["no-drift"] && (c.values.strip || c.values.file))
        throw new UsageError(
          "--no-drift does not combine with --strip or --file",
        );
      const o = {
        scope: scope(!!c.values.global),
        pkg: c.positionals[0],
        file: str(c.values.file),
        strip: !!c.values.strip,
        dryRun: !!c.values["dry-run"],
        ci: !!c.values.ci,
        policy: str(c.values.policy),
        noDrift: !!c.values["no-drift"],
        noCache: !!c.values["no-cache"],
      };
      const r = await audit(o);
      const fmt = str(c.values.format) ?? "text";
      const body =
        fmt === "json"
          ? JSON.stringify(r, null, 2)
          : fmt === "sarif"
            ? JSON.stringify(sarif(r, VERSION_), null, 2)
            : fmt === "markdown"
              ? markdown(r)
              : fmt === "text"
                ? auditText(r, !!c.values.verbose)
                : undefined;
      if (body === undefined)
        throw new UsageError("--format takes text, json, sarif or markdown");
      const path = str(c.values.output);
      if (path) await Bun.write(path, `${body}\n`);
      else c.out(body);
      return exitCode(r, o);
    },
  },
  policy: {
    summary:
      "Org policy: what applies here and why a package may run executables",
    default: "status",
    sub: {
      status: {
        summary:
          "Policy discovery outcome, source, enforcement, cache age, extends chain and rule counts",
        options: {
          global: GLOBAL,
          "policy-source": {
            type: "string",
            arg: "SOURCE",
            help: "Policy file, URL, owner/repo, org or none",
          },
          "no-cache": { type: "boolean", help: "Refetch" },
          check: {
            type: "boolean",
            help: "Exit 1 when no usable policy is found",
          },
          json: JSON_OPT,
          output: {
            type: "string",
            short: "o",
            arg: "table|json",
            help: "Output format",
          },
        },
        run: policyStatus,
      },
      explain: {
        summary:
          "The executable-trust decision for an installed package: allowed or not, deciding layer, shadowed layers",
        args: "PKG",
        options: {
          global: GLOBAL,
          policy: { type: "string", arg: "SOURCE", help: "Policy source" },
          json: JSON_OPT,
        },
        run: policyExplain,
      },
    },
  },
  approve: {
    summary:
      "Trust packages' executables (hooks, self-defined MCP servers) in apm.yml, then reinstall so they deploy",
    args: "[PKGS...]",
    options: {
      ...APPROVAL_OPTS,
      recommended: {
        type: "boolean",
        help: "Approve the policy's recommend set",
      },
    },
    run: (c) => approval(c, "allow"),
  },
  deny: {
    summary:
      "Refuse packages' executables in apm.yml (deny wins over every allow), then reinstall to remove them",
    args: "[PKGS...]",
    options: APPROVAL_OPTS,
    run: (c) => approval(c, "deny"),
  },
  lifecycle: {
    summary:
      "Lifecycle scripts (policy, user and project) that fire on install, update, uninstall and compile",
    default: "list",
    sub: {
      list: {
        summary: "List discovered lifecycle scripts",
        run: lifecycleList,
      },
      init: {
        summary: "Add a starter lifecycle: block to apm.yml",
        options: {
          force: {
            type: "boolean",
            short: "f",
            help: "Replace an existing block",
          },
        },
        async run(c) {
          const root = scope(false).root;
          const m: Manifest = await requireManifest(root);
          if (m.lifecycle && !c.values.force)
            throw new Error(
              "apm.yml already has a lifecycle: block (--force replaces it)",
            );
          m.lifecycle = STARTER as unknown as Manifest["lifecycle"];
          await writeManifest(root, m);
          c.out(
            "Added lifecycle: to apm.yml; review it, then `agentkit apm lifecycle trust`",
          );
        },
      },
      test: {
        summary:
          "Fire a synthetic event through the discovered scripts (dry run unless --execute)",
        args: "EVENT",
        options: {
          execute: {
            type: "boolean",
            help: "Run the scripts (same trust gate as install)",
          },
          verbose: VERBOSE,
        },
        async run(c) {
          const [e] = c.positionals;
          if (!e || !isEvent(e))
            throw new UsageError(`name an event: ${EVENTS.join(", ")}`);
          const res = await runLifecycle(
            scope(false).root,
            e,
            { synthetic: true },
            { dryRun: !c.values.execute },
          );
          if (!res.length) c.out(`No scripts for ${e}`);
          for (const r of res)
            c.out(
              `${r.ok ? "[+]" : r.ran ? "[x]" : "[-]"} ${r.script.source} ${r.script.type} ${r.script.command ?? r.script.url}${r.code !== undefined ? ` (exit ${r.code})` : ""}${r.why ? ` ${r.why}` : ""}`,
            );
          return res.some((r) => r.ran && !r.ok) ? 1 : 0;
        },
      },
      validate: {
        summary:
          "Check discovered scripts: schema, unknown events, missing fields, non-HTTPS URLs",
        async run(c) {
          const { scripts, problems } = await discoverScripts(
            scope(false).root,
          );
          for (const p of problems) c.err(`[x] ${p}`);
          c.out(
            problems.length
              ? `${problems.length} problem(s)`
              : `${scripts.length} script(s) valid`,
          );
          return problems.length ? 1 : 0;
        },
      },
      trust: {
        summary:
          "Trust apm.yml lifecycle: at its current contents so project scripts run",
        async run(c) {
          c.out(
            `trusted lifecycle: (${(await trust(scope(false).root)).slice(0, 19)}…)`,
          );
        },
      },
      untrust: {
        summary: "Revoke trust for apm.yml lifecycle:",
        async run(c) {
          c.out(untrust(scope(false).root) ? "untrusted" : "was not trusted");
        },
      },
    },
  },
};
