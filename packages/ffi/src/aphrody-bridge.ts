/**
 * Aphrody FFI <-> Compiler & Native Bridge integration.
 * Connects `bun:ffi`/`bun:cc` native library bindings with `packages/bun-aphrody-os`,
 * `src/compat_bridge`, and `src/wgpu_gpui_ffi`.
 */
export interface FfiCompilerBinding {
  package: "@aphrody/ffi";
  compilerPackage: "packages/bun-aphrody-os";
  rustBridgeCrates: readonly ["src/compat_bridge", "src/wgpu_gpui_ffi"];
  abi: "C";
}

export const FFI_COMPILER_BINDING: FfiCompilerBinding = {
  package: "@aphrody/ffi",
  compilerPackage: "packages/bun-aphrody-os",
  rustBridgeCrates: ["src/compat_bridge", "src/wgpu_gpui_ffi"],
  abi: "C",
};
