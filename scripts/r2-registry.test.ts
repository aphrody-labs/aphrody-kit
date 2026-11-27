import { describe, expect, test } from "bun:test";
import { buildPackument } from "./generate-r2-registry.ts";

describe("R2 static npm registry generator", () => {
  test("produces valid npm packument with sha1 shasum and sha512 SRI integrity", () => {
    const bytes = new TextEncoder().encode("aphrody-tarball-fixture");
    const doc = buildPackument(
      {
        name: "@aphrody/craft-web",
        version: "0.5.0",
        description: "Craft web bridge",
        license: "MIT OR Apache-2.0",
      },
      bytes,
      "https://cdn.aphrody.com/npm/@aphrody/craft-web/-/aphrody-craft-web-0.5.0.tgz",
      "2026-11-27T12:00:00.000Z",
    );

    expect(doc.name).toBe("@aphrody/craft-web");
    expect(doc["dist-tags"].latest).toBe("0.5.0");
    const v = doc.versions["0.5.0"]!;
    expect(v.dist.shasum).toMatch(/^[a-f0-9]{40}$/);
    expect(v.dist.integrity).toMatch(/^sha512-[A-Za-z0-9+/=]+$/);
    expect(v.dist.fileSize).toBe(bytes.byteLength);
  });
});
