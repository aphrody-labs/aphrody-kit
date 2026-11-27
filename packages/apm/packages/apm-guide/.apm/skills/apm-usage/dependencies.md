# Dependency Reference

## String forms (`dependencies.apm`)

```yaml
dependencies:
  apm:
    - microsoft/apm-sample-package # GitHub shorthand (default_host / GITHUB_HOST / github.com)
    - microsoft/apm-sample-package#v1.0.0 # tag
    - microsoft/apm-sample-package#main # branch
    - microsoft/apm-sample-package#abc123d # commit (7-40 hex)
    - owner/repo/skills/review # subdirectory of a repo (virtual package)
    - owner/repo/prompts/fix.prompt.md # one primitive file
    - gitlab.com/group/subgroup/repo # other hosts keep the domain (every segment is the repo)
    - dev.azure.com/org/project/_git/repo # Azure DevOps
    - https://gitlab.com/acme/standards.git # HTTPS URL, any host
    - git@github.com:owner/repo.git # SSH
    - ssh://git@bitbucket.example.com:7999/p/repo.git
    - file:///srv/mirrors/repo # local git mirror
    - ./packages/my-skills # local path (./, ../, /, ~/; backslashes normalized)
    - ./ai/agents/reviewer.agent.md # local single primitive file
    - my-plugin@acme # plugin from a registered marketplace
```

On GitHub-like hosts the first two segments are `owner/repo` and the rest is a
path inside it; on other hosts a trailing `*.prompt.md`/`*.agent.md`/… is the
path and everything else is the repository.

A local path declared inside a local package resolves against that package's
directory. A relative path declared by a git package resolves inside the same
repository at the same commit; one that leaves the repository is refused.

## Object form

Exactly one of `git`, `path`, `marketplace`. Unknown keys are refused
(`x-…` vendor keys are ignored and kept).

```yaml
- git: https://gitlab.com/acme/repo.git # or owner/repo, git@…, file://…
  path: instructions/security # subdirectory or file
  ref: v2.0 # branch, tag (refs/tags/… to disambiguate) or SHA
  alias: acme-sec # apm_modules/<alias>  ([A-Za-z0-9._-]+)
  skills: [reviewer] # deploy only these skills ("*" alone = all)
  targets: [claude] # this package deploys only to these targets
- path: ./packages/local-kit
  alias: local-kit
  skills: [reviewer]
- name: my-plugin
  marketplace: acme
  ref: v1.4.0
```

`version:` on a git entry is an error (use `ref:`).

## Install paths and identity

| Source                            | apm_modules/        | Lock key                        |
| --------------------------------- | ------------------- | ------------------------------- |
| `owner/repo[/path]` on github.com | `owner/repo[/path]` | `owner/repo[/path]` (lowercase) |
| other host                        | `repo/path…`        | `host/owner/repo[/path]`        |
| local path                        | `_local/<dir name>` | `_local/<dir name>`             |
| alias                             | `<alias>`           | unchanged                       |

Two declarations that land in the same apm_modules/ directory stop the install:
set `alias:` on one. Repeated declarations of one package: the first one in
breadth-first order wins.

## Marketplace dependencies

`agentkit apm marketplace add owner/repo` registers a catalog
(`.claude-plugin/marketplace.json`); then `agentkit apm install plugin@name`.
Relative plugin sources resolve inside the marketplace repository (honoring
`metadata.pluginRoot`); `github`, `url`, `git` and `git-subdir` sources resolve
to those repositories. The lock records the resolved commit and the
`plugin@marketplace` it came from, so reinstalls replay without the catalog.

## MCP servers (`dependencies.mcp`)

```yaml
dependencies:
  mcp:
    - io.github.github/github-mcp-server # MCP registry name (latest version)
    - name: io.github.github/github-mcp-server # registry, with overlays
      version: "1.5.0"
      transport: stdio # stdio | sse | http | streamable-http
      package: npm # npm | pypi | oci: which registry package to run
      env: { GITHUB_TOKEN: "${GITHUB_TOKEN}" }
      headers: { Authorization: "Bearer ${TOKEN}" }
      args: ["--read-only"]
    - name: my-server # self-defined
      registry: false
      command: bun
      args: [./bin/server.ts]
      env: { API_KEY: "${API_KEY}" }
      targets: [claude] # only these targets
    - name: internal-kb
      registry: false
      transport: streamable-http
      url: https://kb.example.com/mcp
```

- Registry servers come from `config mcp-registry-url`
  (`/v0/servers/<name>/versions/<version>`). npm packages run with `bunx`,
  PyPI with `uvx`, OCI images with `docker run -i --rm`; remotes become http/sse
  entries.
- The config key is the last segment of a registry name
  (`github-mcp-server`), or the name of a self-defined server.
- `${VAR}` and `${env:VAR}` stay placeholders (the harness expands them);
  legacy `<VAR>` becomes `${VAR}`.
- Written per target (see the table in workflow.md); JSON files may be JSONC.
  apm records the servers it wrote in the lock and only rewrites or removes
  those; a same-name entry it did not write is kept unless `--force`.
- The project's own servers always deploy. Registry servers from dependencies
  deploy; self-defined ones from dependencies need
  `agentkit apm approve <pkg>` (or `--trust-transitive-mcp`).
- CLI: `agentkit apm install --mcp NAME [--transport T] [--url U] [--env K=V]
[--header K=V] [--mcp-version V] [-- COMMAND ARGS…]`, or
  `agentkit apm mcp install NAME …`; `mcp search|show|list` browse the registry.
- `devDependencies.mcp` install unless `--prod`.

## Version pinning

| Ref        | Behavior                                                   |
| ---------- | ---------------------------------------------------------- |
| none       | remote HEAD at first install, then the locked commit       |
| branch     | locked commit until `update` / `install --refresh`         |
| tag        | locked commit (a moved tag is picked up by `update`)       |
| 40-hex SHA | exact, no network to resolve                               |
| short SHA  | resolved against the remote's refs, else fetched by prefix |

## What the lockfile pins

`apm.lock.yaml` (lockfile_version 1) records, per package: key, repo_url,
host, source (local/marketplace), resolved_ref, resolved_commit, virtual_path,
alias, install_path, depth, resolved_by (who pulled it in), dev, name/version
(self-asserted by the package), content_hash (sha256 of the installed tree),
deployed_files, skills, targets, approved hooks. Plus the resolved targets,
mcp_servers apm wrote, local_deployed_files, and the sha256 of every deployed
file (drift checks for audit and `view --file`).

- Plain install reuses a locked commit when the declared ref is unchanged.
- `--frozen` fails when a dependency is missing from the lock at its declared
  ref, or its content differs from the locked hash.
- A lockfile written by a newer lockfile_version is refused.
- `agentkit apm lock` writes the lock without deploying; `lock export` emits a
  CycloneDX 1.6, SPDX 2.3 or JSON inventory (purl `pkg:github/owner/repo@sha`).
