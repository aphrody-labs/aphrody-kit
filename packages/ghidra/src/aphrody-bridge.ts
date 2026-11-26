/**
 * Aphrody Ghidra <-> Tree-sitter + LLVM binary analysis integration bridge.
 * Connects `@aphrody/ghidra` decompilation outputs with `crates/tree_sitter`
 * and native LLVM/AOT inspection targets under `crates/os/llvm_ir_ffi`.
 */
export interface GhidraTreeSitterLlvmBinding {
  package: "@aphrody/ghidra";
  treeSitterCrate: "crates/tree_sitter";
  llvmAotCrate: "crates/compiler/llvm_ir_ffi";
  supportedIrFormats: readonly ["llvm-ir", "c-decompiled", "pcode-json"];
}

export const GHIDRA_APHRODY_BINDING: GhidraTreeSitterLlvmBinding = {
  package: "@aphrody/ghidra",
  treeSitterCrate: "crates/tree_sitter",
  llvmAotCrate: "crates/compiler/llvm_ir_ffi",
  supportedIrFormats: ["llvm-ir", "c-decompiled", "pcode-json"],
};
