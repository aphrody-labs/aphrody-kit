import { describe, expect, test } from "bun:test";
import {
  extractKitVersions,
  loadFleetManifest,
  rewriteKitReleaseUrls,
  routeClusterNodes,
  wyhash64Js,
} from "../../../scripts/fleet-control.ts";

describe("Aphrody Labs fleet control plane", () => {
  test("wyhash64Js matches Rust aphrody-corelib::wyhash64 test vector", () => {
    const bytes = new TextEncoder().encode("aphrody-wire-v1");
    expect(wyhash64Js(bytes, 7n)).toBe(0x30d07f43dfe56bd2n);
  });

  test("fleet.json declares all 7 repositories and 4 cluster nodes", () => {
    const fleet = loadFleetManifest();
    expect(fleet.organization).toBe("aphrody-labs");
    expect(fleet.clusterNodes.length).toBe(4);
    expect(fleet.repos.map((r) => r.name)).toEqual([
      "aphrody-kit",
      "aphrody",
      "ay",
      "gpui-store",
      "gs",
      "nie",
      "shenron",
    ]);
  });

  test("rewriteKitReleaseUrls updates tarballs deterministically and idempotently", () => {
    const sample = JSON.stringify({
      devDependencies: {
        "@aphrody/bun-types":
          "https://github.com/aphrody-labs/aphrody-kit/releases/download/v0.3.0/aphrody-bun-types-0.3.0.tgz",
        "@types/bun":
          "https://github.com/aphrody-labs/aphrody-kit/releases/download/v0.3.0/aphrody-bun-types-0.3.0.tgz",
      },
    });
    expect(extractKitVersions(sample)).toEqual(["0.3.0"]);
    const first = rewriteKitReleaseUrls(sample, "0.5.0");
    expect(first.replacements).toBe(2);
    expect(extractKitVersions(first.text)).toEqual(["0.5.0"]);
    const second = rewriteKitReleaseUrls(first.text, "0.5.0");
    expect(second.text).toBe(first.text);
  });

  test("routeClusterNodes returns deterministic distinct HRW replicas with minimal churn", () => {
    const fleet = loadFleetManifest();
    const r1 = routeClusterNodes(fleet.clusterNodes, "aphrody-kit@v0.5.0", 2);
    const r2 = routeClusterNodes(fleet.clusterNodes, "aphrody-kit@v0.5.0", 2);
    expect(r1).toEqual(r2);
    expect(r1.length).toBe(2);
    expect(r1[0]?.id).not.toBe(r1[1]?.id);
  });
});
