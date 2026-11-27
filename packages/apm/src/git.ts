// Git through the git CLI (Bun.$): resolve a ref to a commit with ls-remote, and materialize one commit per
// repository into the cache (<cache>/apm/git/<host>/<repo>/<sha>, .git removed). A cached commit is never refetched.
import { $ } from "bun";
import { existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { credential, gitEnv } from "./auth.ts";
import { isSha, type Dep } from "./ref.ts";
import { bool, cache } from "./store.ts";

export class GitError extends Error {}

const sshUrl = (d: Dep) => (d.host ? `git@${d.host}:${d.repo}.git` : d.url!);

/** The clone URL for a git dependency (SSH when `prefer-ssh` is set and the dependency was shorthand). */
export function cloneUrl(d: Dep): string {
  if (
    typeof d.decl === "string" &&
    !/^[a-z]+:\/\/|@/.test(d.decl) &&
    bool("prefer-ssh")
  )
    return sshUrl(d);
  return d.url!;
}

async function env(d: Dep) {
  const host = d.host ?? "";
  return {
    ...process.env,
    ...gitEnv(
      host,
      host && bool("github-auth-first") ? await credential(host) : undefined,
    ),
  };
}

async function git(
  args: string[],
  o: { cwd?: string; env?: Record<string, string | undefined> } = {},
) {
  const r = await $`git ${args}`
    .cwd(o.cwd ?? process.cwd())
    .env(o.env ?? process.env)
    .quiet()
    .nothrow();
  if (r.exitCode)
    throw new GitError(
      `git ${args.filter((a) => !a.startsWith("http.")).join(" ")}: ${r.stderr.toString().trim()}`,
    );
  return r.stdout.toString();
}

export type Remote = { sha: string; ref: string };

/** Every ref of a remote: `refs/heads/x`, `refs/tags/x` (peeled), `HEAD`. */
export async function refs(d: Dep): Promise<Map<string, string>> {
  const out = await git(["ls-remote", cloneUrl(d)], { env: await env(d) });
  const map = new Map<string, string>();
  for (const line of out.split("\n")) {
    const [sha, name] = line.split("\t");
    if (!sha || !name) continue;
    if (name.endsWith("^{}")) map.set(name.slice(0, -3), sha);
    else if (!map.has(name)) map.set(name, sha);
  }
  return map;
}

/** Resolve the dependency's ref (default HEAD) to a commit. A full SHA resolves to itself without network. */
export async function resolveRef(d: Dep): Promise<Remote> {
  const ref = d.ref;
  if (ref && /^[0-9a-f]{40}$/i.test(ref))
    return { sha: ref.toLowerCase(), ref };
  const all = await refs(d);
  if (!ref) {
    const sha = all.get("HEAD");
    if (!sha) throw new GitError(`${d.url}: no HEAD`);
    return { sha, ref: "HEAD" };
  }
  const exact = ref.startsWith("refs/") ? all.get(ref) : undefined;
  const branch = all.get(`refs/heads/${ref}`);
  const tag = all.get(`refs/tags/${ref}`);
  const sha = exact ?? tag ?? branch;
  if (sha) return { sha, ref };
  if (isSha(ref)) {
    const hit = [...new Set(all.values())].filter((s) =>
      s.startsWith(ref.toLowerCase()),
    );
    if (hit.length === 1) return { sha: hit[0]!, ref };
    return { sha: ref.toLowerCase(), ref }; // a commit no ref points at: fetched by prefix below
  }
  throw new GitError(`${d.url}: no branch or tag ${ref}`);
}

/** Tags of a remote, newest semver first is the caller's business. */
export async function tags(d: Dep): Promise<string[]> {
  return [...(await refs(d)).keys()]
    .filter((k) => k.startsWith("refs/tags/"))
    .map((k) => k.slice(10));
}

const slot = (d: Dep) =>
  join(cache(), "git", d.host || "file", ...d.repo!.toLowerCase().split("/"));

/** The repository at `sha` as a directory (cached). Short SHAs are fetched by their ref and checked. */
export async function checkout(
  d: Dep,
  remote: Remote,
): Promise<{ dir: string; sha: string }> {
  const base = slot(d);
  if (remote.sha.length === 40 && existsSync(join(base, remote.sha)))
    return { dir: join(base, remote.sha), sha: remote.sha };
  await mkdir(base, { recursive: true });
  const tmp = join(base, `.tmp-${process.pid}-${Date.now()}`);
  await mkdir(tmp);
  try {
    const e = await env(d);
    await git(["init", "-q"], { cwd: tmp });
    const want =
      remote.sha.length === 40
        ? remote.sha
        : remote.ref === "HEAD"
          ? "HEAD"
          : remote.ref;
    try {
      await git(["fetch", "-q", "--depth", "1", cloneUrl(d), want], {
        cwd: tmp,
        env: e,
      });
    } catch (err) {
      if (want !== remote.sha) throw err;
      // servers that refuse unadvertised SHAs: fetch everything, then pick the commit
      await git(
        [
          "fetch",
          "-q",
          cloneUrl(d),
          "+refs/heads/*:refs/remotes/origin/*",
          "+refs/tags/*:refs/tags/*",
        ],
        {
          cwd: tmp,
          env: e,
        },
      );
    }
    const target = want === remote.sha ? remote.sha : "FETCH_HEAD";
    await git(["-c", "advice.detachedHead=false", "checkout", "-q", target], {
      cwd: tmp,
    });
    const sha = (await git(["rev-parse", "HEAD"], { cwd: tmp })).trim();
    if (!sha.startsWith(remote.sha.slice(0, 7)))
      throw new GitError(
        `${d.url}@${remote.ref}: fetched ${sha}, expected ${remote.sha}`,
      );
    await rm(join(tmp, ".git"), { recursive: true, force: true });
    const dir = join(base, sha);
    if (existsSync(dir)) await rm(tmp, { recursive: true, force: true });
    else await rename(tmp, dir);
    return { dir, sha };
  } catch (e) {
    await rm(tmp, { recursive: true, force: true });
    throw e;
  }
}
