#!/usr/bin/env bun
/**
 * Build the static GitHub Pages portal (`dist/site/`) for `aphrody-labs.github.io/aphrody-kit`,
 * including `index.html`, `llms.txt`, `manifest.json`, `aphrody_abi.h`, and `api/rust/` (`rustdoc`).
 */
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import {
  readRootManifest,
  readWorkspacePackages,
  WORKSPACE_ROOT,
} from "./workspace.ts";

const SKIP_RUSTDOC = Bun.argv.includes("--no-rustdoc");
const siteDir = resolve(WORKSPACE_ROOT, "dist", "site");
rmSync(siteDir, { recursive: true, force: true });
mkdirSync(siteDir, { recursive: true });

const rootManifest = readRootManifest(WORKSPACE_ROOT);
const version = rootManifest.version;
const headerText = readFileSync(
  resolve(WORKSPACE_ROOT, "crates", "abi", "include", "aphrody_abi.h"),
  "utf8",
);
const abiSymbols = headerText
  .split("\n")
  .map((l) => l.trim())
  .filter((l) => l.includes("aphrody_") && l.endsWith(";"));

const packages = readWorkspacePackages(WORKSPACE_ROOT).map((relDir) => {
  const pkg = JSON.parse(
    readFileSync(resolve(WORKSPACE_ROOT, relDir, "package.json"), "utf8"),
  ) as { name: string; version: string; description?: string };
  return {
    dir: relDir,
    name: pkg.name,
    version: pkg.version,
    description: pkg.description ?? "",
  };
});

// Optional rustdoc generation (disabled when --no-rustdoc is passed)
let hasRustdoc = false;
if (!SKIP_RUSTDOC) {
  const docProc = Bun.spawnSync(
    ["cargo", "doc", "--workspace", "--no-deps", "--document-private-items"],
    {
      cwd: WORKSPACE_ROOT,
      env: { ...Bun.env, RUSTC_WRAPPER: "" },
      stdio: ["inherit", "inherit", "inherit"],
    },
  );
  const targetDoc = resolve(WORKSPACE_ROOT, "target", "doc");
  if (docProc.exitCode === 0 && existsSync(targetDoc)) {
    cpSync(targetDoc, join(siteDir, "api", "rust"), { recursive: true });
    hasRustdoc = true;
  }
}

copyFileSync(
  resolve(WORKSPACE_ROOT, "crates", "abi", "include", "aphrody_abi.h"),
  join(siteDir, "aphrody_abi.h"),
);
copyFileSync(
  resolve(WORKSPACE_ROOT, "ARCHITECTURE.md"),
  join(siteDir, "ARCHITECTURE.md"),
);
copyFileSync(
  resolve(WORKSPACE_ROOT, "CHANGELOG.md"),
  join(siteDir, "CHANGELOG.md"),
);

const releasesOrigin = (
  Bun.env.APHRODY_RELEASES_ORIGIN ?? `https://${"releases.aphrody.com"}`
).replace(/\/+$/, "");

// Generate llms.txt for AI agents
const llmsTxt = [
  `# Aphrody Kit v${version}`,
  "",
  "> Polyglot pure-Rust (#![forbid(unsafe_code)]), audited C ABI v1.2, 12 @aphrody/* Bun/TypeScript 7 packages, Python ctypes, and Go wire framing.",
  "",
  "## Canonical Docs",
  "- Architecture & Invariants: https://aphrody-labs.github.io/aphrody-kit/ARCHITECTURE.md",
  "- Changelog: https://aphrody-labs.github.io/aphrody-kit/CHANGELOG.md",
  "- C23 ABI Header: https://aphrody-labs.github.io/aphrody-kit/aphrody_abi.h",
  "- Rust API Docs: https://aphrody-labs.github.io/aphrody-kit/api/rust/aphrody_corelib/",
  "- GitHub Wiki: https://github.com/aphrody-labs/aphrody-kit/wiki",
  `- R2 Releases Manifest: ${releasesOrigin}/aphrody-kit/latest.json`,
  "",
  "## Packages",
  ...packages.map(
    (p) => `- ${p.name}@${p.version} (${p.dir}): ${p.description}`,
  ),
  "",
  "## C ABI v1.2 Declarations",
  ...abiSymbols.map((s) => `- \`${s}\``),
  "",
].join("\n");
writeFileSync(join(siteDir, "llms.txt"), llmsTxt);

// Machine-readable site manifest
writeFileSync(
  join(siteDir, "manifest.json"),
  `${JSON.stringify(
    {
      name: "aphrody-kit",
      version,
      generatedAt: new Date().toISOString(),
      hasRustdoc,
      crates: ["aphrody-corelib", "aphrody-craft-gpui", "aphrody-abi"],
      packages,
      abiSymbols,
    },
    null,
    2,
  )}\n`,
);

function esc(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Aphrody Kit v${esc(version)} — Polyglot Foundation &amp; C ABI</title>
  <style>
    :root { color-scheme: dark; --bg: #0b0d13; --surface: #131722; --border: #242b3d; --text: #f3f6fb; --muted: #98a3b8; --accent: #ff2e93; --accent2: #3b82f6; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); line-height: 1.55; }
    main { max-width: 1080px; margin: 0 auto; padding: 3rem 1.5rem 5rem; }
    header { border-bottom: 1px solid var(--border); padding-bottom: 1.75rem; margin-bottom: 2rem; }
    .badge { display: inline-block; font-size: .78rem; font-weight: 600; padding: .2rem .6rem; border-radius: 999px; background: rgba(255,46,147,.16); color: #ff7cc0; border: 1px solid rgba(255,46,147,.35); }
    h1 { margin: .6rem 0 .4rem; font-size: 2.2rem; letter-spacing: -.02em; }
    p.lead { color: var(--muted); max-width: 72ch; margin: 0 0 1.2rem; }
    nav { display: flex; flex-wrap: wrap; gap: .75rem; }
    nav a { color: var(--text); text-decoration: none; padding: .45rem .85rem; border-radius: 8px; background: var(--surface); border: 1px solid var(--border); font-size: .9rem; }
    nav a:hover { border-color: var(--accent2); }
    h2 { margin-top: 2.5rem; font-size: 1.25rem; }
    table { width: 100%; border-collapse: collapse; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
    th, td { text-align: left; padding: .65rem .85rem; border-bottom: 1px solid var(--border); font-size: .9rem; vertical-align: top; }
    th { color: var(--muted); font-weight: 600; background: rgba(255,255,255,.02); }
    tr:last-child td { border-bottom: 0; }
    pre { background: var(--surface); border: 1px solid var(--border); padding: 1rem 1.15rem; border-radius: 10px; overflow-x: auto; font-size: .86rem; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  </style>
</head>
<body>
  <main>
    <header>
      <span class="badge">v${esc(version)} · Rust Edition 2024 · Bun 1.4.6 · Strict TS 7</span>
      <h1>Aphrody Kit</h1>
      <p class="lead">Pure-Rust zero-copy core, audited single-leaf C ABI v1.2, 12 <code>@aphrody/*</code> packages, Python <code>ctypes</code>, and Go wire framing powering Aphrody Labs.</p>
      <nav>
        ${hasRustdoc ? '<a href="./api/rust/aphrody_corelib/index.html">Rustdoc (corelib)</a><a href="./api/rust/aphrody_craft_gpui/index.html">Rustdoc (craft-gpui)</a><a href="./api/rust/aphrody_abi/index.html">Rustdoc (abi)</a>' : ""}
        <a href="./aphrody_abi.h">aphrody_abi.h</a>
        <a href="./ARCHITECTURE.md">ARCHITECTURE.md</a>
        <a href="./llms.txt">llms.txt</a>
        <a href="https://github.com/aphrody-labs/aphrody-kit/wiki">Wiki</a>
        <a href="https://github.com/aphrody-labs/aphrody-kit/releases">Releases</a>
      </nav>
    </header>

    <h2>Publishable <code>@aphrody/*</code> Packages (${packages.length})</h2>
    <table>
      <thead><tr><th>Package</th><th>Version</th><th>Description</th></tr></thead>
      <tbody>
        ${packages
          .map(
            (p) =>
              `<tr><td><code>${esc(p.name)}</code></td><td><code>${esc(p.version)}</code></td><td>${esc(p.description)}</td></tr>`,
          )
          .join("\n        ")}
      </tbody>
    </table>

    <h2>C ABI v1.2 (<code>aphrody_abi.h</code>)</h2>
    <pre><code>${esc(abiSymbols.join("\n"))}</code></pre>
  </main>
</body>
</html>
`;
writeFileSync(join(siteDir, "index.html"), html);
writeFileSync(join(siteDir, ".nojekyll"), "");
console.log(
  `[docs] built GitHub Pages site -> ${siteDir} (${packages.length} packages, ${abiSymbols.length} ABI symbols, rustdoc=${hasRustdoc})`,
);
