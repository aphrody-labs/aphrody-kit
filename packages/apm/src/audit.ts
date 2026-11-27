// `audit`: hidden Unicode in deployed files and installed packages (bidi overrides, tag characters and supplementary
// variation selectors are critical; zero-width and other invisible characters warn), drift against the hashes
// apm.lock.yaml recorded at install, and with --ci the baseline lockfile checks, plus org policy rules with --policy.
// Reports as text, JSON, SARIF 2.1.0 or Markdown. --strip removes the hidden characters from deployed files.
import { Glob } from "bun";
import { existsSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import type { Scope } from "./install.ts";
import { deployed, readLock, type Lock } from "./lockfile.ts";
import {
  deps,
  manifestTargets,
  MODULES,
  readManifest,
  type Manifest,
  type McpDecl,
} from "./manifest.ts";
import { configFile, isSelfDefined, serverKey } from "./mcp.ts";
import {
  dependencyViolations,
  loadPolicy,
  manifestViolations,
  mcpViolations,
  type Policy,
} from "./policy.ts";
import { key } from "./ref.ts";
import { get } from "./store.ts";
import {
  resolveTargets,
  TARGETS,
  type Target,
  type TargetName,
} from "./targets.ts";
import { decide } from "./trust.ts";

// ---- hidden Unicode ----

export type Severity = "critical" | "warning";
export type Finding = {
  line: number;
  col: number;
  codepoint: string;
  name: string;
  severity: Severity;
  file?: string;
};

const RANGES: [number, number, string, Severity][] = [
  [0x202a, 0x202e, "bidi embedding/override", "critical"],
  [0x2066, 0x2069, "bidi isolate", "critical"],
  [0xe0000, 0xe007f, "tag character", "critical"],
  [0xe0100, 0xe01ef, "supplementary variation selector", "critical"],
  [0x200b, 0x200b, "zero width space", "warning"],
  [0x200c, 0x200c, "zero width non-joiner", "warning"],
  [0x200d, 0x200d, "zero width joiner", "warning"],
  [0x200e, 0x200f, "directional mark", "warning"],
  [0x061c, 0x061c, "arabic letter mark", "warning"],
  [0x2060, 0x2064, "word joiner/invisible operator", "warning"],
  [0xfeff, 0xfeff, "zero width no-break space", "warning"],
  [0xfe00, 0xfe0f, "variation selector", "warning"],
  [0x180e, 0x180e, "mongolian vowel separator", "warning"],
  [0x00ad, 0x00ad, "soft hyphen", "warning"],
  [0x034f, 0x034f, "combining grapheme joiner", "warning"],
  [0x115f, 0x1160, "hangul filler", "warning"],
  [0x3164, 0x3164, "hangul filler", "warning"],
  [0xffa0, 0xffa0, "hangul filler", "warning"],
];

const PICTO =
  /\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}]/u;
const classify = (cp: number) => RANGES.find(([a, b]) => cp >= a && cp <= b);

/** Characters `scanText` flags, with emoji sequences (ZWJ between pictographs, VS16 after one) and a leading BOM allowed. */
function hidden(chars: string[], i: number): [string, Severity] | undefined {
  const cp = chars[i]!.codePointAt(0)!;
  const hit = classify(cp);
  if (!hit) return;
  const prev = chars[i - 1] ?? "";
  const next = chars[i + 1] ?? "";
  if (cp === 0xfeff && i === 0) return;
  if ((cp === 0xfe0f || cp === 0xfe0e) && PICTO.test(prev)) return;
  if (
    cp === 0x200d &&
    (PICTO.test(prev) || prev === "\u{fe0f}") &&
    PICTO.test(next)
  )
    return;
  // tag characters inside a flag sequence (🏴 + tags + U+E007F)
  if (cp >= 0xe0020 && cp <= 0xe007f) {
    let j = i;
    while (
      j > 0 &&
      chars[j - 1]!.codePointAt(0)! >= 0xe0020 &&
      chars[j - 1]!.codePointAt(0)! <= 0xe007f
    )
      j--;
    if (chars[j - 1] === "\u{1F3F4}") return;
  }
  return [hit[2], hit[3]];
}

export function scanText(text: string): Finding[] {
  const chars = [...text];
  const out: Finding[] = [];
  let line = 1;
  let col = 1;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    const h = hidden(chars, i);
    if (h)
      out.push({
        line,
        col,
        codepoint: c
          .codePointAt(0)!
          .toString(16)
          .toUpperCase()
          .padStart(4, "0"),
        name: h[0],
        severity: h[1],
      });
    if (c === "\n") (line++, (col = 1));
    else col++;
  }
  return out;
}

export function stripText(text: string): { text: string; removed: number } {
  const chars = [...text];
  const keep = chars.filter((_, i) => !hidden(chars, i));
  return { text: keep.join(""), removed: chars.length - keep.length };
}

const TEXT =
  /\.(md|mdc|markdown|txt|json|jsonc|ya?ml|toml|js|mjs|cjs|ts|py|sh|ps1|xml|html|css)$/i;
async function textOf(path: string): Promise<string | undefined> {
  if (!TEXT.test(path)) {
    const head = await Bun.file(path).slice(0, 4096).bytes();
    if (head.includes(0)) return;
  }
  if (statSync(path).size > 4 * 1024 * 1024) return;
  return Bun.file(path).text();
}

function expand(root: string, paths: Iterable<string>): string[] {
  const out: string[] = [];
  for (const p of paths) {
    const abs = join(root, p);
    if (!existsSync(abs)) continue;
    if (p.endsWith("/") || statSync(abs).isDirectory())
      for (const f of new Glob("**/*").scanSync({
        cwd: abs,
        dot: true,
        onlyFiles: true,
      }))
        out.push(`${p.replace(/\/?$/, "/")}${f.replaceAll("\\", "/")}`);
    else out.push(p);
  }
  return out;
}

// ---- checks ----

export type Check = {
  id: string;
  passed: boolean;
  level: "error" | "warning";
  message: string;
  details: string[];
};
export type Drift = { file: string; kind: "modified" | "missing" };
export type AuditReport = {
  findings: Finding[];
  drift: Drift[];
  checks: Check[];
  stripped: { file: string; removed: number }[];
  policy?: { source?: string; enforcement?: string };
};

export type AuditOptions = {
  scope: Scope;
  /** Only this package (key or name). */
  pkg?: string;
  file?: string;
  strip?: boolean;
  dryRun?: boolean;
  ci?: boolean;
  policy?: string;
  noDrift?: boolean;
  noCache?: boolean;
};

const sha = (b: Uint8Array | string) =>
  `sha256:${new Bun.CryptoHasher("sha256").update(b).digest("hex")}`;

/** Recorded hash vs disk, line endings and a BOM normalized away. */
async function drifted(abs: string, want: string): Promise<boolean> {
  const bytes = await Bun.file(abs).bytes();
  if (sha(bytes) === want) return false;
  const norm = new TextDecoder()
    .decode(bytes)
    .replace(/^﻿/, "")
    .replaceAll("\r\n", "\n");
  return sha(norm) !== want && sha(norm.replaceAll("\n", "\r\n")) !== want;
}

const check = (
  id: string,
  problems: string[],
  message: string,
  level: Check["level"] = "error",
): Check => ({
  id,
  passed: !problems.length,
  level,
  message: problems.length ? message : "ok",
  details: problems,
});

/** Which target owns a deployed path (by its harness directories). */
function ownerTarget(path: string): TargetName | undefined {
  for (const [t, def] of Object.entries(TARGETS) as [TargetName, Target][]) {
    const dirs = [
      def.skills,
      def.agents?.dir,
      def.commands?.dir,
      def.instructions?.dir,
    ].filter(Boolean) as string[];
    if (dirs.some((d) => path.startsWith(`${d}/`))) return t;
  }
}

async function packageManifests(
  root: string,
  lock: Lock,
): Promise<Map<string, Manifest>> {
  const out = new Map<string, Manifest>();
  for (const d of lock.dependencies) {
    const m = await readManifest(join(root, MODULES, d.install_path)).catch(
      () => undefined,
    );
    if (m) out.set(d.key, m);
  }
  return out;
}

async function baseline(
  o: AuditOptions,
  m: Manifest,
  lock: Lock | undefined,
  report: AuditReport,
): Promise<Check[]> {
  const { root, deployRoot } = o.scope;
  const declared = deps(m, root);
  const mcp: McpDecl[] = [
    ...(m.dependencies?.mcp ?? []),
    ...(m.devDependencies?.mcp ?? []),
  ];
  const checks: Check[] = [
    check(
      "lockfile-exists",
      (declared.length || mcp.length) && !lock ? ["apm.lock.yaml"] : [],
      "apm.yml declares dependencies but apm.lock.yaml is missing (agentkit apm install)",
    ),
  ];
  if (!lock) return checks;
  const entryOf = (d: (typeof declared)[number]) =>
    d.kind === "marketplace"
      ? lock.dependencies.find(
          (x) => x.marketplace === `${d.name}@${d.marketplace}`,
        )
      : lock.dependencies.find((x) => x.key === key(d));
  const refs: string[] = [];
  const subsets: string[] = [];
  for (const d of declared) {
    const e = entryOf(d);
    if (!e) {
      refs.push(`${key(d)}: not in apm.lock.yaml`);
      continue;
    }
    if (d.kind === "git") {
      const want = d.ref ?? "HEAD";
      const ok =
        (e.resolved_ref ?? "HEAD") === want ||
        (!!e.resolved_commit &&
          /^[0-9a-f]{7,40}$/i.test(want) &&
          e.resolved_commit.startsWith(want.toLowerCase()));
      if (!ok)
        refs.push(
          `${e.key}: apm.yml ref ${want}, locked ${e.resolved_ref ?? "HEAD"}`,
        );
    }
    const a = JSON.stringify([...(d.skills ?? [])].sort());
    const b = JSON.stringify([...(e.skills ?? [])].sort());
    if (a !== b) subsets.push(`${e.key}: apm.yml skills ${a}, locked ${b}`);
  }
  checks.push(
    check(
      "ref-consistency",
      refs,
      "dependency refs differ from apm.lock.yaml (agentkit apm install)",
    ),
  );
  // the recorded paths, and every file recorded inside a deployed skill directory
  const missing = [
    ...new Set([...deployed(lock), ...Object.keys(lock.file_hashes ?? {})]),
  ].filter((p) => !existsSync(join(deployRoot, p)));
  checks.push(
    check(
      "deployed-files-present",
      missing,
      "deployed files are missing (agentkit apm install)",
    ),
  );
  const keys = new Set(declared.map((d) => entryOf(d)?.key).filter(Boolean));
  const inLock = new Set(lock.dependencies.map((d) => d.key));
  const orphans = lock.dependencies
    .filter((d) =>
      d.depth === 1
        ? !keys.has(d.key)
        : !!d.resolved_by && !inLock.has(d.resolved_by),
    )
    .map((d) => d.key);
  checks.push(
    check(
      "no-orphaned-packages",
      orphans,
      "apm.lock.yaml has packages apm.yml no longer declares (agentkit apm install)",
    ),
  );
  const { targets } = resolveTargets({
    manifest: manifestTargets(m),
    root: deployRoot,
    fallback: lock.targets?.join(",") || get("target"),
  });
  const stale = deployed(lock).filter((p) => {
    const t = ownerTarget(p);
    return t && !targets.includes(t);
  });
  checks.push(
    check(
      "lockfile-targets-current",
      stale,
      `files of targets apm.yml no longer selects (${targets.join(", ")})`,
    ),
  );
  checks.push(
    check(
      "skill-subset-consistency",
      subsets,
      "skill selections differ from apm.lock.yaml",
    ),
  );

  // MCP: every locked server is in a target config; every declared one is locked; dependency self-defined ones approved
  const cfg: string[] = [];
  const configs = new Map<string, Record<string, unknown>>();
  for (const t of targets) {
    const cf = configFile(t, deployRoot, o.scope.user);
    if (!cf || configs.has(cf.file) || !existsSync(cf.file)) continue;
    const text = await Bun.file(cf.file).text();
    const doc = (
      cf.format === "codex" ? Bun.TOML.parse(text) : Bun.JSONC.parse(text)
    ) as Record<string, any>;
    configs.set(
      cf.file,
      (doc?.[
        {
          mcpServers: "mcpServers",
          servers: "servers",
          opencode: "mcp",
          codex: "mcp_servers",
        }[cf.format]
      ] ?? {}) as Record<string, unknown>,
    );
  }
  for (const n of lock.mcp_servers ?? [])
    if (![...configs.values()].some((c) => n in c))
      cfg.push(`${n}: locked but in no MCP config`);
  for (const d of mcp)
    if (!(lock.mcp_servers ?? []).includes(serverKey(d)))
      cfg.push(`${serverKey(d)}: declared but not installed`);
  const manifests = await packageManifests(root, lock);
  for (const [k, pm] of manifests)
    for (const d of pm.dependencies?.mcp ?? [])
      if (
        isSelfDefined(d) &&
        (lock.mcp_servers ?? []).includes(serverKey(d)) &&
        !mcp.some((x) => serverKey(x) === serverKey(d)) &&
        !decide(k, pm.name, m, undefined, { user: false }).allowed
      )
        cfg.push(
          `${serverKey(d)}: admitted in apm.lock.yaml but not approved in apm.yml; run 'agentkit apm approve ${k}' and 'agentkit apm install'`,
        );
  checks.push(
    check(
      "config-consistency",
      cfg,
      "MCP configuration differs from apm.yml / apm.lock.yaml",
    ),
  );
  const integrity = [
    ...report.findings
      .filter((f) => f.severity === "critical")
      .map((f) => `${f.file}:${f.line}:${f.col} ${f.name} U+${f.codepoint}`),
    ...report.drift
      .filter((d) => d.kind === "modified")
      .map((d) => `${d.file}: modified since install`),
  ];
  checks.push(
    check(
      "content-integrity",
      integrity,
      "deployed content has critical hidden characters or drifted from apm.lock.yaml",
    ),
  );
  const hooks = lock.dependencies
    .filter(
      (d) =>
        d.hooks &&
        !decide(d.key, d.name, m, undefined, { user: false }).allowed,
    )
    .map((d) => `${d.key}: hooks deployed but not approved in apm.yml`);
  checks.push(
    check(
      "hook-approval",
      hooks,
      "deployed hooks lack an approval (agentkit apm approve)",
    ),
  );
  return checks;
}

export async function audit(o: AuditOptions): Promise<AuditReport> {
  const { root, deployRoot } = o.scope;
  const report: AuditReport = {
    findings: [],
    drift: [],
    checks: [],
    stripped: [],
  };
  const scan = async (abs: string, label: string, strip: boolean) => {
    const text = await textOf(abs);
    if (text === undefined) return;
    const fs = scanText(text);
    if (!fs.length) return;
    report.findings.push(...fs.map((f) => ({ ...f, file: label })));
    if (strip) {
      const s = stripText(text);
      report.stripped.push({ file: label, removed: s.removed });
      if (!o.dryRun) await Bun.write(abs, s.text);
    }
  };
  if (o.file) {
    const abs = resolve(o.file);
    if (!existsSync(abs)) throw new Error(`${o.file}: no such file`);
    await scan(abs, relative(process.cwd(), abs) || o.file, !!o.strip);
    return report;
  }
  const m = await readManifest(root).catch(() => undefined);
  const lock = await readLock(root);
  if (o.ci && !m) {
    report.checks.push(
      check(
        "manifest-missing",
        ["apm.yml"],
        "no apm.yml in the current directory",
      ),
    );
    return report;
  }
  const pick = (k: string, name?: string) =>
    !o.pkg || o.pkg === k || o.pkg === name || k.endsWith(`/${o.pkg}`);
  const deps_ = (lock?.dependencies ?? []).filter((d) => pick(d.key, d.name));
  if (o.pkg && !deps_.length) throw new Error(`${o.pkg}: not installed`);
  const files = expand(
    deployRoot,
    o.pkg ? deps_.flatMap((d) => d.deployed_files) : deployed(lock),
  );
  for (const f of files) await scan(join(deployRoot, f), f, !!o.strip);
  for (const d of deps_) {
    const dir = join(root, MODULES, d.install_path);
    if (!existsSync(dir)) continue;
    for (const f of new Glob("**/*").scanSync({
      cwd: dir,
      dot: true,
      onlyFiles: true,
    }))
      await scan(
        join(dir, f),
        `${MODULES}/${d.install_path}/${f.replaceAll("\\", "/")}`,
        false,
      );
  }
  if (!o.noDrift && lock?.file_hashes)
    for (const [f, want] of Object.entries(lock.file_hashes)) {
      if (o.pkg && !files.includes(f)) continue;
      const abs = join(deployRoot, f);
      if (!existsSync(abs)) report.drift.push({ file: f, kind: "missing" });
      else if (report.stripped.some((s) => s.file === f) && !o.dryRun) continue;
      else if (await drifted(abs, want))
        report.drift.push({ file: f, kind: "modified" });
    }
  if (o.ci && m) report.checks.push(...(await baseline(o, m, lock, report)));
  if (o.policy && m) {
    let p: Policy | undefined;
    try {
      p = await loadPolicy({ root, source: o.policy, noCache: o.noCache });
    } catch (e) {
      report.checks.push(
        check(
          "policy-load",
          [(e as Error).message],
          `policy '${o.policy}' could not be loaded`,
        ),
      );
    }
    if (p) {
      report.policy = {
        source: p.source,
        enforcement: p.enforcement ?? "warn",
      };
      const { targets } = resolveTargets({
        manifest: manifestTargets(m),
        root: deployRoot,
        fallback: get("target"),
      });
      const decls: McpDecl[] = [...(m.dependencies?.mcp ?? [])];
      if (lock)
        for (const pm of (await packageManifests(root, lock)).values())
          decls.push(
            ...(pm.dependencies?.mcp ?? []).filter((d) =>
              (lock.mcp_servers ?? []).includes(serverKey(d)),
            ),
          );
      const vs = [
        ...dependencyViolations(
          p,
          (lock?.dependencies ?? []).map((d) => ({
            key: d.key,
            depth: d.depth,
            dep: {
              ref: d.resolved_ref === "HEAD" ? undefined : d.resolved_ref,
              kind: d.source === "local" ? "local" : "git",
            },
          })),
        ),
        ...mcpViolations(p, decls),
        ...manifestViolations(p, m, targets),
      ];
      const by = new Map<string, string[]>();
      for (const v of vs)
        by.set(`${v.rule}|${v.level}`, [
          ...(by.get(`${v.rule}|${v.level}`) ?? []),
          v.message,
        ]);
      for (const [k, msgs] of by) {
        const [rule, level] = k.split("|") as [string, "warn" | "block"];
        report.checks.push({
          id: `policy/${rule}`,
          passed: false,
          level: level === "block" ? "error" : "warning",
          message: `policy ${rule}`,
          details: msgs,
        });
      }
      if (!vs.length) report.checks.push(check("policy", [], "ok"));
    }
  }
  return report;
}

/** Exit code: 1 for a failed error-level check, or (without --strip) critical findings; 0 otherwise. */
export function exitCode(
  r: AuditReport,
  o: { ci?: boolean; strip?: boolean; dryRun?: boolean },
): number {
  if (r.checks.some((c) => !c.passed && c.level === "error")) return 1;
  if (
    r.findings.some((f) => f.severity === "critical") &&
    !(o.strip && !o.dryRun)
  )
    return 1;
  if (o.ci && r.drift.length) return 1;
  return 0;
}

// ---- formats ----

const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, "-").toLowerCase();

export function sarif(r: AuditReport, version: string): object {
  const rules = new Map<
    string,
    { id: string; shortDescription: { text: string } }
  >();
  const results: object[] = [];
  const rule = (id: string, text: string) =>
    rules.set(id, { id, shortDescription: { text } });
  for (const f of r.findings) {
    const id = `apm/unicode/${slug(f.name)}`;
    rule(id, `Hidden Unicode: ${f.name}`);
    results.push({
      ruleId: id,
      level: f.severity === "critical" ? "error" : "warning",
      message: { text: `${f.name} (U+${f.codepoint})` },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: f.file },
            region: { startLine: f.line, startColumn: f.col },
          },
        },
      ],
    });
  }
  for (const d of r.drift) {
    const id = `apm/drift/${d.kind}`;
    rule(id, `Deployed file ${d.kind}`);
    results.push({
      ruleId: id,
      level: "warning",
      message: { text: `${d.file}: ${d.kind}` },
      locations: [{ physicalLocation: { artifactLocation: { uri: d.file } } }],
    });
  }
  for (const c of r.checks.filter((c) => !c.passed)) {
    const id = `apm/${c.id}`;
    rule(id, c.message);
    for (const d of c.details.length ? c.details : [c.message])
      results.push({
        ruleId: id,
        level: c.level,
        message: { text: d },
        locations: [
          { physicalLocation: { artifactLocation: { uri: "apm.lock.yaml" } } },
        ],
      });
  }
  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "agentkit-apm",
            version,
            informationUri: "https://github.com/aphrody-labs/agentkit",
            rules: [...rules.values()],
          },
        },
        invocations: [
          {
            executionSuccessful: true,
            properties: {
              ...(r.policy && { policy: { enforced: true, ...r.policy } }),
              checks: r.checks.map((c) => ({ id: c.id, passed: c.passed })),
            },
          },
        ],
        results,
      },
    ],
  };
}

export function text(r: AuditReport, verbose = false): string {
  const lines: string[] = [];
  for (const f of r.findings)
    if (verbose || f.severity === "critical" || r.findings.length <= 50)
      lines.push(
        `${f.severity === "critical" ? "[x]" : "[!]"} ${f.file}:${f.line}:${f.col} ${f.name} (U+${f.codepoint})`,
      );
  for (const s of r.stripped)
    lines.push(`[*] ${s.file}: stripped ${s.removed} character(s)`);
  for (const d of r.drift) lines.push(`[!] ${d.file}: ${d.kind} since install`);
  for (const c of r.checks) {
    if (c.passed && !verbose) continue;
    lines.push(
      `${c.passed ? "[+]" : c.level === "error" ? "[x]" : "[!]"} ${c.id}${c.passed ? "" : `: ${c.message}`}`,
    );
    for (const d of c.details) lines.push(`    ${d}`);
  }
  const crit = r.findings.filter((f) => f.severity === "critical").length;
  const failed = r.checks.filter((c) => !c.passed).length;
  lines.push(
    `${r.findings.length} hidden character(s) (${crit} critical), ${r.drift.length} drifted file(s), ${r.checks.length - failed}/${r.checks.length} check(s) passed`,
  );
  return lines.join("\n");
}

export function markdown(r: AuditReport): string {
  const out = ["# agentkit apm audit", ""];
  if (r.checks.length)
    out.push(
      "| Check | Result | Details |",
      "|---|---|---|",
      ...r.checks.map(
        (c) =>
          `| ${c.id} | ${c.passed ? "pass" : c.level === "error" ? "**fail**" : "warn"} | ${c.details.join("<br>").replaceAll("|", "\\|")} |`,
      ),
      "",
    );
  if (r.findings.length)
    out.push(
      "| File | Line | Severity | Character |",
      "|---|---|---|---|",
      ...r.findings.map(
        (f) =>
          `| ${f.file} | ${f.line}:${f.col} | ${f.severity} | ${f.name} (U+${f.codepoint}) |`,
      ),
      "",
    );
  if (r.drift.length)
    out.push(
      "| Drifted file | Kind |",
      "|---|---|",
      ...r.drift.map((d) => `| ${d.file} | ${d.kind} |`),
      "",
    );
  if (out.length === 2) out.push("No findings.");
  return out.join("\n");
}
