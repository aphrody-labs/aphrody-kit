import { dlopen, FFIType, ptr, suffix } from "bun:ffi";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

const FRAME_MAGIC = new Uint8Array([0x41, 0x50, 0x48, 0x52]); // "APHR"
const FRAME_VERSION = 1;

export function resolveAbiLibraryPath(explicitPath?: string): string {
  if (explicitPath) return explicitPath;
  if (Bun.env.APHRODY_ABI_LIB) return Bun.env.APHRODY_ABI_LIB;
  const libName =
    process.platform === "win32"
      ? `aphrody_abi.${suffix}`
      : `libaphrody_abi.${suffix}`;
  // 1. Local Cargo workspace build output (preferred in dev/CI so fresh builds win over stale cache).
  const repoRoot = resolve(import.meta.dir, "..", "..", "..");
  for (const profile of ["debug", "release-thin", "release"]) {
    const candidate = resolve(repoRoot, "target", profile, libName);
    if (existsSync(candidate)) return candidate;
  }
  // 2. Prebuilt artifact cache (fetched from GitHub Releases — avoids local Cargo rebuilds).
  const cacheDir =
    Bun.env.APHRODY_PREBUILT_DIR ??
    resolve(homedir(), ".cache", "aphrody", "prebuilt");
  const prebuilt = resolve(cacheDir, libName);
  if (existsSync(prebuilt)) return prebuilt;
  throw new Error(
    `aphrody-abi shared library not found (${libName}). Fetch prebuilt with 'bun run fetch:prebuilt' or build with 'cargo build -p aphrody-abi'.`,
  );
}

export interface AphrodyAbi {
  readonly libraryPath: string;
  abiVersion(): number;
  wyhash64(data: Uint8Array, seed?: bigint): bigint;
  verifyFrame(frame: Uint8Array): boolean;
  frameMaxSize(): number;
  rendezvousPick(
    key: Uint8Array | string,
    nodeCount: number,
    seed?: bigint,
  ): number;
  craftContrastX100(fgRgb: number, bgRgb: number): number;
  craftOklchLerpRgb(c1Rgb: number, c2Rgb: number, t: number): number;
  craftFrameDiffPixels(
    a: Uint8Array,
    b: Uint8Array,
    tolerance?: number,
  ): number;
  craftImeWindowLen(totalUtf16: number, caretUtf16: number): number;
  encodeFrame(payload: Uint8Array, flags?: number): Uint8Array;
  close(): void;
}

export function openAphrodyAbi(explicitPath?: string): AphrodyAbi {
  const libraryPath = resolveAbiLibraryPath(explicitPath);
  const lib = dlopen(libraryPath, {
    aphrody_abi_version: {
      args: [],
      returns: FFIType.u32,
    },
    aphrody_wyhash64: {
      args: [FFIType.ptr, FFIType.u64, FFIType.u64],
      returns: FFIType.u64,
    },
    aphrody_frame_verify: {
      args: [FFIType.ptr, FFIType.u64],
      returns: FFIType.i32,
    },
    aphrody_frame_max_size: {
      args: [],
      returns: FFIType.u32,
    },
    aphrody_rendezvous_pick: {
      args: [FFIType.ptr, FFIType.u64, FFIType.u32, FFIType.u64],
      returns: FFIType.u32,
    },
    aphrody_craft_theme_contrast_x100: {
      args: [FFIType.u32, FFIType.u32],
      returns: FFIType.u32,
    },
    aphrody_craft_oklch_lerp_rgb: {
      args: [FFIType.u32, FFIType.u32, FFIType.u32],
      returns: FFIType.u32,
    },
    aphrody_craft_frame_diff_pixels: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.u64, FFIType.u8],
      returns: FFIType.i64,
    },
    aphrody_craft_ime_window_len: {
      args: [FFIType.u64, FFIType.u64],
      returns: FFIType.u64,
    },
  });

  const wyhash64 = (data: Uint8Array, seed = 0n): bigint => {
    const p = data.byteLength > 0 ? ptr(data) : null;
    return BigInt(
      lib.symbols.aphrody_wyhash64(p, BigInt(data.byteLength), seed),
    );
  };

  return {
    libraryPath,
    abiVersion: () => lib.symbols.aphrody_abi_version(),
    wyhash64,
    verifyFrame: (frame: Uint8Array) => {
      if (frame.byteLength === 0) return false;
      return (
        lib.symbols.aphrody_frame_verify(
          ptr(frame),
          BigInt(frame.byteLength),
        ) === 0
      );
    },
    frameMaxSize: () => lib.symbols.aphrody_frame_max_size(),
    rendezvousPick: (
      key: Uint8Array | string,
      nodeCount: number,
      seed = 0n,
    ) => {
      const bytes =
        typeof key === "string" ? new TextEncoder().encode(key) : key;
      const p = bytes.byteLength > 0 ? ptr(bytes) : null;
      return lib.symbols.aphrody_rendezvous_pick(
        p,
        BigInt(bytes.byteLength),
        nodeCount >>> 0,
        seed,
      );
    },
    craftContrastX100: (fgRgb: number, bgRgb: number) =>
      lib.symbols.aphrody_craft_theme_contrast_x100(fgRgb >>> 0, bgRgb >>> 0),
    craftOklchLerpRgb: (c1Rgb: number, c2Rgb: number, t: number) => {
      const clamped = Math.max(0, Math.min(1, t));
      return lib.symbols.aphrody_craft_oklch_lerp_rgb(
        c1Rgb >>> 0,
        c2Rgb >>> 0,
        Math.round(clamped * 1000),
      );
    },
    craftFrameDiffPixels: (a: Uint8Array, b: Uint8Array, tolerance = 0) => {
      if (a.byteLength !== b.byteLength) return -1;
      if (a.byteLength === 0) return 0;
      return Number(
        lib.symbols.aphrody_craft_frame_diff_pixels(
          ptr(a),
          ptr(b),
          BigInt(a.byteLength),
          tolerance & 0xff,
        ),
      );
    },
    craftImeWindowLen: (totalUtf16: number, caretUtf16: number) =>
      Number(
        lib.symbols.aphrody_craft_ime_window_len(
          BigInt(Math.max(0, totalUtf16)),
          BigInt(Math.max(0, caretUtf16)),
        ),
      ),
    encodeFrame: (payload: Uint8Array, flags = 0) => {
      const out = new Uint8Array(24 + payload.byteLength);
      const view = new DataView(out.buffer);
      out.set(FRAME_MAGIC, 0);
      view.setUint16(4, FRAME_VERSION, true);
      view.setUint16(6, flags & 0xffff, true);
      view.setUint32(8, payload.byteLength, true);
      view.setUint32(12, 0, true);
      view.setBigUint64(16, wyhash64(payload, BigInt(flags & 0xffff)), true);
      out.set(payload, 24);
      return out;
    },
    close: () => lib.close(),
  };
}
