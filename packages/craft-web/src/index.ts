/**
 * Browser & Wasm runtime bridge uniting `zed/crates/gpui_web`, `storytold/craft-web-host`,
 * and AccessKit/MCP semantic UI automation (`gpui-agent` / `egui_kittest` parity).
 */

export type GpuBackendKind =
  "webgpu" | "webgl2" | "vulkan" | "metal" | "dx12" | "null";
export type WebBackendPreference =
  "webgpu-with-webgl2-fallback" | "webgpu-only" | "webgl2-only";
export type CanvasFontFallback = "disabled" | "emoji" | "emoji-and-cjk";
export type WebThreadingMode =
  | "multi-threaded-wait-async"
  | "multi-threaded-polling"
  | "single-threaded-fallback";

export const IME_CONTEXT_CHARS = 512;
export const IME_EDGE_MARGIN = 128;
export const CANVAS_FONT_BIT = 0x8000_0000;

export interface WebCapabilities {
  readonly sharedArrayBuffer: boolean;
  readonly atomics: boolean;
  readonly atomicsWaitAsync: boolean;
  readonly webgpu: boolean;
  readonly webgl2: boolean;
  readonly offscreenCanvas: boolean;
}

/** Probe browser/runtime WebGPU, WebGL2, OffscreenCanvas, and COOP/COEP SharedArrayBuffer support. */
export function probeWebCapabilities(
  env: Record<string, unknown> = globalThis as Record<string, unknown>,
): WebCapabilities {
  const nav = env.navigator as Record<string, unknown> | undefined;
  const atomics = env.Atomics as Record<string, unknown> | undefined;
  return {
    sharedArrayBuffer: typeof env.SharedArrayBuffer === "function",
    atomics: typeof atomics === "object" && atomics !== null,
    atomicsWaitAsync: typeof atomics?.waitAsync === "function",
    webgpu: typeof nav?.gpu === "object" && nav.gpu !== null,
    webgl2: typeof env.WebGL2RenderingContext === "function",
    offscreenCanvas: typeof env.OffscreenCanvas === "function",
  };
}

export function resolveWebBackend(
  preference: WebBackendPreference,
  caps: Pick<WebCapabilities, "webgpu" | "webgl2">,
): "webgpu" | "webgl2" | null {
  switch (preference) {
    case "webgpu-with-webgl2-fallback":
      if (caps.webgpu) return "webgpu";
      if (caps.webgl2) return "webgl2";
      return null;
    case "webgpu-only":
      return caps.webgpu ? "webgpu" : null;
    case "webgl2-only":
      return caps.webgl2 ? "webgl2" : null;
  }
}

export function resolveThreadingMode(
  caps: Pick<
    WebCapabilities,
    "sharedArrayBuffer" | "atomics" | "atomicsWaitAsync"
  >,
  sharedWasmMemory = false,
): WebThreadingMode {
  if (caps.sharedArrayBuffer && caps.atomics && sharedWasmMemory) {
    return caps.atomicsWaitAsync
      ? "multi-threaded-wait-async"
      : "multi-threaded-polling";
  }
  return "single-threaded-fallback";
}

export function encodeCanvasFontId(index: number): number {
  return ((index >>> 0) | CANVAS_FONT_BIT) >>> 0;
}

export function isCanvasFontId(fontId: number): boolean {
  return ((fontId >>> 0) & CANVAS_FONT_BIT) !== 0;
}

export function decodeCanvasFontIndex(fontId: number): number | null {
  if (!isCanvasFontId(fontId)) return null;
  return ((fontId >>> 0) & ~CANVAS_FONT_BIT) >>> 0;
}

export function isCanvasFallbackEligible(
  codePoint: number,
  mode: CanvasFontFallback,
): boolean {
  if (mode === "disabled") return false;
  const isEmoji =
    (codePoint >= 0x2300 && codePoint <= 0x23ff) ||
    (codePoint >= 0x2600 && codePoint <= 0x27bf) ||
    (codePoint >= 0x1f000 && codePoint <= 0x1faff) ||
    codePoint === 0xfe0f ||
    codePoint === 0x200d;
  if (mode === "emoji") return isEmoji;
  const isCjk =
    (codePoint >= 0x3000 && codePoint <= 0x30ff) ||
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7af) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0x20000 && codePoint <= 0x2a6df);
  return isEmoji || isCjk;
}

export interface ImeMirrorSnapshot {
  readonly windowStartUtf16: number;
  readonly windowEndUtf16: number;
  readonly text: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
}

/**
 * Coalesced 512 UTF-16 sliding-window `<textarea>` mirror matching `gpui_web/src/ime_mirror.rs`.
 * Guarantees at most one DOM mutation per event-loop turn so browser/mobile IMEs never reset mid-gesture.
 */
export class CoalescedImeMirror {
  private windowStart = 0;
  private windowEnd = 0;
  private mirroredText = "";
  private selStart = 0;
  private selEnd = 0;
  private dirty = false;
  private flushCount = 0;

  get syncCount(): number {
    return this.flushCount;
  }

  get hasPendingSync(): boolean {
    return this.dirty;
  }

  static computeWindowBounds(
    totalUtf16: number,
    caretUtf16: number,
  ): readonly [number, number] {
    const caret = Math.max(0, Math.min(totalUtf16, caretUtf16));
    const start = Math.max(0, caret - IME_CONTEXT_CHARS);
    const end = Math.min(totalUtf16, caret + IME_CONTEXT_CHARS);
    return [start, end] as const;
  }

  scheduleSync(
    fullText: string,
    selStartUtf16: number,
    selEndUtf16: number,
  ): void {
    const total = fullText.length;
    const selA = Math.max(0, Math.min(total, selStartUtf16));
    const selB = Math.max(0, Math.min(total, selEndUtf16));
    const caret = selB;

    const needsRecenter =
      this.mirroredText.length === 0 ||
      (this.windowStart > 0 && selA < this.windowStart + IME_EDGE_MARGIN) ||
      (this.windowEnd < total && selB + IME_EDGE_MARGIN > this.windowEnd) ||
      this.windowEnd > total;

    const [start, end] = needsRecenter
      ? CoalescedImeMirror.computeWindowBounds(total, caret)
      : ([this.windowStart, this.windowEnd] as const);

    const nextText = fullText.slice(start, end);
    const relStart = Math.max(0, selA - start);
    const relEnd = Math.max(0, selB - start);

    if (
      nextText !== this.mirroredText ||
      start !== this.windowStart ||
      end !== this.windowEnd ||
      relStart !== this.selStart ||
      relEnd !== this.selEnd
    ) {
      this.windowStart = start;
      this.windowEnd = end;
      this.mirroredText = nextText;
      this.selStart = relStart;
      this.selEnd = relEnd;
      this.dirty = true;
    }
  }

  flushSync(): ImeMirrorSnapshot | null {
    if (!this.dirty) return null;
    this.dirty = false;
    this.flushCount += 1;
    return {
      windowStartUtf16: this.windowStart,
      windowEndUtf16: this.windowEnd,
      text: this.mirroredText,
      selectionStart: this.selStart,
      selectionEnd: this.selEnd,
    };
  }
}

export type SemanticRole =
  | "window"
  | "panel"
  | "toolbar"
  | "canvas"
  | "button"
  | "text-input"
  | "checkbox"
  | "list"
  | "list-item"
  | "dialog"
  | "label";

export interface SemanticNode {
  readonly id: number;
  readonly role: SemanticRole;
  readonly label: string;
  readonly bounds: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly commandId?: string;
  readonly focused?: boolean;
  readonly disabled?: boolean;
  readonly children: readonly number[];
}

export interface HostMessage {
  readonly type: "ready" | "command" | "semantic-snapshot" | "error";
  readonly id?: string;
  readonly payload?: unknown;
}

export type CommandHandler = (args: Record<string, string>) => {
  readonly ok: boolean;
  readonly message: string;
};

/**
 * Typed host-page & MCP JSON-RPC bridge (`craft-web-host` + `gpui-agent` parity).
 */
export class CraftWebHostBridge {
  private readonly commands = new Map<string, CommandHandler>();
  private snapshot: readonly SemanticNode[] = [];

  registerCommand(id: string, handler: CommandHandler): void {
    this.commands.set(id, handler);
  }

  setSemanticSnapshot(nodes: readonly SemanticNode[]): void {
    this.snapshot = nodes;
  }

  findByLabel(label: string): SemanticNode | undefined {
    return this.snapshot.find((n) => n.label === label);
  }

  handleJsonRpc(request: {
    readonly jsonrpc: "2.0";
    readonly id: number | string;
    readonly method: string;
    readonly params?: Record<string, unknown>;
  }): {
    readonly jsonrpc: "2.0";
    readonly id: number | string;
    readonly result?: unknown;
    readonly error?: { readonly code: number; readonly message: string };
  } {
    if (request.method === "semantic/snapshot") {
      return {
        jsonrpc: "2.0",
        id: request.id,
        result: { nodes: this.snapshot },
      };
    }
    if (request.method === "command/list") {
      return {
        jsonrpc: "2.0",
        id: request.id,
        result: { commands: [...this.commands.keys()].sort() },
      };
    }
    if (request.method === "command/dispatch") {
      const cmdId = String(request.params?.id ?? "");
      const handler = this.commands.get(cmdId);
      if (!handler) {
        return {
          jsonrpc: "2.0",
          id: request.id,
          error: { code: -32601, message: `Unknown command '${cmdId}'` },
        };
      }
      const rawArgs = (request.params?.args ?? {}) as Record<string, unknown>;
      const args: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawArgs)) args[k] = String(v);
      return { jsonrpc: "2.0", id: request.id, result: handler(args) };
    }
    return {
      jsonrpc: "2.0",
      id: request.id,
      error: { code: -32601, message: `Unknown method '${request.method}'` },
    };
  }
}
