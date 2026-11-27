import { describe, expect, expectTypeOf, test } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const PKG_DIR = resolve(import.meta.dir, "..");

describe("@aphrody/bun-types — live Bun 1.4.6+ runtime & compile-time type parity", () => {
  test("every live property on Bun is declared in @aphrody/bun-types", () => {
    let allDts = "";
    for (const rel of new Glob("**/*.d.ts").scanSync({ cwd: PKG_DIR })) {
      allDts += `\n${readFileSync(join(PKG_DIR, rel), "utf8")}`;
    }

    const liveKeys = Object.getOwnPropertyNames(Bun).sort();
    const missing = liveKeys.filter(
      (key) => !new RegExp(`\\b${key.replace("$", "\\$")}\\b`).test(allDts),
    );
    expect(missing).toEqual([]);
  });

  test("Bun.diff runtime and strict types match", () => {
    const patch = Bun.diff.createPatch("alpha\nbeta\n", "alpha\ngamma\n", {
      oldFileName: "a/demo.txt",
      newFileName: "b/demo.txt",
    });
    expectTypeOf(patch).toEqualTypeOf<string>();
    expect(patch).toContain("-beta");
    expect(patch).toContain("+gamma");

    const applied = Bun.diff.applyPatch("alpha\nbeta\n", patch);
    expect(applied).toBe("alpha\ngamma\n");

    const lines = Bun.diff.lines("a\nb\n", "a\nc\n");
    expect(lines.length).toBeGreaterThanOrEqual(2);
    const parsed = Bun.diff.parsePatch(patch);
    expect(parsed.length).toBe(1);
  });

  test("Bun.TOML.stringify, Bun.YAML, Bun.XML, Bun.JSONC, Bun.JSON5, Bun.JSONL", () => {
    const toml = Bun.TOML.stringify({ name: "aphrody-kit", port: 4379 });
    expectTypeOf(toml).toEqualTypeOf<string>();
    expect(toml).toContain('name = "aphrody-kit"');
    expect(Bun.TOML.parse(toml)).toEqual({ name: "aphrody-kit", port: 4379 });

    const jsonc = Bun.JSONC.parse('{ /* comment */ "ok": true }') as {
      ok: boolean;
    };
    expect(jsonc.ok).toBe(true);

    const json5 = Bun.JSON5.parse("{ ok: true, }") as { ok: boolean };
    expect(json5.ok).toBe(true);

    const jsonl = Bun.JSONL.parse('{"a":1}\n{"a":2}\n');
    expect(jsonl).toEqual([{ a: 1 }, { a: 2 }]);

    const yaml = Bun.YAML.stringify({ env: "prod" });
    expect(yaml).toContain("env: prod");
  });

  test("ReadableStream.{text,json,bytes,blob} and Response.textStream() live parity", async () => {
    const makeStream = (s: string) =>
      new ReadableStream<Uint8Array<ArrayBuffer>>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(s));
          controller.close();
        },
      });

    const text = await makeStream("hello-bun-types").text();
    expectTypeOf(text).toEqualTypeOf<string>();
    expect(text).toBe("hello-bun-types");

    const parsed = (await makeStream('{"kit":true}').json()) as {
      kit: boolean;
    };
    expect(parsed.kit).toBe(true);

    const bytes = await makeStream("abc").bytes();
    expectTypeOf(bytes).toEqualTypeOf<Uint8Array<ArrayBuffer>>();
    expect(bytes.byteLength).toBe(3);

    const blob = await makeStream("blob").blob();
    expectTypeOf(blob).toEqualTypeOf<Blob>();
    expect(blob.size).toBe(4);

    const chunks = await Array.fromAsync(
      new Response("stream-ok").textStream(),
    );
    expect(chunks.join("")).toBe("stream-ok");
  });

  test("Bun.hash.rapidhash, Bun.deepMatch, Bun.randomUUIDv5, Bun.randomUUIDv7", () => {
    const h = Bun.hash.rapidhash("aphrody-bun-types");
    expectTypeOf(h).toEqualTypeOf<bigint>();
    expect(h).toBeGreaterThan(0n);

    expect(Bun.deepMatch({ a: 1 }, { a: 1, b: 2 })).toBe(true);
    expect(Bun.deepMatch({ a: 1, b: 2 }, { a: 1 })).toBe(false);

    const v5 = Bun.randomUUIDv5(
      "aphrody-kit",
      "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
    );
    expectTypeOf(v5).toEqualTypeOf<string>();
    expect(v5.length).toBe(36);

    const v7 = Bun.randomUUIDv7();
    expectTypeOf(v7).toEqualTypeOf<string>();
    expect(v7.length).toBe(36);
  });

  test("Aphrody built-in module declarations compile cleanly", () => {
    type PosixResult = import("bun:posix").PosixExecResult;
    type WasmValidation = import("bun:wasm").WasmMagicValidation;
    type BinaryInfo = import("bun:compat").BinaryHeaderInfo;
    type M3Class = import("bun:taffy").M3WindowClass;

    expectTypeOf<PosixResult["exitCode"]>().toEqualTypeOf<number>();
    expectTypeOf<WasmValidation["valid"]>().toEqualTypeOf<boolean>();
    expectTypeOf<BinaryInfo["endianness"]>().toEqualTypeOf<"little" | "big">();
    expectTypeOf<M3Class>().toEqualTypeOf<
      "compact" | "medium" | "expanded" | "large" | "extra-large"
    >();
  });
});
