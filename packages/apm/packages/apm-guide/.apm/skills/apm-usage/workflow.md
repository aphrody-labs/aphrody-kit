# Core Workflow

```bash
agentkit apm init                                  # 1. apm.yml (targets from project signals)
agentkit apm install microsoft/apm-sample-package#v1.0.0   # 2. add + install + deploy
agentkit apm compile                               # 3. AGENTS.md / CLAUDE.md from instructions
agentkit apm audit --ci                            # 4. verify in CI
git add apm.yml apm.lock.yaml .gitignore           # 5. commit (plus .apm/ if you author primitives)
```

`agentkit apm init NAME` creates `NAME/apm.yml`; `init --discover` lists the
agent content already in the project without writing anything.

## apm.yml

```yaml
name: my-project # required
version: 0.1.0 # required
description: …
author: …
license: MIT
type: hybrid # instructions | skill | hybrid | prompts (what deploys)
targets: [claude, copilot] # or `all`; legacy `target:` (string, CSV or list) also read
default_host: github.com # host for owner/repo shorthand (else GITHUB_HOST, else github.com)
scripts:
  start: claude review.prompt.md
dependencies:
  apm:
    - owner/repo#v1.2.0
    - ./packages/local-skills
  mcp:
    - io.github.github/github-mcp-server
devDependencies: # installed, never packed
  apm: []
compilation:
  strategy: distributed # distributed | single-file
  output: AGENTS.md
  chatmode: architect
executables: # trust for dependencies' hooks and self-defined MCP servers
  allow: [owner/repo]
  deny: []
lifecycle: # pre-/post- install, update, uninstall, compile
  post-install: "bun run setup"
marketplace: { … } # see package-authoring.md
```

Unknown top-level keys are kept when apm rewrites the file.

### `type`

| Value              | Deploys                                                 |
| ------------------ | ------------------------------------------------------- |
| `instructions`     | instructions and context only (compiled into AGENTS.md) |
| `skill`            | skills and agents only                                  |
| `prompts`          | prompts/commands only                                   |
| `hybrid` / omitted | everything                                              |

## Targets

Resolution: `--target a,b` > apm.yml `targets:` > project signals > `config
target` (default `claude`).

| Target   | Signals                                                                          | Skills              | Agents                      | Prompts →                     | Instructions                                 | Context                       | MCP (project / `-g`)                              |
| -------- | -------------------------------------------------------------------------------- | ------------------- | --------------------------- | ----------------------------- | -------------------------------------------- | ----------------------------- | ------------------------------------------------- |
| claude   | `.claude/`, `CLAUDE.md`                                                          | `.claude/skills/`   | `.claude/agents/*.md`       | `.claude/commands/*.md`       | `.claude/rules/*.md` (`paths:` from applyTo) | CLAUDE.md (imports AGENTS.md) | `.mcp.json` / `~/.claude.json`                    |
| copilot  | `.github/{copilot-instructions.md,instructions,prompts,agents,skills,chatmodes}` | `.github/skills/`   | `.github/agents/*.agent.md` | `.github/prompts/*.prompt.md` | `.github/instructions/`                      | AGENTS.md                     | `.vscode/mcp.json` / `~/.copilot/mcp-config.json` |
| codex    | `.codex/`                                                                        | `.agents/skills/`   | –                           | –                             | compiled                                     | AGENTS.md                     | `.codex/config.toml`                              |
| cursor   | `.cursor/`, `.cursorrules`                                                       | `.cursor/skills/`   | `.cursor/agents/`           | `.cursor/commands/`           | `.cursor/rules/*.mdc`                        | AGENTS.md                     | `.cursor/mcp.json`                                |
| gemini   | `.gemini/`, `GEMINI.md`                                                          | `.gemini/skills/`   | –                           | –                             | compiled                                     | GEMINI.md                     | `.gemini/settings.json`                           |
| opencode | `.opencode/`, `opencode.json`                                                    | `.opencode/skills/` | `.opencode/agents/`         | `.opencode/commands/`         | compiled                                     | AGENTS.md                     | `opencode.json`                                   |

`agentkit apm targets` shows the resolved targets and the signals found.
Targets without native instructions get them through `agentkit apm compile`.

## What install does

1. Resolves the graph breadth first (direct dependencies win; locked commits
   are reused unless `update`/`--refresh`).
2. Copies each package into `apm_modules/<owner>/<repo>[/<path>]`
   (`_local/<name>` for local paths, the alias when set).
3. Deploys the project's own `.apm/` first (it wins collisions), then each
   package, to every target; files apm did not write are skipped unless `--force`.
4. Merges approved hooks into `.claude/settings.json`; writes MCP servers.
5. Removes what an earlier install deployed and no longer should; writes
   apm.lock.yaml (commits, content hashes, every deployed file and its sha256).

## What to commit

| Path                                                                              | Commit?                                                            |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `apm.yml`, `apm.lock.yaml`, `.gitignore`                                          | yes                                                                |
| `.apm/`                                                                           | yes, if you author primitives                                      |
| deployed files (`.claude/`, `.github/`, `.mcp.json`, `AGENTS.md`, `CLAUDE.md`, …) | optional: commit when something reads the repo without running apm |
| `apm_modules/`                                                                    | no                                                                 |

## Team setup

```bash
git clone <repo> && cd <repo>
agentkit apm install --frozen   # exactly the lockfile; fails if apm.yml disagrees
```

## Bundles

`agentkit apm install <dir|bundle.tar.gz>` installs what `agentkit apm pack`
produced into the consumer's targets. Legacy `--format apm` bundles go through
`agentkit apm unpack`.
