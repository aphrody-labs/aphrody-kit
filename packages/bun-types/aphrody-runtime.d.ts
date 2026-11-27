// Aphrody Labs live Bun 1.4.6+ runtime augmentations closing gaps between
// upstream oven-sh/bun `packages/bun-types` and the live Bun runtime binary.

interface ReadableStream<R = any> {
  /** Consume the stream as a UTF-8 string (native Bun ReadableStream prototype method). */
  text(): Promise<string>;
  /** Consume the stream as parsed JSON (native Bun ReadableStream prototype method). */
  json(): Promise<any>;
  /** Consume the stream as a Uint8Array (native Bun ReadableStream prototype method). */
  bytes(): Promise<Uint8Array<ArrayBuffer>>;
  /** Consume the stream as a Blob (native Bun ReadableStream prototype method). */
  blob(): Promise<Blob>;
}

declare module "bun" {
  /**
   * Register a compile-time Bun macro handler by internal identifier.
   * Present on live Bun 1.4.6+ runtime.
   */
  function registerMacro(id: number, fn: (...args: any[]) => unknown): void;
}
