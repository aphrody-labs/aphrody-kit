import { describe, expect, test } from "bun:test";
import { openAphrodyAbi } from "../src/index.ts";

describe("@aphrody/abi — Bun FFI <-> Rust C ABI", () => {
  test("calls aphrody_abi_version, wyhash64, frame_verify, contrast, oklch_lerp, frame_diff, and ime_window", () => {
    const abi = openAphrodyAbi();
    try {
      expect(abi.abiVersion()).toBe((1 << 16) | 2);
      expect(abi.frameMaxSize()).toBe(16 * 1024 * 1024);
      const shard = abi.rendezvousPick("aphrody-kit", 4, 7n);
      expect(shard).toBeGreaterThanOrEqual(0);
      expect(shard).toBeLessThan(4);
      expect(abi.rendezvousPick("aphrody-kit", 4, 7n)).toBe(shard);
      expect(
        abi.wyhash64(new TextEncoder().encode("aphrody-wire-v1"), 7n),
      ).toBe(0x30d07f43dfe56bd2n);
      expect(abi.wyhash64(new Uint8Array(0), 7n)).toBeTypeOf("bigint");

      const payload = new TextEncoder().encode("aphrody-bun-ffi-zerocopy");
      const frame = abi.encodeFrame(payload, 9);
      expect(abi.verifyFrame(frame)).toBe(true);

      // Flipping a single payload bit must fail zero-copy frame verification.
      const tampered = frame.slice();
      tampered[tampered.length - 1] =
        (tampered[tampered.length - 1] ?? 0) ^ 0x01;
      expect(abi.verifyFrame(tampered)).toBe(false);

      // WCAG 2.2 black-on-white contrast = 21.00 (2100).
      expect(abi.craftContrastX100(0xffffff, 0x000000)).toBe(2100);
      // Vice City Sunset foreground (#FAF8FC) on canvas (#0D0B14) exceeds 18:1.
      expect(abi.craftContrastX100(0xfaf8fc, 0x0d0b14)).toBeGreaterThan(1800);

      // OKLCH perceptual interpolation
      const mid = abi.craftOklchLerpRgb(0xff2e93, 0x3b82f6, 0.5);
      expect(mid).not.toBe(0xff2e93);
      expect(mid).not.toBe(0x3b82f6);

      // Frame RGBA8 visual diff
      const a = new Uint8Array([10, 20, 30, 255, 10, 20, 30, 255]);
      const b = new Uint8Array([10, 20, 30, 255, 240, 20, 30, 255]);
      expect(abi.craftFrameDiffPixels(a, b, 0)).toBe(1);
      expect(abi.craftFrameDiffPixels(a, a, 0)).toBe(0);

      // gpui_web 512-per-side IME mirror window
      expect(abi.craftImeWindowLen(4096, 2048)).toBe(1024);
    } finally {
      abi.close();
    }
  });
});
