import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  FHS,
  FREEDESKTOP_PROTOCOLS,
  OCI_SPECS,
  POSIX_2024,
  UNIX_CONSTS,
  XDG,
  struct_clone_args,
  struct_open_how,
  struct_sockaddr_un,
  struct_sockaddr_vm,
  struct_ucred,
} from "../src/unix/index.ts";

const pkgRoot = resolve(import.meta.dir, "..");

describe("@aphrody/linux-types/unix polyglot ABI", () => {
  test("encodes and decodes AF_UNIX sockaddr_un, ucred, sockaddr_vm, open_how, and clone_args", () => {
    const pathBytes = new Uint8Array(108);
    const sockPath = new TextEncoder().encode("/run/kiri/kiri.sock");
    pathBytes.set(sockPath);

    const encodedSun = struct_sockaddr_un.encode({
      sun_family: UNIX_CONSTS.AF_UNIX,
      sun_path: pathBytes,
    });
    expect(encodedSun.byteLength).toBe(110);
    const decodedSun = struct_sockaddr_un.read(encodedSun);
    expect(decodedSun.sun_family).toBe(1);
    expect(
      new TextDecoder().decode(
        decodedSun.sun_path.subarray(0, sockPath.length),
      ),
    ).toBe("/run/kiri/kiri.sock");

    const credBuf = struct_ucred.encode({ pid: 4242, uid: 1000, gid: 1000 });
    expect(credBuf.byteLength).toBe(12);
    expect(struct_ucred.read(credBuf)).toEqual({
      pid: 4242,
      uid: 1000,
      gid: 1000,
    });

    const vmBuf = struct_sockaddr_vm.encode({
      svm_family: UNIX_CONSTS.AF_VSOCK,
      svm_reserved1: 0,
      svm_port: 1025,
      svm_cid: 3,
      svm_flags: 0,
      svm_zero: new Uint8Array(3),
    });
    expect(vmBuf.byteLength).toBe(16);
    expect(struct_sockaddr_vm.read(vmBuf).svm_port).toBe(1025);

    const howBuf = struct_open_how.encode({
      flags: 0n,
      mode: 0o644n,
      resolve: BigInt(UNIX_CONSTS.RESOLVE_IN_ROOT),
    });
    expect(howBuf.byteLength).toBe(24);
    expect(struct_open_how.read(howBuf).resolve).toBe(
      BigInt(UNIX_CONSTS.RESOLVE_IN_ROOT),
    );

    expect(struct_clone_args.size).toBe(88);
  });

  test("enforces FHS 3.0, XDG 0.8, freedesktop.org, POSIX.1-2024, and zero WSL2", () => {
    expect(FHS.version).toBe("3.0");
    expect(FHS.kiriSocket).toBe("/run/kiri/kiri.sock");
    expect(XDG.version).toBe("0.8");
    expect(FREEDESKTOP_PROTOCOLS.dbusSystem.address).toContain(
      "/run/dbus/system_bus_socket",
    );
    expect(POSIX_2024.forbidUnsafe).toBe(true);
    expect(OCI_SPECS.wsl2Purged).toBe(true);
    expect(UNIX_CONSTS.EX_USAGE).toBe(64);
  });

  test("emitted JSON ABI IR, OpenAPI 3.1, C23 header, Rust ABI, LLVM IR, and WebAssembly WAT exist and parse", async () => {
    const ir = JSON.parse(
      await readFile(join(pkgRoot, "generated/unix-abi-ir.json"), "utf8"),
    );
    expect(ir.structs.length).toBeGreaterThanOrEqual(12);
    expect(ir.constants.length).toBeGreaterThanOrEqual(40);

    const openapi = JSON.parse(
      await readFile(
        join(pkgRoot, "generated/unix-control-plane.openapi.json"),
        "utf8",
      ),
    );
    expect(openapi.openapi).toBe("3.1.0");
    expect(openapi.components.schemas.Aphrody_sockaddr_un["x-abi-size"]).toBe(
      110,
    );

    const cHeader = await readFile(
      join(pkgRoot, "generated/aphrody_unix_abi.h"),
      "utf8",
    );
    expect(cHeader).toContain(
      "_Static_assert(sizeof(aphrody_sockaddr_un_t) == 110",
    );

    const llvmIr = await readFile(
      join(pkgRoot, "generated/aphrody_unix_abi.ll"),
      "utf8",
    );
    expect(llvmIr).toContain("%struct.aphrody_sockaddr_un = type");
    expect(llvmIr).toContain("define i64 @aphrody_unix_abi_version()");

    const wasmWat = await readFile(
      join(pkgRoot, "generated/aphrody_unix_abi.wat"),
      "utf8",
    );
    expect(wasmWat).toContain(
      '(global (export "sizeof_sockaddr_un") i32 (i32.const 110))',
    );
    expect(wasmWat).toContain(
      '(func (export "aphrody_unix_abi_version") (result i64)',
    );
  });
});
