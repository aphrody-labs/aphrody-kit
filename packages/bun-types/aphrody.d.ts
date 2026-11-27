// Type definitions for Aphrody / Bun built-in modules:
// bun:posix, bun:wasm, bun:cross, bun:compat, bun:gpu, bun:dioxus, bun:taffy

declare module "bun:posix" {
  export const POSIX_BUILTINS: readonly [
    "ls",
    "cat",
    "echo",
    "pwd",
    "cd",
    "export",
    "mkdir",
    "rm",
    "cp",
    "mv",
    "grep",
    "find",
    "wc",
    "head",
    "tail",
    "uname",
    "env",
    "which",
    "test",
    "[",
  ];

  export interface PosixShellOptions {
    cwd?: string;
    env?: Record<string, string>;
  }

  export interface PosixExecResult {
    stdout: string;
    stderr: string;
    exitCode: number;
    cwd: string;
  }

  export class PosixShell {
    cwd: string;
    env: Record<string, string>;
    lastExitCode: number;
    constructor(options?: PosixShellOptions);
    exec(command: string): Promise<PosixExecResult>;
  }

  export function execPosix(command: string, options?: PosixShellOptions): Promise<PosixExecResult>;
  export function posixToWindows(path: string, tempDir?: string): string;
  export function windowsToPosix(path: string): string;
}

declare module "bun:cross" {
  export type CrossCompileTarget =
    | "x86_64-pc-windows-msvc"
    | "x86_64-unknown-linux-gnu"
    | "aarch64-unknown-linux-gnu"
    | "x86_64-unknown-linux-musl";

  export interface CrossCompileOptions {
    target: CrossCompileTarget;
    lto?: "fat" | "thin";
    manifest: string;
    profile?: "release" | "dev";
    checkOnly?: boolean;
    dryRun?: boolean;
    targetDir?: string;
  }

  export interface CrossCompilePlan {
    target: CrossCompileTarget;
    lto: "fat" | "thin";
    manifest: string;
    profile: "release" | "dev";
    binaryFormat: "pe" | "elf";
    artifactExtension: ".exe" | "";
    linker: string;
    rustflags: string[];
    isolatedTargetDir: string;
    argv: string[];
    env: Record<string, string>;
  }

  export interface CrossCompileResult {
    ok: boolean;
    plan: CrossCompilePlan;
    executed: boolean;
    exitCode: number;
    stdout: string;
    stderr: string;
  }

  export function planCrossCompile(options: CrossCompileOptions): CrossCompilePlan;
  export function crossCompile(options: CrossCompileOptions): Promise<CrossCompileResult>;
}

declare module "bun:compat" {
  export type BinaryFormat =
    | "pe32"
    | "pe64"
    | "elf32"
    | "elf64"
    | "wasm_core"
    | "wasm_component"
    | "unknown";

  export type CompatHostPlatform = "windows_msvc" | "linux" | "macos" | "wasm_browser";
  export type CompatGraphicsApi = "vulkan" | "directx12" | "webgpu_wasm";

  export interface BinaryHeaderInfo {
    format: BinaryFormat;
    architecture: string;
    endianness: "little" | "big";
    entryAbi: string;
    magicHex: string;
  }

  export interface ErrnoNtStatusEntry {
    readonly errno: number;
    readonly posixName: string;
    readonly ntstatus: number;
    readonly ntstatusName: string;
    readonly win32Error: number;
  }

  export interface GraphicsDispatchDescriptor {
    targetBinary: BinaryFormat;
    host: CompatHostPlatform;
    graphicsApi: CompatGraphicsApi;
    translator: string;
    wgpuBackend: "dx12" | "vulkan" | "webgpu";
    zeroCopySurface: boolean;
    env: Record<string, string>;
  }

  export const ERRNO_NTSTATUS_TABLE: readonly ErrnoNtStatusEntry[];
  export function detectBinaryFormat(bytes: Uint8Array): BinaryHeaderInfo;
  export function errnoToNtStatus(errno: number): ErrnoNtStatusEntry | undefined;
  export function ntStatusToErrno(ntstatus: number): ErrnoNtStatusEntry | undefined;
  export function posixToNtPath(posix: string, tempDir?: string): string;
  export function ntToPosixPath(ntPath: string): string;
  export function resolveGraphicsDispatch(binary: BinaryFormat, host: CompatHostPlatform): GraphicsDispatchDescriptor;
}

declare module "bun:dioxus" {
  export interface UiNode {
    tag: string;
    props?: Record<string, string | number | boolean>;
    children?: Array<string | UiNode>;
  }

  export interface SsrDocumentOptions {
    title: string;
    lang?: string;
    inlineCss?: string;
    bodyHtml: string;
    hydrationData?: unknown;
  }

  export interface ReactiveSignal<T> {
    value: T;
    readonly version: number;
    subscribe(fn: (value: T) => void): () => void;
  }

  export function rsxAttrToTsx(attr: string): string;
  export function tsxAttrToRsx(attr: string): string;
  export function rsxHookToTsx(hook: string): string;
  export function escapeHtml(input: string): string;
  export function renderTsx(node: UiNode): string;
  export function renderRsx(node: UiNode): string;
  export function renderSsrDocument(opts: SsrDocumentOptions): string;
  export function signal<T>(initial: T): ReactiveSignal<T>;
}

declare module "bun:wasm" {
  export const WASM_TOOLCHAIN_2026: Readonly<{
    wasmBindgen: string;
    jsSys: string;
    webSys: string;
    wasmBindgenFutures: string;
    binaryen: string;
    wasmTools: string;
    witBindgen: string;
    wasmtime: string;
  }>;

  export type WasmBinaryKind = "core-module" | "component-model";
  export type WasmCompileTarget = "wasm32-unknown-unknown" | "wasm32-wasip2";
  export type WasmOptimizeLevel = "z" | "s" | "3";

  export interface CompileWasmOptions {
    entry: string;
    target: WasmCompileTarget;
    optimize?: WasmOptimizeLevel;
    outFile?: string;
    dryRun?: boolean;
  }

  export interface WasmMagicValidation {
    valid: boolean;
    magicHex: string;
    version: number;
    kind: "core-module" | "component-model" | "invalid";
  }

  export interface WasmCompilePlan {
    compiler: "rustc" | "clang" | "wat2wasm" | "wasm-tools" | "bun-build";
    target: WasmCompileTarget;
    optimize: WasmOptimizeLevel;
    entry: string;
    outFile: string;
    argv: string[];
    wasmOptArgv: string[] | null;
    env: Record<string, string>;
  }

  export interface WasmCompileResult {
    ok: boolean;
    plan: WasmCompilePlan;
    executed: boolean;
    exitCode: number;
    stdout: string;
    stderr: string;
    validation?: WasmMagicValidation;
    byteLength?: number;
  }

  export function inspectWasmHeader(bytes: Uint8Array): WasmBinaryKind;
  export function validateWasmMagic(bytes: Uint8Array): WasmMagicValidation;
  export function planWasmCompilation(options: CompileWasmOptions): WasmCompilePlan;
  export function compileWasm(options: CompileWasmOptions): Promise<WasmCompileResult>;
  export function copyLinearSlice(memory: WebAssembly.Memory, ptr: number, len: number): Uint8Array;
}

declare module "bun:taffy" {
  export type M3WindowClass = "compact" | "medium" | "expanded" | "large" | "extra-large";

  export interface TaffyRect {
    x: number;
    y: number;
    width: number;
    height: number;
  }

  export function classifyM3Window(widthDp: number): M3WindowClass;
  export function m3NavWidthDp(cls: M3WindowClass): number;
  export function resolveStickyDy(
    itemY: number,
    itemH: number,
    containerY: number,
    containerH: number,
    viewportY: number,
    topInset: number,
  ): number;
  export function computeFlexRow(
    availW: number,
    availH: number,
    gap: number,
    childWidths: number[],
  ): TaffyRect[];
}

declare module "bun:gpu" {
  import type { Material3KotlinBundle } from "bun:design";
  import type { GpuiElementSpec, RgbaColor } from "bun:gpui";
  import type { NagaValidationReport } from "bun:wgpu";

  export type WgpuBackend = "dx12" | "vulkan" | "metal" | "webgpu";

  export interface CentralWgpuConfig {
    backend: WgpuBackend;
    uniformBufferAlignment: 256;
    targetHz: number;
    preferLowMemoryHints: boolean;
    zeroCopyNagaSpv: boolean;
  }

  export const WGPU_MATERIAL_SURFACE_UNIFORM_BYTES: 64;
  export const WGPU_MATERIAL_SURFACE_UNIFORM_ALIGN: 16;

  export interface WgpuMaterialSurfaceUniform {
    bgRgba: RgbaColor;
    fgRgba: RgbaColor;
    borderRgba: RgbaColor;
    cornerRadiusDp: number;
    elevationDp: number;
    paddingHDp: number;
    paddingVDp: number;
  }

  export interface MaterialSurfaceTokenQuery {
    mode?: "light" | "dark";
    bgRole: string;
    fgRole?: string;
    borderRole?: string;
    shapeToken?: string;
    elevationLevel?: string;
    paddingHDp?: number;
    paddingVDp?: number;
  }

  export interface ReactNodeProps {
    id?: string;
    className?: string;
    bgRole?: string;
    fgRole?: string;
    borderRole?: string;
    shapeToken?: string;
    elevationLevel?: string;
    direction?: "row" | "column";
    width?: number;
    height?: number;
    padding?: number;
    gap?: number;
    focusId?: number;
    onClickAction?: string;
    placeholder?: string;
    children?: Array<ReactNodeDescriptor | string | number>;
  }

  export interface ReactNodeDescriptor {
    type: string;
    key?: string | number;
    props?: ReactNodeProps;
  }

  export interface ReactWgpuRenderPlan {
    gpuiSpec: GpuiElementSpec;
    rsx: string;
    uniforms: WgpuMaterialSurfaceUniform[];
    uniformBuffer: Uint8Array;
    wgslValidation: NagaValidationReport;
  }

  export function detectHostWgpuBackend(): WgpuBackend;
  export function alignUniformBufferSize(bytes: number): number;
  export function defaultCentralWgpuConfig(): CentralWgpuConfig;
  export function encodeMaterialSurfaceUniform(uniform: WgpuMaterialSurfaceUniform): Uint8Array;
  export function decodeMaterialSurfaceUniform(bytes: Uint8Array): WgpuMaterialSurfaceUniform;
  export function materialSurfaceUniformFromTokens(
    query: MaterialSurfaceTokenQuery,
    tokens?: Material3KotlinBundle,
  ): WgpuMaterialSurfaceUniform;
  export function reactElementToGpuiSpec(
    node: ReactNodeDescriptor,
    mode?: "light" | "dark",
    tokens?: Material3KotlinBundle,
  ): GpuiElementSpec;
  export function reactElementToRsx(node: ReactNodeDescriptor): string;
  export function buildReactWgpuRenderPlan(
    node: ReactNodeDescriptor,
    options?: { mode?: "light" | "dark"; wgsl?: string; tokens?: Material3KotlinBundle },
  ): ReactWgpuRenderPlan;
}

declare module "bun:tree-sitter" {
  export interface TreeSitterGrammarSpec {
    readonly id: string;
    readonly crateName: string;
    readonly crateVersion: string;
    readonly extensions: readonly string[];
    readonly symbolQuery: string;
  }

  export const TREE_SITTER_CORE_VERSION: string;
  export const TREE_SITTER_ABI_VERSION: 15;
  export const GRAMMAR_CATALOG: readonly TreeSitterGrammarSpec[];

  export function grammarForExtension(ext: string): TreeSitterGrammarSpec | undefined;
}

declare module "bun:llvm-ffi" {
  export type LlvmType = "void" | "i1" | "i8" | "i32" | "i64" | "f32" | "f64" | "ptr";
  export type LlvmBinOp = "add" | "sub" | "mul" | "sdiv" | "fadd" | "fsub" | "fmul" | "fdiv";

  export interface LlvmFunctionSpec {
    readonly name: string;
    readonly params: readonly [string, LlvmType][];
    readonly ret: LlvmType;
    readonly exportCAbi: boolean;
  }

  export function emitLlvmIrModule(moduleName: string, fn: LlvmFunctionSpec, op: LlvmBinOp): string;
  export function emitBunFfiDescriptor(fn: LlvmFunctionSpec): string;
}

declare module "bun:os" {
  export const MCP_PROTOCOL_VERSION: string;
  export const LINUX_KERNEL_RELEASE: string;
  export const UCP_VERSION: string;

  export interface McpToolDefinition {
    name: string;
    title: string;
    description: string;
    inputSchema: Record<string, unknown>;
    execute(args: Record<string, unknown>): Promise<unknown> | unknown;
  }

  export function posixToWindows(path: string, tempDir?: string): string;
  export function windowsToPosix(path: string): string;
  export function generateCloudflareCodeModeDts(tools: readonly McpToolDefinition[]): string;
  export function createAphrodyAgentHandler(tools: readonly McpToolDefinition[]): (req: Request) => Promise<Response>;
}

declare module "bun:wgpu" {
  export const GPUBufferUsage: Readonly<{
    MAP_READ: 0x0001;
    MAP_WRITE: 0x0002;
    COPY_SRC: 0x0004;
    COPY_DST: 0x0008;
    INDEX: 0x0010;
    VERTEX: 0x0020;
    UNIFORM: 0x0040;
    STORAGE: 0x0080;
    INDIRECT: 0x0100;
    QUERY_RESOLVE: 0x0200;
  }>;
  export const GPUTextureUsage: Readonly<{
    COPY_SRC: 0x01;
    COPY_DST: 0x02;
    TEXTURE_BINDING: 0x04;
    STORAGE_BINDING: 0x08;
    RENDER_ATTACHMENT: 0x10;
  }>;
  export type WgpuPowerPreference = "none" | "low-power" | "high-performance";
  export type NagaTarget = "spirv" | "hlsl" | "msl" | "glsl" | "wgsl";
  export interface WgpuAdapterInfo {
    name: string;
    vendor_id: number;
    device_id: number;
    backend: string;
    device_type: string;
    driver: string;
    driver_info: string;
    max_texture_dimension_2d: number;
    max_buffer_size: number;
    max_compute_workgroup_size_x: number;
    max_storage_buffers_per_shader_stage: number;
  }
  export interface NagaValidationReport {
    valid: boolean;
    entry_points: Array<{ name: string; stage: string; workgroup_size: [number, number, number] }>;
    global_variables: number;
    functions: number;
    error: string | null;
  }
  export interface NagaTranspileReport {
    ok: boolean;
    target: string;
    text: string | null;
    spirv_words: number[] | null;
    error: string | null;
  }
  export class WgpuDevice {
    readonly handle: bigint;
    readonly adapter: WgpuAdapterInfo;
    createShaderModule(wgsl: string): { readonly handle: bigint };
    createBuffer(desc: { size: number; usage: number }): { readonly handle: bigint; readonly size: number; readonly usage: number };
    writeBuffer(buffer: { readonly handle: bigint }, data: ArrayBufferView | Uint8Array, offset?: number): void;
    createTexture(desc: { width: number; height: number; usage?: number }): { readonly handle: bigint; readonly width: number; readonly height: number };
    createSampler(opts?: { linear?: boolean }): bigint;
    createComputePipeline(shader: { readonly handle: bigint }, entryPoint?: string): { readonly handle: bigint; readonly entryPoint: string };
    dispatchComputeReadback(pipeline: { readonly handle: bigint }, storageBuffer: { readonly handle: bigint; readonly size: number }, workgroups: [number, number?, number?]): Uint8Array;
    destroy(): void;
    [Symbol.dispose](): void;
  }
  export const naga: {
    validate(wgsl: string, libPath?: string): NagaValidationReport;
    transpile(wgsl: string, target: NagaTarget, libPath?: string): NagaTranspileReport;
  };
  export const wgpu: {
    enumerateAdapters(libPath?: string): WgpuAdapterInfo[];
    requestDevice(opts?: { powerPreference?: WgpuPowerPreference; libPath?: string }): WgpuDevice;
    naga: typeof naga;
  };
  export function installNavigatorGpu(): typeof wgpu;
}

declare module "bun:gpui" {
  import type { WgpuDevice } from "bun:wgpu";
  export type RgbaColor = [number, number, number, number];
  export interface GpuiStyleSpec {
    display?: string;
    flex_direction?: string;
    justify_content?: string;
    align_items?: string;
    flex_grow?: number;
    flex_shrink?: number;
    width?: number;
    height?: number;
    gap?: number;
    padding?: number;
    margin?: number;
    bg?: RgbaColor;
    border_color?: RgbaColor;
    border_width?: number;
    corner_radius?: number;
  }
  export interface GpuiElementSpec {
    id?: string;
    kind: string;
    text?: string;
    focus_id?: number;
    action?: string;
    style: GpuiStyleSpec;
    children: GpuiElementSpec[];
  }
  export function rgb(hex: number): RgbaColor;
  export function rgba(r: number, g: number, b: number, a?: number): RgbaColor;
  export function hsla(h: number, s: number, l: number, a?: number): RgbaColor;
  export class GpuiElement {
    id(value: string): this;
    text(value: string): this;
    flex(): this;
    grid(): this;
    flexRow(): this;
    flexCol(): this;
    justifyCenter(): this;
    justifyBetween(): this;
    itemsCenter(): this;
    flexGrow(value?: number): this;
    size(width: number, height: number): this;
    w(width: number): this;
    h(height: number): this;
    p(padding: number): this;
    m(margin: number): this;
    gap(gap: number): this;
    bg(color: RgbaColor): this;
    border(width: number, color: RgbaColor): this;
    rounded(radius: number): this;
    trackFocus(focusId: number): this;
    onAction(actionName: string): this;
    child(node: GpuiElement | string): this;
    children(nodes: ReadonlyArray<GpuiElement | string>): this;
  }
  export function div(id?: string): GpuiElement;
  export function hFlex(id?: string): GpuiElement;
  export function vFlex(id?: string): GpuiElement;
  export function text(value: string): GpuiElement;
  export function button(id: string, label: string): GpuiElement;
  export function input(id: string, placeholder?: string): GpuiElement;
  export function tabBar(id: string): GpuiElement;
  export function sidebar(id: string, width?: number): GpuiElement;
  export function dialog(id: string, title: string): GpuiElement;
  export class GpuiEntity<T> {
    readonly id: bigint;
    read(): { entity_id: number; version: number; state: T };
    update(next: T | ((prev: T) => T)): { entity_id: number; version: number; state: T };
  }
  export class GpuiWindow {
    readonly id: bigint;
    readonly width: number;
    readonly height: number;
    layout(root: GpuiElement | GpuiElementSpec): { window_id: number; width: number; height: number; quad_count: number; hitbox_count: number };
    hitTest(x: number, y: number): { id: string; kind: string; focus_id: number | null; action: string | null; x: number; y: number; w: number; h: number } | null;
    dispatchAction(focusId: number, action: string, payload?: unknown): { window_id: number; focus_id: number; action: string; payload: unknown };
    renderPng(device: WgpuDevice, maxBytes?: number): Uint8Array;
  }
  export class GpuiApplication {
    readonly id: bigint;
    constructor(libPath?: string);
    newEntity<T>(initialState: T): GpuiEntity<T>;
    openWindow(opts: { width: number; height: number }): GpuiWindow;
    destroy(): void;
    [Symbol.dispose](): void;
  }
}

declare module "bun:design" {
  import type { GpuiElementSpec } from "bun:gpui";
  import type { WgpuDevice } from "bun:wgpu";

  export const DESIGN_TARGETS: readonly [
    "gpui",
    "rsx",
    "tsx",
    "ts",
    "iced",
    "bevy",
    "egui",
    "taffy",
    "wgsl",
    "css",
    "design_md",
    "figcraft",
  ];
  export type DesignTarget = (typeof DESIGN_TARGETS)[number];
  export type ExtendedDesignTarget = DesignTarget | "swiftui";
  export const DESKTOP_ECOSYSTEMS: readonly [
    "material3_googlebook",
    "apple_liquid_glass",
    "fluent_mica",
    "omarchy",
  ];
  export type DesktopThemeKind = (typeof DESKTOP_ECOSYSTEMS)[number];
  export const WINDOW_TILING_ENGINES: readonly [
    "native_grid_snap",
    "hyprmac_bsp",
    "android_freeform",
    "fluent_snap_layout",
  ];
  export type WindowTilingEngine = (typeof WINDOW_TILING_ENGINES)[number];
  export type ThemeMode = "light" | "dark" | "neural_obsidian" | "oled_pitch";
  export type DesktopColorMode = ThemeMode | "high_contrast";
  export type SurfaceMode = "operate" | "persuade" | "read" | "experience";
  export type DesignSourceKind =
    | "authored"
    | "figcraft"
    | "code"
    | "recon"
    | "index"
    | "sitemap"
    | "image_capture"
    | "video_capture"
    | "agent_desktop"
    | "agent_browser";
  export interface DesignStyle {
    direction?: string | null;
    justify?: string | null;
    align?: string | null;
    width?: number | null;
    height?: number | null;
    flex_grow?: number | null;
    padding?: number | null;
    gap?: number | null;
    corner_radius?: number | null;
    shape_token?: string | null;
    elevation_level?: string | null;
    bg_role?: string | null;
    fg_role?: string | null;
    border_role?: string | null;
    border_width?: number | null;
    bg_hex?: string | null;
    fg_hex?: string | null;
    type_role?: string | null;
    font_size?: number | null;
    motion_spring?: string | null;
    opacity?: number | null;
    material?: string | null;
  }
  export interface DesignNode {
    id: string;
    name: string;
    kind: string;
    text?: string | null;
    style?: DesignStyle;
    a11y?: { role?: string | null; aria_label?: string | null; focusable?: boolean; action?: string | null };
    children?: DesignNode[];
  }
  export interface DesignDocument {
    schema: string;
    name: string;
    surface_mode: SurfaceMode;
    theme: ThemeMode;
    seed_hex?: string | null;
    source: DesignSourceKind;
    viewport_width: number;
    viewport_height: number;
    pages: Array<{ id: string; name: string; route: string; root: DesignNode }>;
  }
  export interface DesignAuditFinding {
    rule: string;
    severity: "error" | "warning" | "info";
    node_id: string;
    message: string;
    suggestion: string;
  }
  export interface DesignAuditReport {
    score: number;
    passed: boolean;
    error_count: number;
    warning_count: number;
    node_count: number;
    findings: DesignAuditFinding[];
  }
  export interface DesignOptimizeOutput {
    document: DesignDocument;
    result: { before_score: number; after_score: number; fixes_applied: string[]; report: DesignAuditReport };
  }
  export interface GeneratedArtifact {
    target: string;
    extension: string;
    code: string;
  }
  export interface ImageAnalysis {
    width: number;
    height: number;
    avg_luminance: number;
    detected_theme: ThemeMode;
    dominant_seed_hex: string;
    has_top_bar: boolean;
    has_left_sidebar: boolean;
  }
  export interface TypeScaleEntry {
    size_sp: number;
    line_height_sp: number;
    tracking_sp: number;
    weight_token: string;
  }
  export interface Material3KotlinBundle {
    namespace: string;
    tokensNamespace: string;
    nowInAndroidNamespace: string;
    ColorLightTokens: Record<string, string>;
    ColorDarkTokens: Record<string, string>;
    PaletteTokens: Record<string, string>;
    ShapeTokensDp: Record<string, number>;
    ElevationTokensDp: Record<string, number>;
    TypeScaleTokens: Record<string, TypeScaleEntry>;
    StandardMotionTokens: Record<string, number>;
    ExpressiveMotionTokens: Record<string, number>;
    NowInAndroidThemePalette: Record<string, string>;
  }
  export interface VideoKeyframe {
    timestampSec: number;
    label: string;
    png: Uint8Array;
  }
  export interface OmarchyThemePalette {
    name: string;
    title: string;
    author: string;
    description: string;
    mode: string;
    uses_m3_brand: boolean;
    accent: string;
    background: string;
    darker_background: string;
    lighter_background: string;
    foreground: string;
    dark_foreground: string;
    bright_foreground: string;
    selection: string;
    muted: string;
    red: string;
    green: string;
    blue: string;
    yellow: string;
    magenta: string;
    cyan: string;
    orange: string;
  }
  export interface AndroidDesktopSpec {
    android_version: string;
    api_level: number;
    arch: string;
    guest_channel: string;
  }
  export interface DesktopPresetsCatalog {
    schema: string;
    ecosystems: string[];
    tiling_engines: string[];
    android_desktop: AndroidDesktopSpec;
    omarchy_themes: OmarchyThemePalette[];
    spec: Record<string, unknown>;
  }
  export interface TilingOptions {
    variant?: string;
    margins_enabled?: boolean;
    margin_px?: number;
    top_inset_px?: number;
    bottom_inset_px?: number;
    split_ratio?: number;
    workspace?: number;
    scratchpad_open?: boolean;
    floating_apps?: string[];
  }
  export interface TiledWindowRect {
    index: number;
    zone_id: string;
    role: string;
    x: number;
    y: number;
    w: number;
    h: number;
    corner_radius: number;
    workspace: number;
    floating: boolean;
  }
  export interface TilingLayoutResult {
    engine: WindowTilingEngine;
    variant: string;
    viewport_width: number;
    viewport_height: number;
    work_area: TiledWindowRect;
    rects: TiledWindowRect[];
    preview_drop_zone: TiledWindowRect | null;
    scratchpad_rect: TiledWindowRect | null;
    workspace_count: number;
    active_workspace: number;
    fullscreen_allows_tiling: boolean;
    margins_enabled: boolean;
  }
  export interface DesktopThemeShader {
    kind: DesktopThemeKind;
    mode: DesktopColorMode;
    transparency: number;
    wgsl: string;
  }

  export const MATERIAL3_JSON_PATH: string;
  export function m3Tokens(): Material3KotlinBundle;
  export function loadMaterial3Json(path?: string): Promise<Material3KotlinBundle>;
  export function auditDesign(doc: DesignDocument | string): DesignAuditReport;
  export function optimizeDesign(doc: DesignDocument | string): DesignOptimizeOutput;
  export function generateDesign(doc: DesignDocument | string, target: ExtendedDesignTarget | string): GeneratedArtifact;
  export function generateAllTargets(doc: DesignDocument): Record<DesignTarget, GeneratedArtifact>;
  export function desktopPresets(): DesktopPresetsCatalog;
  export function selectDesktopTheme(opts: {
    theme: DesktopThemeKind | string;
    mode?: DesktopColorMode | string;
    tiling?: WindowTilingEngine | string;
    omarchyName?: string;
    transparency?: number;
  }): DesignDocument;
  export function computeTilingLayout(opts: {
    engine: WindowTilingEngine | string;
    width: number;
    height: number;
    windows: number;
    options?: TilingOptions;
  }): TilingLayoutResult;
  export function desktopThemeShader(opts: {
    theme: DesktopThemeKind | string;
    mode?: DesktopColorMode | string;
    transparency?: number;
  }): DesktopThemeShader;
  export function renderThemeShaderPng(
    device: WgpuDevice,
    opts: {
      theme: DesktopThemeKind | string;
      mode?: DesktopColorMode | string;
      transparency?: number;
      width?: number;
      height?: number;
      time?: number;
    },
  ): Uint8Array;
  export function designToGpuiSpec(doc: DesignDocument | string): GpuiElementSpec;
  export function designFromCode(source: string, name: string): DesignDocument;
  export function designFromRecon(markdown: string, name: string): DesignDocument;
  export function designFromSitemap(xml: string, name: string): DesignDocument;
  export function designFromIndex(index: string | object, name: string): DesignDocument;
  export function designFromDesktopTree(tree: string | object, name: string): DesignDocument;
  export function designFromBrowserSnapshot(snapshot: string, name: string): DesignDocument;
  export function designFromPng(png: Uint8Array, name: string): { document: DesignDocument; analysis: ImageAnalysis };
  export function designFromVideoKeyframes(frames: readonly VideoKeyframe[], name: string): DesignDocument;
  export function renderDesignPng(
    doc: DesignDocument,
    device: WgpuDevice,
    opts?: { width?: number; height?: number },
  ): {
    png: Uint8Array;
    layout: { window_id: number; width: number; height: number; quad_count: number; hitbox_count: number };
    spec: GpuiElementSpec;
  };
  export function captureDesktopDesign(opts?: {
    app?: string;
    name?: string;
    maxDepth?: number;
  }): Promise<{ document: DesignDocument; tree: unknown }>;
  export function captureBrowserDesign(
    url: string,
    opts?: { name?: string; session?: string; keepOpen?: boolean },
  ): Promise<{ document: DesignDocument; snapshot: string }>;
  export function probeVideoDuration(path: string): Promise<number>;
  export function extractVideoKeyframes(path: string, opts?: { count?: number; width?: number }): Promise<VideoKeyframe[]>;
  export function designFromVideo(
    path: string,
    name: string,
    opts?: { count?: number; width?: number },
  ): Promise<{ document: DesignDocument; frames: VideoKeyframe[] }>;
}

declare module "bun:aphrody" {
  export * from "bun:wgpu";
  export * from "bun:gpui";
  export * from "bun:design";
  export const design: typeof import("bun:design");
  import type { GpuiApplication, GpuiElement, GpuiEntity, GpuiWindow } from "bun:gpui";
  import type { WgpuDevice } from "bun:wgpu";
  export function tw(el: GpuiElement, classes: string): GpuiElement;
  export function useSignal<T>(app: GpuiApplication, initial: T): {
    readonly entity: GpuiEntity<T>;
    get(): T;
    set(next: T | ((prev: T) => T)): number;
    version(): number;
  };
  export function renderSsrDocument(title: string, root: GpuiElement, libPath?: string): string;
  export function frameworkSummary(libPath?: string): {
    framework: string;
    layers: string[];
    component_count: number;
    zero_jsc_v8: boolean;
  };
  export function renderDualTarget(opts: {
    title: string;
    window: GpuiWindow;
    device: WgpuDevice;
    tree: GpuiElement;
  }): {
    layout: ReturnType<GpuiWindow["layout"]>;
    gpuPng: Uint8Array;
    ssrHtml: string;
  };
}
