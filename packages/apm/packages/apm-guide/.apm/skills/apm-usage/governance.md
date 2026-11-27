# Governance and Policy

## Policy discovery

| Source                                                                                                   | When                                                                                                                    |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `--policy SOURCE` (install, compile, audit, approve, policy explain) / `--policy-source` (policy status) | always wins: a path, an `https://` URL, `owner/repo` (its `apm-policy.yml`), `org`, or `none`                           |
| org policy                                                                                               | project scope with a git remote: `<owner>/.github` → `apm-policy.yml` on the remote's host (GitHub API, GHES `/api/v3`) |
| none                                                                                                     | user scope (`-g`), no remote, `AGENTKIT_APM_NO_POLICY=1`, or the org has no policy file                                 |

Fetched policies are cached in the state database (`cache.ttl`, default 3600 s;
`--no-cache` refetches). A 404 is cached as "no policy". Offline
auto-discovery means no opinion; an explicit source that cannot load is an
error. `extends:` (a source, or `org`) merges a parent: deny/require lists
union, other fields child-wins, enforcement the stricter.

`agentkit apm policy status` shows the outcome, source, enforcement, cache age,
extends chain and rule counts (`--check` exits 1 without a usable policy).

## Schema (fields apm enforces)

```yaml
name: Contoso Engineering Policy
version: "1.0.0"
extends: org
enforcement: block # off | warn | block (default warn)
cache: { ttl: 3600 }

dependencies:
  allow: [contoso/*] # null/absent = no opinion; [] = allow nothing
  deny: [evil/*] # wins over allow
  require: [contoso/standards]
  max_depth: 5
  require_pinned_constraint: true # direct git deps need a tag/SHA (not none/main/master/HEAD)

mcp:
  allow: null
  deny: [io.example/*]
  transport: { allow: [stdio, streamable-http] } # http = streamable-http
  self_defined: warn # deny | warn | allow

compilation:
  target: { allow: [claude, copilot], enforce: claude }
  strategy: { enforce: distributed }

manifest:
  required_fields: [description, license]
  scripts: deny
  content_types: { allow: [skill, hybrid] }

executables:
  deny_all: false
  deny: []
  recommend: [contoso/*] # allowed unless denied in a lower layer
```

Unknown top-level keys are warnings; a list field of the wrong type is an
error. Patterns are exact keys, globs (`owner/*`, `**`), or a bare name that
matches the last path segment.

## Enforcement

| Where                     | Rules                                                |
| ------------------------- | ---------------------------------------------------- |
| `install` (project scope) | dependencies (after resolution), MCP servers         |
| `compile`                 | dependencies, manifest, compilation targets/strategy |
| `audit --policy`          | all of the above                                     |

`block` stops the command with the violation; `warn` prints it; `off` skips.

## Executable trust

A dependency's **hooks** and **self-defined MCP servers** are executables. They
deploy only when allowed; registry MCP servers and the project's own content
need no approval.

Layers (deny anywhere wins, then the first allow):

1. policy `executables` (`deny_all`, `deny`, `allow`, `recommend`)
2. project apm.yml `executables: {allow, deny}` (committed, team-wide)
3. user layer (`agentkit apm approve --user`, this machine only)

```bash
agentkit apm approve owner/repo          # add to apm.yml executables.allow and reinstall
agentkit apm approve --user owner/repo   # personal layer
agentkit apm approve --recommended       # accept the policy's recommend set
agentkit apm approve --list              # every package with executables and its decision
agentkit apm approve --revoke owner/repo
agentkit apm deny owner/repo             # executables.deny; reinstall removes them
agentkit apm policy explain owner/repo   # allowed?, deciding layer, shadowed layers
```

`install --trust-transitive-mcp` deploys dependencies' self-defined MCP servers
for one run without recording trust.

## Audit

`agentkit apm audit` scans deployed files and installed packages for hidden
Unicode (bidi overrides/isolates, tag characters and supplementary variation
selectors are critical; zero-width and other invisible characters warn) and for
drift against the sha256 the lock recorded. `--file PATH` scans any file;
`--strip` removes hidden characters from deployed files; `-f
text|json|sarif|markdown`, `-o PATH`.

`--ci` adds the baseline checks (exit 1 on any failure):

| Check                      | Fails when                                                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `lockfile-exists`          | apm.yml declares dependencies or MCP servers but there is no lock                                                                                |
| `ref-consistency`          | a declared ref differs from the locked one, or a dependency is not locked                                                                        |
| `deployed-files-present`   | a recorded deployed file is missing                                                                                                              |
| `no-orphaned-packages`     | the lock holds packages apm.yml no longer declares                                                                                               |
| `lockfile-targets-current` | the lock records files of a target apm.yml no longer selects                                                                                     |
| `skill-subset-consistency` | `skills:` selections differ from the lock                                                                                                        |
| `config-consistency`       | locked MCP servers missing from configs, declared ones not installed, or a dependency's self-defined server admitted without approval in apm.yml |
| `content-integrity`        | critical hidden characters, or files modified since install                                                                                      |
| `hook-approval`            | deployed hooks lack an approval in apm.yml/policy                                                                                                |

`--policy SOURCE` adds the policy rules. Approval checks in audit ignore the
personal user layer: they judge what the repository approves.

## Lifecycle scripts

Commands or HTTPS POSTs on `pre-`/`post-` `install`, `update`, `uninstall`,
`compile`. Sources: policy drop-ins (`/etc/apm/policy.d/*.json`,
`AGENTKIT_APM_POLICY_DIR`), the user manifest's `lifecycle:`, the project
apm.yml's `lifecycle:`. Project scripts run only while trusted at their current
contents (`agentkit apm lifecycle trust`; any edit needs a new trust). Failures
never abort the operation; output goes to `$APM_HOME/logs/scripts.log`.
`AGENTKIT_APM_NO_SCRIPTS=1` disables all. `lifecycle list|init|test|validate|untrust`.
