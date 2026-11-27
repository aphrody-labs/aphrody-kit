// Marketplace authoring: apm.yml's `marketplace:` block compiled into a Claude Code marketplace.json. Remote packages
// resolve through git (a `ref:` pins a tag/branch/SHA; a `version:` range picks the highest tag that satisfies it under
// the package's `tag_pattern`); local `./` sources are emitted verbatim. Authoring-only keys (build, version, ref,
// subdir, tag_pattern, include_prerelease) never reach the output. The document itself comes from packages/plugin.
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  marketplaceJson,
  type CatalogDoc,
  type CatalogPlugin,
} from "../../plugin/src/marketplace.ts";
import { checkout, refs } from "./git.ts";
import {
  readManifest,
  type Manifest,
  type MarketplaceBlock,
  type MarketplacePackage,
} from "./manifest.ts";
import { parseDep, type Dep } from "./ref.ts";

export const LEGACY_FILE = "marketplace.yml";
/** Where each output format goes (relative to the project). */
export const OUTPUTS = {
  claude: ".claude-plugin/marketplace.json",
  copilot: ".github/plugin/marketplace.json",
} as const;
export type OutputName = keyof typeof OUTPUTS;

const BLOCK_KEYS = new Set([
  "name",
  "description",
  "version",
  "owner",
  "versioning",
  "build",
  "metadata",
  "packages",
  "plugins",
  "outputs",
  "pluginRoot",
]);
/** Keys a package entry may carry: authoring ones plus Claude plugin-entry fields passed through. */
const AUTHORING = [
  "name",
  "description",
  "source",
  "version",
  "ref",
  "subdir",
  "tag_pattern",
  "include_prerelease",
];
const PASS = [
  "author",
  "homepage",
  "repository",
  "license",
  "keywords",
  "category",
  "tags",
  "strict",
  "commands",
  "agents",
  "hooks",
  "mcpServers",
  "lspServers",
];
const PACKAGE_KEYS = new Set([...AUTHORING, ...PASS]);

export const isLocalSource = (s: string) =>
  s.startsWith("./") || s.startsWith("../");
export const isFullSha = (s?: string) => !!s && /^[0-9a-f]{40}$/.test(s);

/** `{name}` and `{version}` in a tag pattern. */
export const renderTag = (
  pattern: string,
  v: { name: string; version: string },
) => pattern.replaceAll("{name}", v.name).replaceAll("{version}", v.version);
/** The regex that captures `{version}` from tags following `pattern`. */
export function tagRegex(pattern: string, name: string): RegExp {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const body = pattern
    .split("{version}")
    .map((part) => esc(part).replaceAll(esc("{name}"), esc(name)))
    .join("(\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?(?:\\+[0-9A-Za-z.-]+)?)");
  return new RegExp(`^${body}$`);
}
const DEFAULT_PATTERNS = [
  "v{version}",
  "{version}",
  "{name}-v{version}",
  "{name}_v{version}",
  "{name}--v{version}",
];

/** The marketplace block of a manifest (packages: or plugins:), or undefined. */
export function block(m: Manifest): MarketplaceBlock | undefined {
  const b = m.marketplace as
    (MarketplaceBlock & { plugins?: MarketplacePackage[] }) | undefined;
  if (!b) return undefined;
  return { ...b, packages: b.packages ?? b.plugins ?? [] };
}

/** Schema problems of a block (empty = valid). */
export function validateBlock(b: unknown): string[] {
  const out: string[] = [];
  if (!b || typeof b !== "object" || Array.isArray(b))
    return ["marketplace: expected a mapping"];
  const o = b as MarketplaceBlock & Record<string, unknown>;
  for (const k of Object.keys(o))
    if (!BLOCK_KEYS.has(k)) out.push(`marketplace.${k}: unknown key`);
  if (!o.owner?.name) out.push("marketplace.owner.name: required");
  const strategy = o.versioning?.strategy;
  if (
    strategy &&
    !["lockstep", "tag_pattern", "per_package"].includes(strategy)
  )
    out.push(
      `marketplace.versioning.strategy: ${strategy} is not lockstep|tag_pattern|per_package`,
    );
  const pkgs = (o.packages ??
    (o as { plugins?: unknown }).plugins ??
    []) as MarketplacePackage[];
  if (!Array.isArray(pkgs))
    return [...out, "marketplace.packages: expected a list"];
  const seen = new Set<string>();
  pkgs.forEach((p, i) => {
    const at = `marketplace.packages[${i}]`;
    if (!p || typeof p !== "object")
      return out.push(`${at}: expected a mapping`);
    for (const k of Object.keys(p))
      if (!PACKAGE_KEYS.has(k)) out.push(`${at}.${k}: unknown key`);
    if (!p.name) out.push(`${at}.name: required`);
    else if (seen.has(p.name)) out.push(`${at}.name: duplicate ${p.name}`);
    else seen.add(p.name);
    if (!p.source || typeof p.source !== "string")
      return out.push(`${at}.source: required`);
    if (isLocalSource(p.source)) return;
    if (!p.version && !p.ref)
      out.push(`${at}: a remote package needs version or ref`);
    if (p.ref && /^[0-9a-f]{7,39}$/.test(p.ref))
      out.push(
        `${at}.ref: abbreviated SHA ${p.ref}; use the full 40 characters`,
      );
    try {
      const d = parseDep(p.source);
      if (d.kind !== "git")
        out.push(
          `${at}.source: ${p.source} is not owner/repo, host/owner/repo or a URL`,
        );
    } catch (e) {
      out.push(`${at}.source: ${(e as Error).message}`);
    }
  });
  return out;
}

export type Resolved = {
  pkg: MarketplacePackage;
  dep?: Dep;
  ref?: string;
  sha?: string;
  version?: string;
  tagPattern?: string;
  local: boolean;
};

const semverOf = (t: string) => t.replace(/^v/, "");

/** Versioned tags of a remote for `name` under `pattern` (default: the common layouts), newest first. */
export function versionsIn(
  all: Map<string, string>,
  name: string,
  pattern?: string,
  prerelease = false,
) {
  const patterns = pattern ? [pattern] : DEFAULT_PATTERNS;
  const out: { tag: string; version: string; sha: string }[] = [];
  for (const [r, sha] of all) {
    if (!r.startsWith("refs/tags/")) continue;
    const tag = r.slice(10);
    for (const p of patterns) {
      const v = tagRegex(p, name).exec(tag)?.[1];
      if (v && (prerelease || !v.includes("-"))) {
        out.push({ tag, version: v, sha });
        break;
      }
    }
  }
  return out.sort((a, b) => Bun.semver.order(b.version, a.version));
}

/** Resolve one package entry: local untouched, a ref to its commit, a version range to the best tag. */
export async function resolvePackage(
  p: MarketplacePackage,
  b: MarketplaceBlock,
  o: { offline?: boolean; includePrerelease?: boolean } = {},
): Promise<Resolved> {
  if (isLocalSource(p.source))
    return { pkg: p, local: true, version: p.version };
  const dep = parseDep(p.source);
  const tagPattern = p.tag_pattern ?? b.build?.tagPattern;
  if (o.offline) {
    if (p.ref)
      return {
        pkg: p,
        dep,
        local: false,
        ref: isFullSha(p.ref) ? undefined : p.ref,
        sha: isFullSha(p.ref) ? p.ref : undefined,
        tagPattern,
      };
    throw new Error(
      `${p.name}: version ${p.version} needs the network to pick a tag (drop --offline or pin ref:)`,
    );
  }
  const all = await refs(dep);
  if (p.ref) {
    if (isFullSha(p.ref)) {
      if (![...all.values()].includes(p.ref)) {
        // not advertised: fetch it to prove it exists

        await checkout(dep, { sha: p.ref, ref: p.ref });
      }
      return { pkg: p, dep, local: false, sha: p.ref, tagPattern };
    }
    const sha =
      all.get(`refs/tags/${p.ref}`) ??
      all.get(`refs/heads/${p.ref}`) ??
      all.get(p.ref);
    if (!sha)
      throw new Error(`${p.name}: ${p.source} has no tag or branch ${p.ref}`);
    return { pkg: p, dep, local: false, ref: p.ref, sha, tagPattern };
  }
  const range = p.version!;
  const hit = versionsIn(
    all,
    p.name,
    tagPattern,
    p.include_prerelease ?? o.includePrerelease,
  ).find((v) => Bun.semver.satisfies(v.version, range));
  if (!hit)
    throw new Error(
      `${p.name}: no tag of ${p.source} satisfies ${range}${tagPattern ? ` (tag_pattern ${tagPattern})` : ""}`,
    );
  return {
    pkg: p,
    dep,
    local: false,
    ref: hit.tag,
    sha: hit.sha,
    version: hit.version,
    tagPattern,
  };
}

const isGithub = (d: Dep) => d.host === "github.com";

/** The Claude marketplace source object of a resolved remote package. */
export function sourceOf(r: Resolved): unknown {
  if (r.local) return r.pkg.source;
  const d = r.dep!;
  const url = d.url!;
  const sub = r.pkg.subdir ?? d.path;
  const pins = {
    ...(r.ref && { ref: r.ref }),
    ...(r.sha && { sha: r.sha }),
    ...(r.tagPattern && r.pkg.version && { tag_pattern: r.tagPattern }),
  };
  if (sub) return { source: "git-subdir", url, path: sub, ...pins };
  if (isGithub(d)) return { source: "github", repo: d.repo, ...pins };
  return { source: "url", url, ...pins };
}

/** Compile the block into a catalog document (shared generator shape). */
export async function buildCatalog(
  m: Manifest,
  o: { offline?: boolean; includePrerelease?: boolean } = {},
): Promise<{ catalog: CatalogDoc; resolved: Resolved[]; errors: string[] }> {
  const b = block(m);
  if (!b)
    throw new Error(
      "apm.yml has no marketplace: block (agentkit apm marketplace init)",
    );
  const problems = validateBlock(m.marketplace);
  if (problems.length) throw new Error(problems.join("\n"));
  const resolved: Resolved[] = [];
  const errors: string[] = [];
  for (const p of b.packages ?? []) {
    try {
      resolved.push(await resolvePackage(p, b, o));
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  const plugins: CatalogPlugin[] = resolved.map((r) => {
    const pass = Object.fromEntries(
      Object.entries(r.pkg).filter(([k]) => PASS.includes(k)),
    );
    return {
      name: r.pkg.name,
      ...(r.pkg.description && { description: r.pkg.description }),
      ...(r.version && { version: r.version }),
      ...pass,
      source: sourceOf(r),
    };
  });
  const metadata: Record<string, unknown> = { ...(b.metadata ?? {}) };
  if (b.description && b.description !== m.description)
    metadata.description ??= b.description;
  if (b.version && b.version !== m.version) metadata.version ??= b.version;
  const catalog: CatalogDoc = {
    name: b.name ?? m.name,
    owner: b.owner,
    ...(Object.keys(metadata).length && { metadata }),
    plugins,
  };
  return { catalog, resolved, errors };
}

/** Output files the block selects: `outputs: {claude: {path}, copilot: {}}`, default claude only. */
export function outputs(
  b: MarketplaceBlock,
): { name: OutputName; path: string }[] {
  const sel = (b as { outputs?: Record<string, { path?: string } | null> })
    .outputs;
  if (!sel) return [{ name: "claude", path: OUTPUTS.claude }];
  return Object.entries(sel)
    .filter(([k]) => k in OUTPUTS)
    .map(([k, v]) => ({
      name: k as OutputName,
      path: v?.path ?? OUTPUTS[k as OutputName],
    }));
}

/** The `apm pack --check-versions` gate: local packages' apm.yml versions against the strategy. */
export async function checkVersions(
  m: Manifest,
  root: string,
): Promise<string[]> {
  const b = block(m);
  const strategy = b?.versioning?.strategy;
  if (!b || !strategy) return [];
  const want = b.version ?? m.version;
  const out: string[] = [];
  const tags = new Map<string, string>();
  for (const p of b.packages ?? []) {
    if (!isLocalSource(p.source)) continue;
    const pm = await readManifest(join(root, p.source)).catch(() => undefined);
    const v = pm?.version ?? p.version;
    if (!v) {
      out.push(`${p.name}: no version`);
      continue;
    }
    if (strategy === "lockstep" && v !== want)
      out.push(`${p.name}: version ${v}, marketplace ${want} (lockstep)`);
    if (strategy === "tag_pattern") {
      const tag = renderTag(
        p.tag_pattern ?? b.build?.tagPattern ?? "{name}-v{version}",
        { name: p.name, version: v },
      );
      if (tags.has(tag))
        out.push(`${p.name}: tag ${tag} collides with ${tags.get(tag)}`);
      tags.set(tag, p.name);
    }
  }
  return out;
}

/** Fold a legacy marketplace.yml into the manifest (returns the merged manifest; the caller writes and deletes). */
export async function migrate(root: string, m: Manifest): Promise<Manifest> {
  const legacy = join(root, LEGACY_FILE);
  if (!existsSync(legacy)) throw new Error(`no ${LEGACY_FILE} to migrate`);
  if (m.marketplace)
    throw new Error(
      `both ${LEGACY_FILE} and apm.yml marketplace: exist; remove one`,
    );
  const y = Bun.YAML.parse(await Bun.file(legacy).text()) as Record<
    string,
    unknown
  >;
  const { plugins, packages, ...rest } = y ?? {};
  const b = {
    ...rest,
    packages: packages ?? plugins ?? [],
  } as MarketplaceBlock;
  if (b.name === m.name) delete b.name;
  const problems = validateBlock(b);
  if (problems.length)
    throw new Error(`${LEGACY_FILE}: ${problems.join("; ")}`);
  return { ...m, marketplace: b };
}

/** The marketplace.json text of a manifest (no files written). */
export async function render(m: Manifest, o: { offline?: boolean } = {}) {
  const { catalog, errors } = await buildCatalog(m, o);
  if (errors.length) throw new Error(errors.join("\n"));
  return marketplaceJson(catalog);
}
