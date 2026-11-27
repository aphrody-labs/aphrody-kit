import { describe, expect, test } from "bun:test";
import {
  CoalescedImeMirror,
  CraftWebHostBridge,
  decodeCanvasFontIndex,
  encodeCanvasFontId,
  IME_CONTEXT_CHARS,
  isCanvasFallbackEligible,
  isCanvasFontId,
  probeWebCapabilities,
  resolveThreadingMode,
  resolveWebBackend,
} from "../src/index.ts";

describe("@aphrody/craft-web", () => {
  test("resolves WebGPU->WebGL2 fallback and threading capabilities", () => {
    expect(
      resolveWebBackend("webgpu-with-webgl2-fallback", {
        webgpu: true,
        webgl2: true,
      }),
    ).toBe("webgpu");
    expect(
      resolveWebBackend("webgpu-with-webgl2-fallback", {
        webgpu: false,
        webgl2: true,
      }),
    ).toBe("webgl2");
    expect(
      resolveWebBackend("webgpu-only", { webgpu: false, webgl2: true }),
    ).toBeNull();
    expect(
      resolveWebBackend("webgl2-only", { webgpu: true, webgl2: true }),
    ).toBe("webgl2");

    const liveCaps = probeWebCapabilities();
    expect(typeof liveCaps.sharedArrayBuffer).toBe("boolean");

    expect(
      resolveThreadingMode(
        { sharedArrayBuffer: true, atomics: true, atomicsWaitAsync: true },
        true,
      ),
    ).toBe("multi-threaded-wait-async");
    expect(
      resolveThreadingMode(
        { sharedArrayBuffer: true, atomics: true, atomicsWaitAsync: false },
        true,
      ),
    ).toBe("multi-threaded-polling");
    expect(
      resolveThreadingMode(
        { sharedArrayBuffer: false, atomics: false, atomicsWaitAsync: false },
        false,
      ),
    ).toBe("single-threaded-fallback");
  });

  test("high-bit CanvasFontId codec and Emoji/CJK fallback classifier", () => {
    const id = encodeCanvasFontId(42);
    expect(isCanvasFontId(id)).toBe(true);
    expect(decodeCanvasFontIndex(id)).toBe(42);
    expect(isCanvasFontId(42)).toBe(false);
    expect(decodeCanvasFontIndex(42)).toBeNull();

    expect(isCanvasFallbackEligible("🚀".codePointAt(0)!, "emoji")).toBe(true);
    expect(isCanvasFallbackEligible("漢".codePointAt(0)!, "emoji")).toBe(false);
    expect(
      isCanvasFallbackEligible("漢".codePointAt(0)!, "emoji-and-cjk"),
    ).toBe(true);
    expect(isCanvasFallbackEligible("A".codePointAt(0)!, "emoji-and-cjk")).toBe(
      false,
    );
  });

  test("CoalescedImeMirror maintains 512 UTF-16 sliding window and coalesces writes", () => {
    const doc = "x".repeat(2048);
    const ime = new CoalescedImeMirror();
    ime.scheduleSync(doc, 1000, 1000);
    ime.scheduleSync(doc, 1004, 1004);
    expect(ime.hasPendingSync).toBe(true);

    const snap = ime.flushSync();
    expect(snap).not.toBeNull();
    expect(ime.syncCount).toBe(1);
    expect(snap!.text.length).toBe(IME_CONTEXT_CHARS * 2);
    expect(ime.flushSync()).toBeNull();
  });

  test("CraftWebHostBridge handles semantic snapshots and command dispatch JSON-RPC", () => {
    const bridge = new CraftWebHostBridge();
    let exported = "";
    bridge.registerCommand("export.png", (args) => {
      exported = args.path ?? "out.png";
      return { ok: true, message: `exported ${exported}` };
    });
    bridge.setSemanticSnapshot([
      {
        id: 1,
        role: "button",
        label: "Export PNG",
        bounds: { x: 16, y: 16, width: 120, height: 36 },
        commandId: "export.png",
        children: [],
      },
    ]);

    expect(bridge.findByLabel("Export PNG")?.commandId).toBe("export.png");
    const snapRes = bridge.handleJsonRpc({
      jsonrpc: "2.0",
      id: 1,
      method: "semantic/snapshot",
    });
    expect((snapRes.result as { nodes: unknown[] }).nodes.length).toBe(1);

    const execRes = bridge.handleJsonRpc({
      jsonrpc: "2.0",
      id: 2,
      method: "command/dispatch",
      params: { id: "export.png", args: { path: "hero.png" } },
    });
    expect(execRes.result).toEqual({ ok: true, message: "exported hero.png" });
    expect(exported).toBe("hero.png");
  });
});
