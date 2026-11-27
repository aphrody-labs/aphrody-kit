import { describe, expect, test } from "bun:test";
import {
  classifySemverDrift,
  loadFleetBom,
  reconcileCargoToml,
  reconcilePackageJson,
  reconcileRustToolchainToml,
  reconcileWorkflowYaml,
  renderThinCi,
} from "./fleet-bom.ts";
import { loadFleetManifest } from "./fleet-control.ts";

const bom = loadFleetBom();

describe("fleet-bom reconciler", () => {
  test("fleet.bom.toml covers every repo in fleet.json with valid 40-char action SHAs", () => {
    const fleet = loadFleetManifest();
    for (const repo of fleet.repos) {
      expect(bom.repos[repo.name]).toBeDefined();
    }
    for (const [action, pin] of Object.entries(bom.actions)) {
      expect(pin.sha).toMatch(/^[0-9a-f]{40}$/);
      expect(pin.tag.length).toBeGreaterThan(0);
      expect(action).toContain("/");
    }
  });

  test("classifySemverDrift distinguishes ok, safe, major, and pinned", () => {
    expect(classifySemverDrift("1.0.229", "1.0.229")).toBe("ok");
    expect(classifySemverDrift("1.45", "1.54.1")).toBe("safe");
    expect(classifySemverDrift("0.8", "0.8.66")).toBe("safe");
    expect(classifySemverDrift("^19.3.0", "19.3.3")).toBe("safe");
    expect(classifySemverDrift("0.12", "0.13.5")).toBe("major");
    expect(classifySemverDrift("0.19.1", "0.20.1")).toBe("major");
    expect(classifySemverDrift("1.0.0", "2.0.0")).toBe("major");
    expect(classifySemverDrift("=2.6.1", "2.6.1")).toBe("pinned");
  });

  test("reconcileRustToolchainToml updates channel while preserving comments and targets", () => {
    const input = `# Pinned Rust toolchain\n[toolchain]\nchannel = "1.99.0"\ncomponents = ["rustfmt", "clippy"]\n`;
    const res = reconcileRustToolchainToml(input, "1.100.0");
    expect(res.drift).not.toBeNull();
    expect(res.drift?.actual).toBe("1.99.0");
    expect(res.text).toContain('channel = "1.100.0"');
    expect(res.text).toContain("# Pinned Rust toolchain");
    expect(res.text).toContain('components = ["rustfmt", "clippy"]');
  });

  test("reconcileCargoToml updates safe patch/minor drift, skips major by default, and ignores path deps", () => {
    const input = `[workspace.package]
edition = "2021"
rust-version = "1.95"

[workspace.dependencies]
# Core crates
tokio = { version = "1.45", features = ["full"] }
thiserror = "2.0"
reqwest = "0.12"
futures-lite = "=2.6.1"
aphrody-corelib = { version = "0.5.0", path = "crates/corelib" }
`;
    const safeRes = reconcileCargoToml(input, bom, { includeMajor: false });
    expect(safeRes.text).toContain('edition = "2024"');
    expect(safeRes.text).toContain('rust-version = "1.100"');
    expect(safeRes.text).toContain(
      `tokio = { version = "${bom.crates.tokio}", features = ["full"] }`,
    );
    expect(safeRes.text).toContain(`thiserror = "${bom.crates.thiserror}"`);
    // Major and exact-pinned untouched in default safe mode
    expect(safeRes.text).toContain('reqwest = "0.12"');
    expect(safeRes.text).toContain('futures-lite = "=2.6.1"');
    // Internal path dep untouched
    expect(safeRes.text).toContain(
      'aphrody-corelib = { version = "0.5.0", path = "crates/corelib" }',
    );
    expect(
      safeRes.drifts.some(
        (d) => d.item === "reqwest" && d.severity === "major",
      ),
    ).toBe(true);
    expect(
      safeRes.drifts.some(
        (d) => d.item === "futures-lite" && d.severity === "pinned",
      ),
    ).toBe(true);

    const majorRes = reconcileCargoToml(input, bom, { includeMajor: true });
    expect(majorRes.text).toContain(`reqwest = "${bom.crates.reqwest}"`);
  });

  test("reconcilePackageJson updates catalog entries and preserves workspace:/catalog: pointers", () => {
    const input = JSON.stringify(
      {
        name: "demo",
        workspaces: {
          catalog: {
            "@aphrody/bun-types": "workspace:*",
            react: "^19.3.1",
            "@types/node": "26.2.0",
          },
        },
        devDependencies: {
          "@aphrody/bun-types": "catalog:",
          typescript: "7.0.2",
        },
      },
      null,
      2,
    );
    const res = reconcilePackageJson(input, bom);
    expect(res.drifts.map((d) => d.item).sort()).toEqual([
      "workspaces.catalog.@types/node",
      "workspaces.catalog.react",
    ]);
    const out = JSON.parse(res.text);
    expect(out.workspaces.catalog["@aphrody/bun-types"]).toBe("workspace:*");
    expect(out.workspaces.catalog.react).toBe(bom.packages.react);
    expect(out.workspaces.catalog["@types/node"]).toBe(
      bom.packages["@types/node"],
    );
    expect(out.devDependencies["@aphrody/bun-types"]).toBe("catalog:");
  });

  test("reconcileWorkflowYaml pins mutable tags to canonical SHAs and skips first-party reusable refs", () => {
    const input = `jobs:
  build:
    uses: aphrody-labs/aphrody-kit/.github/workflows/reusable-bun-ci.yml@main
  legacy:
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v2
      - uses: thirdparty/unknown-action@v1
`;
    const res = reconcileWorkflowYaml(input, ".github/workflows/ci.yml", bom);
    expect(res.text).toContain(
      `actions/checkout@${bom.actions["actions/checkout"]!.sha} # ${bom.actions["actions/checkout"]!.tag}`,
    );
    expect(res.text).toContain(
      `oven-sh/setup-bun@${bom.actions["oven-sh/setup-bun"]!.sha} # ${bom.actions["oven-sh/setup-bun"]!.tag}`,
    );
    expect(res.text).toContain(
      "uses: aphrody-labs/aphrody-kit/.github/workflows/reusable-bun-ci.yml@main",
    );
    expect(
      res.drifts.some(
        (d) =>
          d.item === "thirdparty/unknown-action" && d.severity === "advisory",
      ),
    ).toBe(true);
  });

  test("renderThinCi produces valid YAML calling aphrody-kit reusable workflows", () => {
    const fleet = loadFleetManifest();
    for (const repo of fleet.repos) {
      const yaml = renderThinCi(repo, bom);
      const parsed = Bun.YAML.parse(yaml) as {
        jobs: Record<string, { uses: string }>;
      };
      expect(Object.keys(parsed.jobs).length).toBeGreaterThan(0);
      for (const job of Object.values(parsed.jobs)) {
        expect(job.uses).toContain(
          "aphrody-labs/aphrody-kit/.github/workflows/reusable-",
        );
      }
    }
  });
});
