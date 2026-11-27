// @aphrody/apm: the agent package manager's library surface (the CLI is src/cli.ts).
export { main, APM } from "./cli.ts";
export {
  install,
  resolveGraph,
  scope,
  type InstallOptions,
  type Report,
  type Scope,
} from "./install.ts";
export {
  discover,
  files,
  frontmatter,
  withFrontmatter,
  type Kind,
  type Primitive,
} from "./primitives.ts";
export {
  readManifest,
  writeManifest,
  deps,
  validate,
  type Manifest,
  type McpDecl,
  type MarketplaceBlock,
} from "./manifest.ts";
export { readLock, writeLock, type Lock, type LockedDep } from "./lockfile.ts";
export { parseDep, key, installDir, display, type Dep } from "./ref.ts";
export { TARGETS, detect, resolveTargets, type TargetName } from "./targets.ts";
