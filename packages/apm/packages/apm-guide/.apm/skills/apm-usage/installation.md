# Installation

`agentkit apm` ships with agentkit; there is nothing separate to install.

```bash
agentkit apm --version          # agentkit CLI on PATH
bun run agentkit apm --help     # from the agentkit checkout
bun packages/apm/src/cli.ts …   # the package entry point directly
```

Requirements: Bun (agentkit's pinned canary) and git on PATH. `gh` is optional
(a token source and the autopilot skills' GitHub calls).

`agentkit apm self-update` updates agentkit itself (`git pull --ff-only` and
`bun install` in its checkout).

## Where things live

| What                                                                                                  | Where                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project manifest, lock, packages                                                                      | `apm.yml`, `apm.lock.yaml`, `apm_modules/` in the project                                                                                                                     |
| User scope (`-g`)                                                                                     | `$APM_HOME` (`config set home`, default `~/.apm`): its own apm.yml, apm.lock.yaml and apm_modules/; deployments go under the home directory (`~/.claude/…`, `~/.claude.json`) |
| State (settings set with `config set`, marketplaces, experimental flags, lifecycle trust, HTTP cache) | `~/.local/state/agentkit/apm.db` (bun:sqlite; `$XDG_STATE_HOME`, override `AGENTKIT_APM_DB`)                                                                                  |
| Git checkouts (one directory per commit)                                                              | `~/.cache/agentkit/apm/git/<host>/<repo>/<sha>` (`$XDG_CACHE_HOME`; `agentkit apm cache info\|clean\|prune`)                                                                  |
| Tokens                                                                                                | OS keychain via Bun.secrets (service `agentkit-apm`), environment, or `gh` ([Authentication](./authentication.md))                                                            |

## Settings

Precedence: `AGENTKIT_APM_<KEY>` environment > `[apm]` in
`~/.config/agentkit/config.toml` > `agentkit apm config set` > default.

| Key                 | Default                                    | Meaning                                                        |
| ------------------- | ------------------------------------------ | -------------------------------------------------------------- |
| `target`            | `claude`                                   | Targets when apm.yml names none and the project has no signals |
| `home`              | `~/.apm`                                   | User scope root (`APM_HOME` also works)                        |
| `mcp-registry-url`  | `https://registry.modelcontextprotocol.io` | MCP registry (`MCP_REGISTRY_URL` also works)                   |
| `prefer-ssh`        | `false`                                    | Clone shorthand dependencies over SSH                          |
| `github-auth-first` | `true`                                     | Send a token on the first clone attempt                        |
| `temp-dir`          | OS temp                                    | Scratch directory for downloads                                |
| `default-registry`  |                                            | Registry `publish` uses when several are configured            |
| `runtime`           | first installed                            | Runtime `run` uses (`AGENTKIT_APM_RUNTIME`)                    |

```toml
# ~/.config/agentkit/config.toml
[apm]
target = "claude,copilot"
prefer_ssh = true
```

`agentkit apm config list` shows each value and where it came from.
