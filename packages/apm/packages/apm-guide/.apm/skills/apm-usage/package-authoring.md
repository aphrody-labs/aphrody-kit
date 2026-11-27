# Package Authoring

## Supported layouts

apm finds a package's primitives by layout (all that apply):

| Layout                           | Primitives                                                                                                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| APM: `.apm/<kind>/`              | `instructions/*.instructions.md`, `agents/*.agent.md`, `prompts/*.prompt.md`, `chatmodes/*.chatmode.md`, `context/*.context.md`, `commands/*.md`, `hooks/*.json`, `skills/<name>/SKILL.md` |
| Skill package                    | `SKILL.md` at the root: the directory is the skill (named by its frontmatter `name`)                                                                                                       |
| Skill collection / Claude plugin | `skills/<name>/SKILL.md`, `agents/*.md`, `commands/*.md`, `hooks/hooks.json`, `.mcp.json`, `.claude-plugin/plugin.json`                                                                    |
| Single file                      | one `.agent.md`, `.instructions.md`, `.prompt.md`, `.chatmode.md` or `.context.md`                                                                                                         |

A project's own content deploys from `.apm/` only. A package needs apm.yml only
to declare dependencies, MCP servers, `type` or scripts.

```
my-package/
  apm.yml
  .apm/
    instructions/python.instructions.md
    agents/reviewer.agent.md
    prompts/review.prompt.md
    skills/release/SKILL.md
    hooks/format.json
```

## Primitives

### Instruction (`*.instructions.md`)

```markdown
---
description: Python conventions
applyTo: "**/*.py" # one glob or a comma-separated list; omit or "**" for everything
---

Use type hints.
```

Deployed natively to `.claude/rules/` (applyTo → `paths:`), `.github/instructions/`
and `.cursor/rules/*.mdc` (`globs:`, `alwaysApply`); compiled into the context
file for the other targets (`agentkit apm compile`).

### Agent (`*.agent.md`)

Frontmatter `description` (and any harness fields). Claude, Cursor and OpenCode
get `name` and `description` filled in; Copilot keeps `.agent.md`.

### Prompt (`*.prompt.md`)

Becomes a command: `.claude/commands/<name>.md`, `.github/prompts/<name>.prompt.md`,
`.cursor/commands/`, `.opencode/commands/`. `agentkit apm run` compiles prompts
with `${input:name}` parameters (`-p name=value`, defaults from frontmatter
`input:`).

### Skill (`skills/<name>/SKILL.md`)

The whole directory deploys to each target's skills dir (apm.yml, `.apm/` and
plugin metadata excluded).

### Context, chatmode

`*.context.md` is compiled into the context file; `*.chatmode.md` deploys to
`.github/chatmodes/` and can be prepended by `compile --chatmode NAME`.

### Hooks

Claude Code hook JSON (`{"hooks": {Event: [groups]}}` or the event table
itself). Merged into `.claude/settings.json` when the package is approved
(`agentkit apm approve`); `${CLAUDE_PLUGIN_ROOT}` points at the installed
package. The groups apm added are recorded and removed on reinstall/uninstall.

## Scripts

```yaml
scripts:
  start: claude review.prompt.md # runtime + prompt: the compiled text becomes the prompt
  check: bun test
```

`agentkit apm run [SCRIPT] [-p k=v]` (default `start`), `preview SCRIPT`,
`list`. Runtimes (`claude`, `codex`, `copilot`, `gemini`, `llm`):
`agentkit apm runtime setup|list|remove|status`; `setup` installs with
`bun add -g` (llm with uv).

## Compile

`agentkit apm compile` writes AGENTS.md (and CLAUDE.md importing it with
`@AGENTS.md`, GEMINI.md for Gemini) from the instructions, context and
chatmodes of `.apm/` and every installed package. `distributed` (default) puts
each instruction in the AGENTS.md of the directory its applyTo names;
`single-file` (or `-o PATH`) writes one root file. Instructions every consuming
target already has natively are left out unless `--force-instructions`. Files
without the generated marker are never overwritten. `--dry-run`, `--validate`,
`--clean`, `--watch`.

## Marketplace authoring

`agentkit apm marketplace init` adds a block to apm.yml:

```yaml
marketplace:
  owner: { name: acme-org, url: https://github.com/acme-org } # owner.name required
  # name / description / version default to apm.yml's
  versioning: { strategy: lockstep } # lockstep | tag_pattern | per_package (pack --check-versions)
  build: { tagPattern: "v{version}" } # authoring-only
  metadata: { homepage: https://example.com } # copied verbatim
  outputs: { claude: {}, copilot: {} } # .claude-plugin/ (default) and .github/plugin/marketplace.json
  packages:
    - name: example-plugin
      description: What it does
      source: acme-org/example-plugin # owner/repo, host/owner/repo, or https URL
      version: "^1.0.0" # highest tag in range (tag_pattern "{name}-v{version}" overrides)
      # ref: v1.2.0 | <40-hex sha>        # wins over version
      # subdir: plugins/x
    - name: local-tool
      source: ./plugins/local-tool # emitted verbatim
```

- `marketplace package add|set|remove` edits `packages`; `check` validates the
  block and resolves every ref; `outdated` lists newer tags; `migrate` folds a
  legacy `marketplace.yml` in.
- Unknown keys are schema errors; Claude plugin-entry fields (`author`,
  `homepage`, `keywords`, `category`, `strict`, `commands`, `agents`, `hooks`,
  `mcpServers`, …) pass through.
- `agentkit apm pack` (or `pack --marketplace-only`) writes marketplace.json
  through agentkit's one plugin/marketplace generator (packages/plugin).

## Pack, publish

```bash
agentkit apm pack                       # build/<name>/: Claude Code plugin (.claude-plugin/plugin.json)
agentkit apm pack --format agent-plugin # portable Agent Plugin (skills + MCP only)
agentkit apm pack --archive             # <name>-<version>.tar.gz
agentkit apm plugin init my-plugin      # scaffold plugin.json + apm.yml + a starter skill
agentkit apm install ./build/my-plugin  # consumers install the bundle (dir or .tar.gz)
```

A bundle is built when apm.yml has a `dependencies:` mapping (even `{}`): the
package's primitives plus its installed non-dev dependencies; self-defined MCP
servers go to `.mcp.json`. devDependencies never ship.

Distribution is a git repository: push it, consumers
`agentkit apm install owner/repo#v1.0.0`. Registry publishing is experimental
(`agentkit apm experimental enable registries`, then `agentkit apm publish
--package OWNER/REPO [--registry NAME]`).

## Checklist

1. `agentkit apm init` in the package repo; add primitives under `.apm/`.
2. Test in a consumer: `agentkit apm install ../my-package`.
3. `agentkit apm audit --file` on new content; `agentkit apm compile --validate`.
4. Tag a release (`v1.0.0`) and push.
