#!/usr/bin/env bun
// Detect canonical-owner touches and verify shepherd completion evidence.
//
// Standalone skill artifact: depends only on Bun and a PATH-resolved git. Every git call passes
// --no-replace-objects: refs/replace entries are local, mutable indirections that would let show/diff/ls-tree
// inspect substituted content while rev-parse and the report still name the original commit.
import { resolve } from "node:path";
import { parseArgs } from "node:util";

export const TABLE_START = "<!-- canonical-owner-table:v1 -->";
export const TABLE_END = "<!-- /canonical-owner-table -->";
const TABLE_HEADER = ["Decision / fact", "Canonical owner", "Owner path selectors"];
export const REPORT_VERSION = "1";
export const EVIDENCE_VERSION = "2";
export const DEFAULT_OWNER_TABLE = ".apm/instructions/architecture.instructions.md";
export const REGISTRY_ROOT = ".apm/architecture/owners";
export const REGISTRY_INDEX = `${REGISTRY_ROOT}/index.json`;
const REGISTRY_VERSION = 1;
const INDEX_FIELDS = new Set(["version", "shards"]);
const SHARD_FIELDS = new Set(["version", "owners"]);
const OWNER_FIELDS = new Set(["id", "decision", "owner", "selectors", "guards"]);
const KEBAB_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SHARD_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*\.json$/;
const OWNER_CLASSIFICATIONS = new Set(["owner-extension", "new-owner", "split-authority-repair"]);

/** Raised when owner detection or evidence verification must fail closed. */
export class GateError extends Error {}

/** One parsed row from the canonical architecture owner table. */
export type OwnerRow = {
  id: string;
  decision: string;
  owner: string;
  selectors: string[];
  guards: string[];
  source_paths: string[];
};
type Report = {
  version: string;
  owner_table: string;
  owner_table_sha256: string;
  base_sha: string;
  head_sha: string;
  changed_files: string[];
  touched_owners: { decision: string; owner: string; selectors: string[]; matched_files: string[] }[];
};

const py = (s: unknown) =>
  typeof s === "string" ? `'${s.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'` : String(s);
const isAscii = (s: string) => /^[\x00-\x7f]*$/.test(s);
const sha256 = (s: string | Uint8Array) => new Bun.CryptoHasher("sha256").update(s).digest("hex");
const uniq = <T>(xs: T[]) => [...new Set(xs)];
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** JSON as Python's json.dumps(sort_keys=True, ensure_ascii=True) writes it, compact or indented. */
export function pyJson(v: unknown, o: { indent?: number; compact?: boolean } = {}, depth = 0): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "string")
    return JSON.stringify(v).replace(/[\u0080-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  if (typeof v !== "object") return JSON.stringify(v);
  const pad = o.indent === undefined ? "" : `\n${" ".repeat(o.indent * (depth + 1))}`;
  const end = o.indent === undefined ? "" : `\n${" ".repeat(o.indent * depth)}`;
  const sep = o.compact || o.indent !== undefined ? "," : ", ";
  const colon = o.compact ? ":" : ": ";
  const items = Array.isArray(v)
    ? v.map((x) => pyJson(x, o, depth + 1))
    : Object.keys(v)
        .sort(cmp)
        .map((k) => `${pyJson(k)}${colon}${pyJson((v as Record<string, unknown>)[k], o, depth + 1)}`);
  const [open, close] = Array.isArray(v) ? ["[", "]"] : ["{", "}"];
  return items.length ? `${open}${pad}${items.join(`${sep}${pad}`)}${end}${close}` : `${open}${close}`;
}

/** Python fnmatch.fnmatchcase: `*` and `?` cross `/`, `[seq]`/`[!seq]` sets, case-sensitive, whole string. */
export function fnmatchcase(name: string, pat: string): boolean {
  let re = "";
  for (let i = 0; i < pat.length; i++) {
    const c = pat[i]!;
    if (c === "*") re += "[\\s\\S]*";
    else if (c === "?") re += "[\\s\\S]";
    else if (c === "[") {
      let j = i + 1;
      if (pat[j] === "!") j++;
      if (pat[j] === "]") j++;
      while (j < pat.length && pat[j] !== "]") j++;
      if (j >= pat.length) re += "\\[";
      else {
        let set = pat.slice(i + 1, j);
        i = j;
        if (!set) {
          re += "(?!)";
          continue;
        }
        set = set.replaceAll("\\", "\\\\").replaceAll("]", "\\]"); // a leading `]` is literal (JS `[]` is empty)
        if (set === "!") re += "[\\s\\S]";
        else re += `[${set[0] === "!" ? `^${set.slice(1)}` : set[0] === "^" ? `\\${set}` : set}]`;
      }
    } else re += c.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  }
  return new RegExp(`^(?:${re})$`).test(name);
}

let gitExecutable: string | undefined;
function git(repoRoot: string, args: string[]): Uint8Array {
  gitExecutable ??= Bun.which("git") ?? undefined;
  if (!gitExecutable) throw new GateError("git executable not found on PATH");
  const command = [gitExecutable, "--no-replace-objects", "-C", repoRoot, ...args];
  const r = Bun.spawnSync(command, { stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new GateError(`${command.join(" ")} failed: ${r.stderr.toString().trim()}`);
  return r.stdout;
}
const gitText = (root: string, args: string[]) => new TextDecoder().decode(git(root, args));

/** Resolve revision to a full commit SHA. */
const resolveRevision = (root: string, revision: string) =>
  gitText(root, ["rev-parse", "--verify", `${revision}^{commit}`]).trim();
/** Read one file from an exact commit. */
const fileAtRevision = (root: string, sha: string, path: string) => git(root, ["show", `${sha}:${path}`]);

function decodeAscii(content: Uint8Array, message: string): string {
  if (content.some((b) => b > 0x7f)) throw new GateError(message);
  return new TextDecoder().decode(content);
}

/** Python str.splitlines() for ASCII text. */
const splitlines = (text: string) => {
  const lines = text.split(/\r\n|[\n\r\v\f\x1c\x1d\x1e]/);
  if (lines.at(-1) === "") lines.pop();
  return lines;
};

/** Split a simple Markdown table row into stripped cells. */
function splitRow(line: string): string[] {
  if (!line.startsWith("|") || !line.endsWith("|")) throw new GateError(`malformed owner-table row: ${py(line)}`);
  return line
    .slice(1, -1)
    .split("|")
    .map((c) => c.trim());
}

/** Reject selectors that are unsafe, ambiguous, or non-portable. */
export function validateSelector(selector: string) {
  if (!selector || !isAscii(selector) || [...selector].some((c) => c.charCodeAt(0) < 32))
    throw new GateError(`invalid owner path selector: ${py(selector)}`);
  // PurePosixPath parts: empty and `.` components collapse, `..` stays
  const parts = selector.split("/").filter((p) => p !== "" && p !== ".");
  if (selector.startsWith("/") || parts.includes("..") || selector.startsWith("./") || selector.includes("//"))
    throw new GateError(`owner path selector must be repository-relative: ${py(selector)}`);
  if (selector.endsWith("/") || selector.includes("\\"))
    throw new GateError(`owner path selector must use a file-oriented POSIX pattern: ${py(selector)}`);
}

/** Parse the one canonical owner table, rejecting any structural drift. */
export function parseOwnerTable(content: Uint8Array, sourcePath = DEFAULT_OWNER_TABLE): OwnerRow[] {
  const lines = splitlines(decodeAscii(content, "canonical owner table must be printable ASCII"));
  if (lines.filter((l) => l === TABLE_START).length !== 1 || lines.filter((l) => l === TABLE_END).length !== 1)
    throw new GateError("canonical owner table markers are missing or duplicated");
  const start = lines.indexOf(TABLE_START);
  const end = lines.indexOf(TABLE_END);
  if (end <= start + 2) throw new GateError("canonical owner table is empty");
  const tableLines = lines
    .slice(start + 1, end)
    .map((l) => l.trim())
    .filter(Boolean);
  if (tableLines.length < 3) throw new GateError("canonical owner table has no data rows");
  if (!Bun.deepEquals(splitRow(tableLines[0]!), TABLE_HEADER))
    throw new GateError("canonical owner table header drifted");
  const delimiter = splitRow(tableLines[1]!);
  if (delimiter.length !== TABLE_HEADER.length || delimiter.some((c) => !/^:?-{3,}:?$/.test(c)))
    throw new GateError("canonical owner table delimiter drifted");

  const rows: OwnerRow[] = [];
  const decisions = new Set<string>();
  const seen = new Set<string>();
  for (const line of tableLines.slice(2)) {
    const cells = splitRow(line);
    if (cells.length !== TABLE_HEADER.length)
      throw new GateError(`canonical owner table row has ${cells.length} cells, expected 3`);
    const [decision, owner, selectorCell] = cells as [string, string, string];
    if (!decision || !owner) throw new GateError("canonical owner table decision and owner must be non-empty");
    if (decisions.has(decision)) throw new GateError(`duplicate canonical owner decision: ${decision}`);
    const parts = selectorCell.split(";");
    if (parts.some((p) => !p.trim())) throw new GateError(`canonical owner row has no selectors: ${decision}`);
    const selectors = parts.map((p) => {
      let s = p.trim();
      if (s.startsWith("`") || s.endsWith("`")) {
        if (!(s.startsWith("`") && s.endsWith("`") && s.length > 2))
          throw new GateError(`malformed owner path selector: ${py(s)}`);
        s = s.slice(1, -1);
      }
      if (s.includes("`")) throw new GateError(`malformed owner path selector: ${py(s)}`);
      return s;
    });
    for (const s of selectors) {
      validateSelector(s);
      if (seen.has(s)) throw new GateError(`duplicate canonical owner selector: ${s}`);
      seen.add(s);
    }
    decisions.add(decision);
    rows.push({ id: `legacy-${sha256(decision)}`, decision, owner, selectors, guards: [], source_paths: [sourcePath] });
  }
  return rows;
}

/** Strict JSON: like JSON.parse, but a duplicate field name in any object is an error. */
export function parseStrictJson(text: string): unknown {
  let i = 0;
  const ws = () => {
    while (i < text.length && " \t\n\r".includes(text[i]!)) i++;
  };
  const fail = (msg: string): never => {
    throw new SyntaxError(msg);
  };
  const str = () => {
    const m = /^"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/.exec(text.slice(i));
    if (!m) fail("Invalid string");
    i += m![0].length;
    return JSON.parse(m![0]) as string;
  };
  const value = (): unknown => {
    ws();
    const c = text[i];
    if (c === "{") {
      i++;
      const out: Record<string, unknown> = {};
      ws();
      if (text[i] === "}") return (i++, out);
      for (;;) {
        ws();
        if (text[i] !== '"') fail("Expecting property name enclosed in double quotes");
        const k = str();
        if (Object.hasOwn(out, k)) throw new GateError(`duplicate JSON field: ${k}`);
        ws();
        if (text[i++] !== ":") fail("Expecting ':' delimiter");
        out[k] = value();
        ws();
        if (text[i] === ",") i++;
        else if (text[i] === "}") return (i++, out);
        else fail("Expecting ',' delimiter");
      }
    }
    if (c === "[") {
      i++;
      const out: unknown[] = [];
      ws();
      if (text[i] === "]") return (i++, out);
      for (;;) {
        out.push(value());
        ws();
        if (text[i] === ",") i++;
        else if (text[i] === "]") return (i++, out);
        else fail("Expecting ',' delimiter");
      }
    }
    if (c === '"') return str();
    const m = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i));
    if (!m) fail("Expecting value");
    i += m![0].length;
    return JSON.parse(m![0]);
  };
  const v = value();
  ws();
  if (i < text.length) fail("Extra data");
  return v;
}

/** Decode one strict printable-ASCII registry document. */
function loadRegistryJson(content: Uint8Array, label: string): unknown {
  const text = decodeAscii(content, `${label} must be printable ASCII`);
  if ([...text].some((c) => c.charCodeAt(0) < 32 && !"\t\n\r".includes(c)))
    throw new GateError(`${label} must be printable ASCII`);
  try {
    return parseStrictJson(text);
  } catch (e) {
    if (e instanceof GateError) throw e;
    throw new GateError(`${label} is malformed JSON: ${(e as Error).message}`);
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
function mapping(v: unknown, label: string): Record<string, unknown> {
  if (!isObj(v)) throw new GateError(`${label} must be an object`);
  return v;
}
function exactFields(v: Record<string, unknown>, expected: Set<string>, label: string) {
  const unknown = Object.keys(v)
    .filter((k) => !expected.has(k))
    .sort(cmp);
  const missing = [...expected].filter((k) => !Object.hasOwn(v, k)).sort(cmp);
  if (unknown.length) throw new GateError(`${label} has unknown fields: ${unknown.join(", ")}`);
  if (missing.length) throw new GateError(`${label} is missing fields: ${missing.join(", ")}`);
}
function registryVersion(v: unknown, label: string) {
  if (typeof v !== "number" || !Number.isInteger(v) || v !== REGISTRY_VERSION)
    throw new GateError(`${label}.version must be ${REGISTRY_VERSION}`);
}
function registryString(v: unknown, label: string): string {
  if (typeof v !== "string" || !v || v !== v.trim()) throw new GateError(`${label} must be a non-empty trimmed string`);
  if ([...v].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) > 126))
    throw new GateError(`${label} must be printable ASCII`);
  return v;
}
function registryStrings(v: unknown, label: string): string[] {
  if (!Array.isArray(v) || !v.length) throw new GateError(`${label} must be a non-empty array`);
  const items = v.map((x) => registryString(x, `${label}[]`));
  if (new Set(items).size !== items.length) throw new GateError(`${label} contains duplicates`);
  return items;
}

/** Hash normalized ownership semantics, independent of formatting and order. */
export function semanticOwnerHash(rows: OwnerRow[]): string {
  const owners = [...rows]
    .sort((a, b) => cmp(a.id, b.id))
    .map((r) => ({
      id: r.id,
      decision: r.decision,
      owner: r.owner,
      selectors: [...r.selectors].sort(cmp),
      guards: [...r.guards].sort(cmp),
    }));
  return sha256(pyJson({ version: REGISTRY_VERSION, owners }, { compact: true }));
}

/** Parse and validate a complete exact-revision owner registry. */
export function parseOwnerRegistry(
  indexContent: Uint8Array,
  shardContents: Map<string, Uint8Array>,
  trackedFiles: string[],
): [OwnerRow[], string] {
  const index = mapping(loadRegistryJson(indexContent, "index.json"), "index.json");
  exactFields(index, INDEX_FIELDS, "index.json");
  registryVersion(index.version, "index.json");
  const shards = registryStrings(index.shards, "index.json.shards");
  for (const s of shards)
    if (!SHARD_NAME.test(s) || s === "index.json") throw new GateError(`invalid registry shard name: ${py(s)}`);
  const missing = shards.filter((s) => !shardContents.has(s)).sort(cmp);
  const unlisted = [...shardContents.keys()].filter((s) => !shards.includes(s)).sort(cmp);
  if (missing.length) throw new GateError(`missing registry shards: ${uniq(missing).join(", ")}`);
  if (unlisted.length) throw new GateError(`unlisted registry shards: ${unlisted.join(", ")}`);

  const rows: OwnerRow[] = [];
  const ids = new Set<string>();
  const decisions = new Set<string>();
  const selectors = new Set<string>();
  const guardOwners = new Map<string, string>();
  for (const shard of shards) {
    const doc = mapping(loadRegistryJson(shardContents.get(shard)!, shard), shard);
    exactFields(doc, SHARD_FIELDS, shard);
    registryVersion(doc.version, shard);
    const rawOwners = doc.owners;
    if (!Array.isArray(rawOwners) || !rawOwners.length)
      throw new GateError(`${shard}.owners must be a non-empty array`);
    rawOwners.forEach((raw, n) => {
      const label = `${shard}.owners[${n}]`;
      const item = mapping(raw, label);
      exactFields(item, OWNER_FIELDS, label);
      const id = registryString(item.id, `${label}.id`);
      if (!KEBAB_ID.test(id)) throw new GateError(`${label}.id must be a stable kebab-case ID`);
      const decision = registryString(item.decision, `${label}.decision`);
      const owner = registryString(item.owner, `${label}.owner`);
      const rowSelectors = registryStrings(item.selectors, `${label}.selectors`);
      const guards = registryStrings(item.guards, `${label}.guards`);
      for (const g of guards) {
        if (!KEBAB_ID.test(g)) throw new GateError(`${label}.guards[] must be a stable kebab-case ID`);
        const assigned = guardOwners.get(g);
        if (assigned !== undefined && assigned !== id)
          throw new GateError(`guard ID assigned to multiple owners: ${g} (${assigned}, ${id})`);
        guardOwners.set(g, id);
      }
      if (ids.has(id)) throw new GateError(`duplicate canonical owner ID: ${id}`);
      if (decisions.has(decision)) throw new GateError(`duplicate canonical owner decision: ${decision}`);
      for (const s of rowSelectors) {
        validateSelector(s);
        if (selectors.has(s)) throw new GateError(`duplicate canonical owner selector: ${s}`);
        selectors.add(s);
      }
      ids.add(id);
      decisions.add(decision);
      rows.push({ id, decision, owner, selectors: rowSelectors, guards, source_paths: [`${REGISTRY_ROOT}/${shard}`] });
    });
  }
  validateSelectorMatches(rows, trackedFiles, "registry");
  rows.sort((a, b) => cmp(a.id, b.id));
  return [rows, semanticOwnerHash(rows)];
}

const suffix = (path: string) => {
  const name = path.split("/").at(-1)!;
  const i = name.lastIndexOf(".");
  return i > 0 && i < name.length - 1 ? name.slice(i) : "";
};

/** Load JSON ownership when present, otherwise exact-revision legacy Markdown. */
function ownershipAtRevision(
  root: string,
  sha: string,
  ownerTable: string,
  tracked: string[],
): [OwnerRow[], string, boolean] {
  const prefix = `${REGISTRY_ROOT}/`;
  const artifacts = tracked.filter((p) => p.startsWith(prefix));
  if (!tracked.includes(REGISTRY_INDEX)) {
    if (artifacts.length)
      throw new GateError(
        `canonical owner registry artifacts exist without ${REGISTRY_INDEX}: ${artifacts.join(", ")}`,
      );
    const rows = parseOwnerTable(fileAtRevision(root, sha, ownerTable), ownerTable);
    validateSelectorMatches(rows, tracked);
    return [rows, semanticOwnerHash(rows), false];
  }
  const indexContent = fileAtRevision(root, sha, REGISTRY_INDEX);
  const shardPaths = uniq(artifacts.filter((p) => suffix(p).toLowerCase() === ".json" && p !== REGISTRY_INDEX)).sort(
    cmp,
  );
  const shards = new Map(shardPaths.map((p) => [p.slice(prefix.length), fileAtRevision(root, sha, p)] as const));
  const [rows, hash] = parseOwnerRegistry(indexContent, shards, tracked);
  return [rows, hash, true];
}

const utf8 = new TextDecoder("utf-8", { fatal: true });
function splitZ(out: Uint8Array): Uint8Array[] {
  const tokens: Uint8Array[] = [];
  let start = 0;
  for (let i = 0; i <= out.length; i++)
    if (i === out.length || out[i] === 0) {
      if (i > start) tokens.push(out.subarray(start, i));
      start = i + 1;
    }
  return tokens;
}

/** Every changed path, including both rename/copy endpoints. */
function changedFiles(root: string, base: string, head: string): string[] {
  const tokens = splitZ(
    git(root, ["diff", "--name-status", "-z", "--find-copies=50%", "--find-copies-harder", base, head]),
  );
  const paths = new Set<string>();
  let i = 0;
  while (i < tokens.length) {
    const status = new TextDecoder().decode(tokens[i]!);
    i++;
    const n = status[0] === "C" || status[0] === "R" ? 2 : 1;
    if (i + n > tokens.length) throw new GateError("git diff emitted a truncated name-status record");
    for (const t of tokens.slice(i, i + n)) {
      try {
        paths.add(utf8.decode(t));
      } catch {
        throw new GateError("changed paths must be valid UTF-8");
      }
    }
    i += n;
  }
  return [...paths].sort(cmp);
}

/** Sorted repository-relative files present at the exact head. */
const trackedFiles = (root: string, sha: string) =>
  splitZ(git(root, ["ls-tree", "-r", "--name-only", "-z", sha]))
    .map((t) => utf8.decode(t))
    .sort(cmp);

/** Reject stale selectors and files claimed by multiple owners. */
export function validateSelectorMatches(rows: OwnerRow[], tracked: string[], source = "canonical owner") {
  for (const row of rows)
    for (const s of row.selectors)
      if (!tracked.some((p) => fnmatchcase(p, s))) {
        if (source === "canonical owner")
          throw new GateError(`canonical owner selector matches no exact-head file: ${s}`);
        throw new GateError(`${source} selector matches no exact-revision file: ${s}`);
      }
  for (const path of tracked) {
    const ids = rows
      .filter((r) => r.selectors.some((s) => fnmatchcase(path, s)))
      .map((r) => r.id)
      .sort(cmp);
    if (ids.length > 1)
      throw new GateError(`${source} file matches selectors from multiple owners: ${path} (${ids.join(", ")})`);
  }
}

/** Combine exact-base and exact-head selectors without losing removed owners. */
function combinedOwnerRows(baseRows: OwnerRow[], headRows: OwnerRow[]): OwnerRow[] {
  const baseById = new Map(baseRows.map((r) => [r.id, r]));
  const headIds = new Set(headRows.map((r) => r.id));
  return [
    ...headRows.map((h) => {
      const b = baseById.get(h.id);
      return {
        ...h,
        selectors: uniq([...(b?.selectors ?? []), ...h.selectors]),
        source_paths: uniq([...(b?.source_paths ?? []), ...h.source_paths]),
      };
    }),
    ...baseRows.filter((r) => !headIds.has(r.id)),
  ];
}

/** Stable owner IDs whose registry semantics differ across revisions. */
function changedOwnerIds(baseRows: OwnerRow[], headRows: OwnerRow[]): Set<string> {
  const base = new Map(baseRows.map((r) => [r.id, r]));
  const head = new Map(headRows.map((r) => [r.id, r]));
  const norm = (r?: OwnerRow) =>
    r ? JSON.stringify([r.decision, r.owner, [...r.selectors].sort(cmp), [...r.guards].sort(cmp)]) : null;
  return new Set(
    [...new Set([...base.keys(), ...head.keys()])].filter((id) => norm(base.get(id)) !== norm(head.get(id))),
  );
}

/** Build the deterministic owner-touch report for an exact revision pair. */
export function buildReport(root: string, base: string, head: string, ownerTable = DEFAULT_OWNER_TABLE): Report {
  const baseSha = resolveRevision(root, base);
  const headSha = resolveRevision(root, head);
  const [baseRows, , baseRegistry] = ownershipAtRevision(root, baseSha, ownerTable, trackedFiles(root, baseSha));
  const [headRows, headHash, headRegistry] = ownershipAtRevision(
    root,
    headSha,
    ownerTable,
    trackedFiles(root, headSha),
  );
  if (baseRegistry && !headRegistry) throw new GateError("head revision removed the canonical owner registry");
  const ownerRows = combinedOwnerRows(baseRows, headRows);
  const changedIds = changedOwnerIds(baseRows, headRows);
  const changed = changedFiles(root, baseSha, headSha);
  const changedSet = new Set(changed);
  const touched: Report["touched_owners"] = [];
  const touchedIndex = new Map<string, number>();
  for (const row of ownerRows) {
    const matched = new Set(changed.filter((p) => row.selectors.some((s) => fnmatchcase(p, s))));
    // Metadata-only edits are owner touches too: attribute only the artifact(s) that carried this row at base/head.
    if (changedIds.has(row.id)) for (const p of row.source_paths) if (changedSet.has(p)) matched.add(p);
    if (!matched.size) continue;
    const k = JSON.stringify([row.decision, row.owner, row.selectors]);
    const at = touchedIndex.get(k);
    if (at !== undefined) {
      touched[at]!.matched_files = [...new Set([...touched[at]!.matched_files, ...matched])].sort(cmp);
      continue;
    }
    touchedIndex.set(k, touched.length);
    touched.push({
      decision: row.decision,
      owner: row.owner,
      selectors: [...row.selectors],
      matched_files: [...matched].sort(cmp),
    });
  }
  return {
    version: REPORT_VERSION,
    owner_table: ownerTable,
    owner_table_sha256: headHash,
    base_sha: baseSha,
    head_sha: headSha,
    changed_files: changed,
    touched_owners: touched,
  };
}

function list(v: unknown, field: string): unknown[] {
  if (!Array.isArray(v)) throw new GateError(`${field} must be an array`);
  return v;
}

/** Verify terminal functional evidence against a freshly derived report. */
export function verifyCompletion(completion: Record<string, unknown>, expected: Report): Record<string, unknown> {
  const status = completion.status;
  if (status === "blocked" || status === "superseded")
    return { verified: true, terminal_evidence_required: false, status };
  if (status !== "ready-to-merge" && status !== "advisory-with-deferred")
    throw new GateError(`unsupported completion status: ${status === undefined ? "None" : py(status)}`);
  const evidence = mapping(completion.architecture_evidence, "architecture_evidence");
  if (evidence.version !== EVIDENCE_VERSION)
    throw new GateError(`architecture_evidence.version must be ${py(EVIDENCE_VERSION)}`);
  const embedded = mapping(evidence.owner_touch_report, "architecture_evidence.owner_touch_report");
  if (!Bun.deepEquals(embedded, expected))
    throw new GateError("owner_touch_report does not match fresh exact-head detection");
  const touched = new Set(expected.touched_owners.map((t) => t.decision));
  if (touched.size && !OWNER_CLASSIFICATIONS.has(evidence.classification as string))
    throw new GateError(
      "classification self-exempts a deterministic owner touch; use owner-extension, new-owner, or split-authority-repair",
    );
  const tests = list(evidence.functional_tests, "architecture_evidence.functional_tests");
  const covered = new Set<string>();
  const seen = new Set<string>();
  tests.forEach((item, n) => {
    const t = mapping(item, `functional_tests[${n}]`);
    const id = t.test_id;
    if (typeof id !== "string" || !id.trim()) throw new GateError(`functional_tests[${n}].test_id must be non-empty`);
    if (seen.has(id)) throw new GateError(`duplicate functional test id: ${id}`);
    seen.add(id);
    if (t.outcome !== "passed") throw new GateError(`functional test ${py(id)} did not pass`);
    if (t.head_sha !== expected.head_sha) throw new GateError(`functional test ${py(id)} was not run at exact head`);
    for (const f of ["command", "run_evidence"]) {
      const v = t[f];
      if (typeof v !== "string" || !v.trim()) throw new GateError(`functional test ${py(id)} has no ${f}`);
    }
    for (const d of list(t.owner_decisions, `functional_tests[${n}].owner_decisions`)) {
      if (typeof d !== "string" || !d.trim())
        throw new GateError(`functional test ${py(id)} has an invalid owner decision`);
      if (!touched.has(d)) throw new GateError(`functional test ${py(id)} cites untouched owner decision ${py(d)}`);
      covered.add(d);
    }
  });
  const missing = [...touched].filter((d) => !covered.has(d)).sort(cmp);
  if (missing.length)
    throw new GateError(`missing executed functional evidence for owner decisions: ${missing.join(", ")}`);
  return {
    verified: true,
    terminal_evidence_required: true,
    status,
    owner_table_sha256: expected.owner_table_sha256,
    touched_owner_count: touched.size,
    functional_test_ids: [...seen].sort(cmp),
  };
}

const USAGE =
  "usage: owner_touch_gate.ts {detect,verify} --base BASE --head HEAD [--repo-root REPO_ROOT] [--owner-table OWNER_TABLE] [--completion COMPLETION]";

/** Run detection or verification with JSON stdout and diagnostics stderr. */
export async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === "-h" || command === "--help") {
    console.log(
      `${USAGE}\n\nDetect canonical-owner touches from exact git revisions or verify a autopilot-pr-merge-worker completion return against fresh detection.`,
    );
    return 0;
  }
  let values: Record<string, string | boolean | undefined>;
  try {
    if (command !== "detect" && command !== "verify")
      throw new Error(`argument command: invalid choice: ${py(command ?? "")} (choose from 'detect', 'verify')`);
    ({ values } = parseArgs({
      args: rest,
      options: {
        "repo-root": { type: "string", default: "." },
        base: { type: "string" },
        head: { type: "string" },
        "owner-table": { type: "string", default: DEFAULT_OWNER_TABLE },
        ...(command === "verify" && { completion: { type: "string" } }),
      },
    }));
    const required = ["base", "head", ...(command === "verify" ? ["completion"] : [])].filter(
      (k) => values[k] === undefined,
    );
    if (required.length)
      throw new Error(`the following arguments are required: ${required.map((k) => `--${k}`).join(", ")}`);
  } catch (e) {
    console.error(`${USAGE}\nowner_touch_gate.ts: error: ${(e as Error).message}`);
    return 2;
  }
  let result: unknown;
  try {
    const report = buildReport(
      resolve(String(values["repo-root"])),
      String(values.base),
      String(values.head),
      String(values["owner-table"]),
    );
    if (command === "detect") result = report;
    else
      result = verifyCompletion(
        mapping(JSON.parse(await Bun.file(String(values.completion)).text()), "completion"),
        report,
      );
  } catch (e) {
    console.error(`[x] owner-touch gate failed: ${(e as Error).message}`);
    return 1;
  }
  process.stdout.write(`${pyJson(result, { indent: 2 })}\n`);
  return 0;
}

if (import.meta.main) process.exitCode = await main(Bun.argv.slice(2));
