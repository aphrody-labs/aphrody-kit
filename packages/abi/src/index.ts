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
  // 1. Prebuilt artifact cache (fetched from GitHub Releases — avoids local Cargo rebuilds).
  const cacheDir =
    Bun.env.APHRODY_PREBUILT_DIR ??
    resolve(homedir(), ".cache", "aphrody", "prebuilt");
  const prebuilt = resolve(cacheDir, libName);
  if (existsSync(prebuilt)) return prebuilt;
  // 2. Local Cargo workspace build output.
  const repoRoot = resolve(import.meta.dir, "..", "..", "..");
  for (const profile of ["release-thin", "release", "debug"]) {
    const candidate = resolve(repoRoot, "target", profile, libName);
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(
    `aphrody-abi shared library not found (${libName}). Fetch prebuilt with 'bun run fetch:prebuilt' or build with 'cargo build -p aphrody-abi'.`,
  );
}

export interface AphrodyAbi {
  readonly libraryPath: string;
  abiVersion(): number;
  wyhash64(data: Uint8Array, seed?: bigint): bigint;
  verifyFrame(frame: Uint8Array): boolean;
  craftContrastX100(fgRgb: number, bgRgb: number): number;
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
    aphrody_craft_theme_contrast_x100: {
      args: [FFIType.u32, FFIType.u32],
      returns: FFIType.u32,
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
    craftContrastX100: (fgRgb: number, bgRgb: number) =>
      lib.symbols.aphrody_craft_theme_contrast_x100(fgRgb >>> 0, bgRgb >>> 0),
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
