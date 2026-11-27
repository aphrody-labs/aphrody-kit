# Authentication

apm resolves one credential per git host, first match wins:

| Order | Source                                                                                                        | Hosts                                   |
| ----- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| 1     | `AGENTKIT_APM_TOKEN_<HOST>` (host upper-cased, non-alphanumerics → `_`, e.g. `AGENTKIT_APM_TOKEN_GITHUB_COM`) | any                                     |
| 2     | `GITHUB_APM_PAT`, `GITHUB_TOKEN`, `GH_TOKEN`                                                                  | github.com, `*.ghe.com`, `$GITHUB_HOST` |
| 2     | `GITLAB_APM_PAT`, `GITLAB_TOKEN`                                                                              | hosts containing `gitlab`               |
| 2     | `ADO_APM_PAT`, `AZURE_DEVOPS_EXT_PAT`                                                                         | dev.azure.com, `*.visualstudio.com`     |
| 3     | OS keychain (Bun.secrets), service `agentkit-apm`, name = host                                                | any                                     |
| 4     | `gh auth token --hostname <host>`                                                                             | GitHub hosts                            |

Tokens never appear in argv or URLs: git receives them as an
`http.https://<host>/.extraHeader` Basic header through `GIT_CONFIG_*`
(`x-access-token` user for GitHub, `oauth2` for GitLab, `pat` for ADO), with
`GIT_TERMINAL_PROMPT=0`. REST calls (policy, registry, `auth --check`) send
`Authorization: Bearer` (Basic for ADO). `config set github-auth-first false`
clones without a token first.

## Commands

```bash
agentkit apm auth github.com                 # which credential is used, and from where
agentkit apm auth github.com --check         # validate it against the host API
agentkit apm auth gitlab.com --token-stdin < token.txt   # store in the keychain
agentkit apm auth gitlab.com --delete        # remove the keychain entry
eval "$(agentkit apm auth github.com --export)"          # export it into this shell
```

Headless Linux without a secret service: use the environment or `gh`.

## SSH

`config set prefer-ssh true` clones shorthand dependencies as
`git@<host>:<repo>.git`; explicit SSH URLs always use SSH. SSH auth is your
ssh-agent/keys; apm adds nothing.

## Registries (experimental)

`publish` and registry dependencies take a token from
`AGENTKIT_APM_REGISTRY_<NAME>_TOKEN` or the keychain entry
`agentkit-apm/registry:<name>`.

## Troubleshooting

- `git ls-remote …: Authentication failed` → `agentkit apm auth <host>` shows
  which source was tried; set the host's variable or store a token.
- Fine-grained GitHub PATs need _Contents: read_ on every dependency repository.
- Private org policies (`<owner>/.github`) are fetched with the same credential.
