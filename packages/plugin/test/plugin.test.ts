import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  marketplaceJson,
  pluginManifest,
  render,
  writeMarketplace,
} from "../src/index.ts";

describe("@aphrody/plugin", () => {
  test("pluginManifest validates name and drops empty fields", () => {
    const manifest = JSON.parse(
      pluginManifest({
        name: "aphrody-kit",
        version: "0.2.0",
        description: "",
        keywords: [],
        license: "MIT OR Apache-2.0",
      }),
    ) as Record<string, unknown>;
    expect(manifest.name).toBe("aphrody-kit");
    expect(manifest.version).toBe("0.2.0");
    expect(manifest.description).toBeUndefined();
    expect(manifest.keywords).toBeUndefined();
    expect(() => pluginManifest({ name: "bad name!" })).toThrow();
  });

  test("marketplaceJson rejects duplicate plugin entries and writeMarketplace is idempotent", async () => {
    const doc = {
      name: "aphrody",
      owner: { name: "Aphrody Labs", email: "contact@aphrody.com" },
      plugins: [{ name: "aphrody-kit", source: "./plugin", version: "0.2.0" }],
    };
    const rendered = marketplaceJson(doc);
    expect(rendered).toContain('"aphrody-kit"');

    expect(() =>
      marketplaceJson({
        ...doc,
        plugins: [
          { name: "dup", source: "./a" },
          { name: "dup", source: "./b" },
        ],
      }),
    ).toThrow(/listed twice/);

    const dir = mkdtempSync(join(tmpdir(), "aphrody-plugin-test-"));
    try {
      expect(await writeMarketplace(dir, doc)).toBe(true);
      expect(await writeMarketplace(dir, doc)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("statusline render formats model, dir, context, and cost", () => {
    const prev = Bun.env.AGENTKIT_STATUSLINE_FLEET;
    Bun.env.AGENTKIT_STATUSLINE_FLEET = "0";
    try {
      const out = Bun.stripANSI(
        render({
          model: { display_name: "Gemini" },
          workspace: { current_dir: "/tmp/demo" },
          context_window: { used_percentage: 42 },
          cost: { total_cost_usd: 0.12 },
        }),
      );
      expect(out).toContain("Gemini");
      expect(out).toContain("demo");
      expect(out).toContain("ctx 42%");
      expect(out).toContain("$0.12");
    } finally {
      if (prev === undefined) delete Bun.env.AGENTKIT_STATUSLINE_FLEET;
      else Bun.env.AGENTKIT_STATUSLINE_FLEET = prev;
    }
  });
});
