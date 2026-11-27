---
name: apm-usage
description: >
  Activate when the user asks about APM (Agent Package Manager) or `agentkit apm`:
  installing, configuring, authoring, or troubleshooting AI-agent packages
  (apm.yml, apm.lock.yaml, apm_modules), dependencies, compilation of
  AGENTS.md/CLAUDE.md, MCP servers, marketplaces, policy, or any `apm` command.
---

# APM Usage (`agentkit apm`)

`agentkit apm` is agentkit's agent package manager: microsoft/apm's file formats
(apm.yml, apm.lock.yaml, apm_modules/, `.apm/` primitives) implemented in Bun
TypeScript (`agentkit/packages/apm`). It installs skills, agents, prompts,
instructions, hooks and MCP servers from git, local paths and marketplaces into
Claude Code, Copilot, Codex, Cursor, Gemini and OpenCode; compiles root context
files; audits, governs and packs them. An `apm …` command in upstream docs is
`agentkit apm …` here (from the agentkit checkout: `bun run agentkit apm …`).

## When to activate

- `apm`, `agentkit apm`, "Agent Package Manager", apm.yml or apm.lock.yaml
- Installing or managing skills, agents, prompts, instructions or MCP servers for a project
- Compiling agent context (`agentkit apm compile`)
- Policy, executable approval or `agentkit apm audit`
- Marketplaces (`plugin@marketplace`), packing plugins, publishing
- Troubleshooting apm errors

## Key rules

- **Commit:** apm.yml, apm.lock.yaml, .gitignore (and `.apm/` if you author
  primitives). Deployed files (.claude/, .github/, .mcp.json, AGENTS.md, …) are
  optional: `agentkit apm install --frozen` rebuilds them from the lockfile.
- **Never commit:** apm_modules/ (install adds it to .gitignore).
- **Team sync:** after `git clone`, run `agentkit apm install`.
- **Update deps:** `agentkit apm update` (`install --update` is deprecated).
- **Pin versions:** tags (`#v1.0.0`) or SHAs in production, branches for development.
- **Executables need consent:** a dependency's hooks and self-defined MCP servers
  deploy only after `agentkit apm approve <pkg>`.
- apm only rewrites or removes files and MCP entries it wrote; `--force`
  overwrites others.

## Reference

- [Commands](./commands.md) -- every command and option (generated from the CLI)
- [Installation](./installation.md) -- where agentkit apm lives, state, config
- [Workflow](./workflow.md) -- core workflow, apm.yml format, targets, what to commit
- [Dependencies](./dependencies.md) -- dependency forms, MCP servers, the lockfile
- [Authentication](./authentication.md) -- tokens for private repositories
- [Governance](./governance.md) -- policy, executable trust, audit
- [Package Authoring](./package-authoring.md) -- primitives, layouts, marketplaces, packing
- [Troubleshooting](./troubleshooting.md) -- common errors and fixes
