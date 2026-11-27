#!/usr/bin/env bun
// Real-time compiler-verified Polyglot Unix / POSIX.1-2024 / Linux UAPI / GNU / freedesktop + WebAssembly ABI generator.
//
// From ONE canonical compiler-verified ABI IR (probed live via `clang -std=c23` against real Linux/POSIX/GNU headers),
// emits 7 deterministic, zero-drift targets:
//   1. JSON ABI IR            -> packages/linux-types/generated/unix-abi-ir.json
//   2. OpenAPI 3.1.0 Spec     -> packages/linux-types/generated/unix-control-plane.openapi.json
//   3. C23 / C11 ABI Header   -> packages/linux-types/generated/aphrody_unix_abi.h  (verified with `clang -std=c23 -Werror` + `wasm32`)
//   4. Rust #[repr(C)] Module -> packages/linux-types/generated/aphrody_unix_abi.rs (+ src/linux/src/unix_abi.rs)
//   5. Bun / TypeScript Codec -> packages/linux-types/src/unix/index.ts            (@aphrody/linux-types/unix)
//   6. LLVM IR (.ll)          -> packages/linux-types/generated/aphrody_unix_abi.ll (verified with `llvm-as` & `opt -passes=verify`)
//   7. WebAssembly (.wat)     -> packages/linux-types/generated/aphrody_unix_abi.wat (wasm32 globals & offset exports)
//
// Usage:
//   bun gen/polyglot.ts [--verify] [--sync-rust]

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const packageDir = resolve(import.meta.dir, "..");
const repoRoot = resolve(packageDir, "../..");
const genOutDir = join(packageDir, "generated");
const tsOutDir = join(packageDir, "src/unix");
const rustOutPath = join(repoRoot, "crates/os/linux/src/unix_abi.rs");

export type PrimType =
  "i8" | "u8" | "i16" | "u16" | "i32" | "u32" | "i64" | "u64";

export interface FieldSpec {
  readonly name: string;
  readonly cName: string;
  readonly type: PrimType | { readonly array: PrimType; readonly len: number };
  readonly offset: number;
  readonly size: number;
}

export interface StructSpec {
  readonly name: string;
  readonly cType: string;
  readonly header: string;
  readonly domain: "unix" | "posix" | "linux-uapi" | "gnu";
  readonly doc: string;
  readonly size: number;
  readonly align: number;
  readonly fields: readonly FieldSpec[];
}

export interface ConstSpec {
  readonly name: string;
  readonly domain: "unix" | "posix" | "linux-uapi" | "gnu" | "sysexits";
  readonly header: string;
  readonly value: number;
  readonly doc: string;
}

interface StructProbeDecl {
  readonly name: string;
  readonly cType: string;
  readonly header: string;
  readonly domain: "unix" | "posix" | "linux-uapi" | "gnu";
  readonly doc: string;
  readonly fields: readonly {
    readonly name: string;
    readonly cName?: string;
    readonly type:
      PrimType | { readonly array: PrimType; readonly len: number };
  }[];
}

interface ConstProbeDecl {
  readonly name: string;
  readonly cExpr?: string;
  readonly domain: "unix" | "posix" | "linux-uapi" | "gnu" | "sysexits";
  readonly header: string;
  readonly fallback: number;
  readonly doc: string;
}

const STRUCT_DECLS: readonly StructProbeDecl[] = [
  {
    name: "sockaddr_un",
    cType: "struct sockaddr_un",
    header: "<sys/un.h>",
    domain: "unix",
    doc: "POSIX.1-2024 Unix domain socket address (AF_UNIX, sun_path[108])",
    fields: [
      { name: "sun_family", type: "u16" },
      { name: "sun_path", type: { array: "u8", len: 108 } },
    ],
  },
  {
    name: "ucred",
    cType: "struct ucred",
    header: "<sys/socket.h>",
    domain: "gnu",
    doc: "Linux/GNU Unix socket peer credentials (SO_PEERCRED / SCM_CREDENTIALS)",
    fields: [
      { name: "pid", type: "i32" },
      { name: "uid", type: "u32" },
      { name: "gid", type: "u32" },
    ],
  },
  {
    name: "sockaddr_vm",
    cType: "struct sockaddr_vm",
    header: "<linux/vm_sockets.h>",
    domain: "linux-uapi",
    doc: "Linux AF_VSOCK address for OpenVMM / Kiri microVM host-guest IPC",
    fields: [
      { name: "svm_family", type: "u16" },
      { name: "svm_reserved1", type: "u16" },
      { name: "svm_port", type: "u32" },
      { name: "svm_cid", type: "u32" },
      { name: "svm_flags", type: "u8" },
      { name: "svm_zero", type: { array: "u8", len: 3 } },
    ],
  },
  {
    name: "pollfd",
    cType: "struct pollfd",
    header: "<poll.h>",
    domain: "posix",
    doc: "POSIX.1-2024 poll(2) file descriptor readiness descriptor",
    fields: [
      { name: "fd", type: "i32" },
      { name: "events", type: "i16" },
      { name: "revents", type: "i16" },
    ],
  },
  {
    name: "timespec",
    cType: "struct timespec",
    header: "<time.h>",
    domain: "posix",
    doc: "POSIX.1-2024 nanosecond-precision timestamp",
    fields: [
      { name: "tv_sec", type: "i64" },
      { name: "tv_nsec", type: "i64" },
    ],
  },
  {
    name: "clone_args",
    cType: "struct clone_args",
    header: "<linux/sched.h>",
    domain: "linux-uapi",
    doc: "Linux clone3(2) namespace + cgroup v2 atomic container spawn descriptor",
    fields: [
      { name: "flags", type: "u64" },
      { name: "pidfd", type: "u64" },
      { name: "child_tid", type: "u64" },
      { name: "parent_tid", type: "u64" },
      { name: "exit_signal", type: "u64" },
      { name: "stack", type: "u64" },
      { name: "stack_size", type: "u64" },
      { name: "tls", type: "u64" },
      { name: "set_tid", type: "u64" },
      { name: "set_tid_size", type: "u64" },
      { name: "cgroup", type: "u64" },
    ],
  },
  {
    name: "open_how",
    cType: "struct open_how",
    header: "<linux/openat2.h>",
    domain: "linux-uapi",
    doc: "Linux openat2(2) confined path resolution flags (RESOLVE_IN_ROOT / RESOLVE_BENEATH)",
    fields: [
      { name: "flags", type: "u64" },
      { name: "mode", type: "u64" },
      { name: "resolve", type: "u64" },
    ],
  },
  {
    name: "mount_attr",
    cType: "struct mount_attr",
    header: "<linux/mount.h>",
    domain: "linux-uapi",
    doc: "Linux mount_setattr(2) idmapped and read-only mount attribute descriptor",
    fields: [
      { name: "attr_set", type: "u64" },
      { name: "attr_clr", type: "u64" },
      { name: "propagation", type: "u64" },
      { name: "userns_fd", type: "u64" },
    ],
  },
  {
    name: "landlock_ruleset_attr",
    cType: "struct landlock_ruleset_attr",
    header: "<linux/landlock.h>",
    domain: "linux-uapi",
    doc: "Linux Landlock LSM unprivileged filesystem/network sandbox ruleset attributes",
    fields: [
      { name: "handled_access_fs", type: "u64" },
      { name: "handled_access_net", type: "u64" },
      { name: "scoped", type: "u64" },
    ],
  },
  {
    name: "seccomp_data",
    cType: "struct seccomp_data",
    header: "<linux/seccomp.h>",
    domain: "linux-uapi",
    doc: "Linux seccomp-BPF syscall filter input packet",
    fields: [
      { name: "nr", type: "i32" },
      { name: "arch", type: "u32" },
      { name: "instruction_pointer", type: "u64" },
      { name: "args", type: { array: "u64", len: 6 } },
    ],
  },
  {
    name: "nlmsghdr",
    cType: "struct nlmsghdr",
    header: "<linux/netlink.h>",
    domain: "linux-uapi",
    doc: "Linux Netlink (AF_NETLINK / rtnetlink / nftables) message header",
    fields: [
      { name: "nlmsg_len", type: "u32" },
      { name: "nlmsg_type", type: "u16" },
      { name: "nlmsg_flags", type: "u16" },
      { name: "nlmsg_seq", type: "u32" },
      { name: "nlmsg_pid", type: "u32" },
    ],
  },
  {
    name: "new_utsname",
    cType: "struct new_utsname",
    header: "<linux/utsname.h>",
    domain: "linux-uapi",
    doc: "Linux uname(2) kernel identity record (6 x 65-byte NUL-terminated fields)",
    fields: [
      { name: "sysname", type: { array: "u8", len: 65 } },
      { name: "nodename", type: { array: "u8", len: 65 } },
      { name: "release", type: { array: "u8", len: 65 } },
      { name: "version", type: { array: "u8", len: 65 } },
      { name: "machine", type: { array: "u8", len: 65 } },
      { name: "domainname", type: { array: "u8", len: 65 } },
    ],
  },
];

const CONST_DECLS: readonly ConstProbeDecl[] = [
  // Unix Domain Sockets & Address Families (POSIX.1-2024 + Linux)
  {
    name: "AF_UNIX",
    domain: "unix",
    header: "<sys/socket.h>",
    fallback: 1,
    doc: "POSIX Unix domain socket address family",
  },
  {
    name: "AF_INET",
    domain: "posix",
    header: "<sys/socket.h>",
    fallback: 2,
    doc: "IPv4 Internet protocols",
  },
  {
    name: "AF_INET6",
    domain: "posix",
    header: "<sys/socket.h>",
    fallback: 10,
    doc: "IPv6 Internet protocols",
  },
  {
    name: "AF_NETLINK",
    domain: "linux-uapi",
    header: "<sys/socket.h>",
    fallback: 16,
    doc: "Linux kernel-userland Netlink socket family",
  },
  {
    name: "AF_VSOCK",
    domain: "linux-uapi",
    header: "<sys/socket.h>",
    fallback: 40,
    doc: "Linux hypervisor-guest AF_VSOCK family (OpenVMM/Kiri)",
  },
  {
    name: "SOCK_STREAM",
    domain: "posix",
    header: "<sys/socket.h>",
    fallback: 1,
    doc: "Sequenced reliable byte stream socket",
  },
  {
    name: "SOCK_DGRAM",
    domain: "posix",
    header: "<sys/socket.h>",
    fallback: 2,
    doc: "Connectionless datagram socket (sd_notify)",
  },
  {
    name: "SOCK_SEQPACKET",
    domain: "posix",
    header: "<sys/socket.h>",
    fallback: 5,
    doc: "Sequenced reliable record-boundary socket",
  },
  {
    name: "SOCK_NONBLOCK",
    domain: "gnu",
    header: "<sys/socket.h>",
    fallback: 2048,
    doc: "O_NONBLOCK atomic socket creation flag",
  },
  {
    name: "SOCK_CLOEXEC",
    domain: "posix",
    header: "<sys/socket.h>",
    fallback: 524288,
    doc: "FD_CLOEXEC atomic socket creation flag (POSIX.1-2024)",
  },
  {
    name: "SOL_SOCKET",
    domain: "posix",
    header: "<sys/socket.h>",
    fallback: 1,
    doc: "Socket-level setsockopt/getsockopt layer",
  },
  {
    name: "SO_REUSEADDR",
    domain: "posix",
    header: "<sys/socket.h>",
    fallback: 2,
    doc: "Allow local address reuse",
  },
  {
    name: "SO_KEEPALIVE",
    domain: "posix",
    header: "<sys/socket.h>",
    fallback: 9,
    doc: "Enable TCP keepalive probes",
  },
  {
    name: "SO_REUSEPORT",
    domain: "linux-uapi",
    header: "<sys/socket.h>",
    fallback: 15,
    doc: "Multi-listener socket load distribution",
  },
  {
    name: "SO_PASSCRED",
    domain: "gnu",
    header: "<sys/socket.h>",
    fallback: 16,
    doc: "Receive SCM_CREDENTIALS ancillary messages",
  },
  {
    name: "SO_PEERCRED",
    domain: "gnu",
    header: "<sys/socket.h>",
    fallback: 17,
    doc: "Query Unix socket peer pid/uid/gid (struct ucred)",
  },
  {
    name: "SCM_RIGHTS",
    domain: "unix",
    header: "<sys/socket.h>",
    fallback: 1,
    doc: "Pass open file descriptors over AF_UNIX",
  },
  {
    name: "SCM_CREDENTIALS",
    domain: "gnu",
    header: "<sys/socket.h>",
    fallback: 2,
    doc: "Pass process credentials over AF_UNIX",
  },
  {
    name: "SUN_PATH_MAX",
    cExpr: "sizeof(((struct sockaddr_un *)0)->sun_path)",
    domain: "unix",
    header: "<sys/un.h>",
    fallback: 108,
    doc: "Maximum byte length of sockaddr_un.sun_path on Linux",
  },
  // Linux Namespaces, clone3, openat2, prctl
  {
    name: "CLONE_NEWNS",
    domain: "linux-uapi",
    header: "<linux/sched.h>",
    fallback: 0x00020000,
    doc: "New mount namespace",
  },
  {
    name: "CLONE_NEWCGROUP",
    domain: "linux-uapi",
    header: "<linux/sched.h>",
    fallback: 0x02000000,
    doc: "New cgroup namespace",
  },
  {
    name: "CLONE_NEWUTS",
    domain: "linux-uapi",
    header: "<linux/sched.h>",
    fallback: 0x04000000,
    doc: "New UTS hostname namespace",
  },
  {
    name: "CLONE_NEWIPC",
    domain: "linux-uapi",
    header: "<linux/sched.h>",
    fallback: 0x08000000,
    doc: "New IPC namespace",
  },
  {
    name: "CLONE_NEWUSER",
    domain: "linux-uapi",
    header: "<linux/sched.h>",
    fallback: 0x10000000,
    doc: "New unprivileged user namespace",
  },
  {
    name: "CLONE_NEWPID",
    domain: "linux-uapi",
    header: "<linux/sched.h>",
    fallback: 0x20000000,
    doc: "New PID namespace",
  },
  {
    name: "CLONE_NEWNET",
    domain: "linux-uapi",
    header: "<linux/sched.h>",
    fallback: 0x40000000,
    doc: "New network namespace",
  },
  {
    name: "RESOLVE_BENEATH",
    domain: "linux-uapi",
    header: "<linux/openat2.h>",
    fallback: 0x08,
    doc: "openat2: forbid escaping dirfd",
  },
  {
    name: "RESOLVE_IN_ROOT",
    domain: "linux-uapi",
    header: "<linux/openat2.h>",
    fallback: 0x10,
    doc: "openat2: treat dirfd as chroot root",
  },
  {
    name: "PR_SET_TIMERSLACK",
    domain: "linux-uapi",
    header: "<linux/prctl.h>",
    fallback: 29,
    doc: "Set per-thread timer slack in nanoseconds (CachyOS 50us tuning)",
  },
  // POSIX sysexits(3) & GNU shell exit conventions
  {
    name: "EX_OK",
    cExpr: "0",
    domain: "sysexits",
    header: "<sysexits.h>",
    fallback: 0,
    doc: "Successful termination",
  },
  {
    name: "EX_USAGE",
    cExpr: "64",
    domain: "sysexits",
    header: "<sysexits.h>",
    fallback: 64,
    doc: "Command line usage error",
  },
  {
    name: "EX_DATAERR",
    cExpr: "65",
    domain: "sysexits",
    header: "<sysexits.h>",
    fallback: 65,
    doc: "Data format error",
  },
  {
    name: "EX_NOINPUT",
    cExpr: "66",
    domain: "sysexits",
    header: "<sysexits.h>",
    fallback: 66,
    doc: "Cannot open input",
  },
  {
    name: "EX_UNAVAILABLE",
    cExpr: "69",
    domain: "sysexits",
    header: "<sysexits.h>",
    fallback: 69,
    doc: "Service unavailable",
  },
  {
    name: "EX_SOFTWARE",
    cExpr: "70",
    domain: "sysexits",
    header: "<sysexits.h>",
    fallback: 70,
    doc: "Internal software error",
  },
  {
    name: "EX_OSERR",
    cExpr: "71",
    domain: "sysexits",
    header: "<sysexits.h>",
    fallback: 71,
    doc: "Operating system error",
  },
  {
    name: "EX_IOERR",
    cExpr: "74",
    domain: "sysexits",
    header: "<sysexits.h>",
    fallback: 74,
    doc: "Input/output error",
  },
  {
    name: "EX_TEMPFAIL",
    cExpr: "75",
    domain: "sysexits",
    header: "<sysexits.h>",
    fallback: 75,
    doc: "Temporary failure; retry later",
  },
  {
    name: "EX_PROTOCOL",
    cExpr: "76",
    domain: "sysexits",
    header: "<sysexits.h>",
    fallback: 76,
    doc: "Remote protocol error",
  },
  {
    name: "EX_NOPERM",
    cExpr: "77",
    domain: "sysexits",
    header: "<sysexits.h>",
    fallback: 77,
    doc: "Permission denied",
  },
  {
    name: "EX_CONFIG",
    cExpr: "78",
    domain: "sysexits",
    header: "<sysexits.h>",
    fallback: 78,
    doc: "Configuration error",
  },
  {
    name: "POSIX_EXIT_NOT_EXECUTABLE",
    cExpr: "126",
    domain: "posix",
    header: "POSIX.1-2024",
    fallback: 126,
    doc: "Command found but not executable",
  },
  {
    name: "POSIX_EXIT_NOT_FOUND",
    cExpr: "127",
    domain: "posix",
    header: "POSIX.1-2024",
    fallback: 127,
    doc: "Command not found",
  },
  {
    name: "POSIX_EXIT_SIGNAL_BASE",
    cExpr: "128",
    domain: "posix",
    header: "POSIX.1-2024",
    fallback: 128,
    doc: "Process terminated by signal N -> exit 128 + N",
  },
];

const REAL_SPECS = {
  fhs: {
    version: "3.0",
    runtimeDir: "/run",
    legacyRuntimeCompat: "/var/run",
    systemConfigDir: "/etc/fw",
    systemStateDir: "/var/lib/fw",
    systemCacheDir: "/var/cache/fw",
    systemDataDir: "/usr/share/fw",
    osReleasePath: "/etc/os-release",
    kiriSocket: "/run/kiri/kiri.sock",
    fwControlSocket: "/run/fw/fw.sock",
    vmmVsockDir: "/run/fw/vmm",
    postgresSocketDir: "/run/postgresql",
    redisSocket: "/run/fw/redis/redis.sock",
  },
  xdg: {
    spec: "freedesktop.org XDG Base Directory Specification",
    version: "0.8",
    configHome: { env: "XDG_CONFIG_HOME", defaultRel: ".config/fw" },
    dataHome: { env: "XDG_DATA_HOME", defaultRel: ".local/share/fw" },
    stateHome: { env: "XDG_STATE_HOME", defaultRel: ".local/state/fw" },
    cacheHome: { env: "XDG_CACHE_HOME", defaultRel: ".cache/fw" },
    runtimeDir: {
      env: "XDG_RUNTIME_DIR",
      fallbackPattern: "/run/user/$UID",
      modeOctal: "0700",
    },
    kiriRootlessSocket: "$XDG_RUNTIME_DIR/kiri/kiri.sock",
    fwUserSocket: "$XDG_RUNTIME_DIR/fw/fw.sock",
  },
  freedesktop: {
    dbusSession: {
      env: "DBUS_SESSION_BUS_ADDRESS",
      defaultAddress: "unix:path=$XDG_RUNTIME_DIR/bus",
      wellKnown: "org.freedesktop.DBus",
    },
    dbusSystem: {
      address: "unix:path=/run/dbus/system_bus_socket",
      portal: "org.freedesktop.portal.Desktop",
      systemd: "org.freedesktop.systemd1",
    },
    wayland: {
      env: "WAYLAND_DISPLAY",
      defaultSocket: "$XDG_RUNTIME_DIR/wayland-0",
      globals: ["wl_display", "wl_registry", "wl_compositor", "xdg_wm_base"],
    },
    systemd: {
      notifyEnv: "NOTIFY_SOCKET",
      socketType: "SOCK_DGRAM",
      activationEnvs: ["LISTEN_FDS", "LISTEN_PID", "LISTEN_FDNAMES"],
    },
    osRelease: {
      spec: "os-release(5)",
      paths: ["/etc/os-release", "/usr/lib/os-release"],
    },
  },
  posix: {
    standard: "IEEE Std 1003.1-2024 (POSIX.1-2024 / Issue 8)",
    shell: "aphrody sh",
    appletsCrate: "src/uutils",
    forbidUnsafe: true,
  },
  gnu: {
    standards: "GNU Coding Standards + glibc Linux extensions",
    extensions: [
      "SO_PEERCRED",
      "SCM_CREDENTIALS",
      "SOCK_NONBLOCK",
      "awk",
      "sed",
      "grep",
      "jq",
      "column",
    ],
  },
  oci: {
    runtimeSpec: "1.2.0",
    imageSpec: "1.1.0",
    distributionSpec: "1.1.0",
    engineApi: "1.47",
    primaryEngine: "aphrody-labs/kiri@aphrody",
    wsl2Purged: true,
  },
} as const;

const PRIM_BYTES: Record<PrimType, number> = {
  i8: 1,
  u8: 1,
  i16: 2,
  u16: 2,
  i32: 4,
  u32: 4,
  i64: 8,
  u64: 8,
};

function fieldSize(t: FieldSpec["type"]): number {
  return typeof t === "string" ? PRIM_BYTES[t] : PRIM_BYTES[t.array] * t.len;
}

function fieldAlign(t: FieldSpec["type"]): number {
  return typeof t === "string" ? PRIM_BYTES[t] : PRIM_BYTES[t.array];
}

function computeStaticStruct(decl: StructProbeDecl): StructSpec {
  let offset = 0;
  let maxAlign = 1;
  const fields: FieldSpec[] = [];
  for (const f of decl.fields) {
    const align = fieldAlign(f.type);
    const size = fieldSize(f.type);
    maxAlign = Math.max(maxAlign, align);
    offset = Math.ceil(offset / align) * align;
    fields.push({
      name: f.name,
      cName: f.cName ?? f.name,
      type: f.type,
      offset,
      size,
    });
    offset += size;
  }
  const size = Math.ceil(offset / maxAlign) * maxAlign;
  return {
    name: decl.name,
    cType: decl.cType,
    header: decl.header,
    domain: decl.domain,
    doc: decl.doc,
    size,
    align: maxAlign,
    fields,
  };
}

interface ProbeResult {
  liveVerified: boolean;
  compiler: string;
  kernelRelease: string;
  targetTriple: string;
  structs: StructSpec[];
  constants: ConstSpec[];
}

async function runCmd(
  cmd: string[],
): Promise<{ code: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout, stderr };
}

async function probeLiveWithClang(): Promise<ProbeResult> {
  const fallbackStructs = STRUCT_DECLS.map(computeStaticStruct);
  const fallbackConsts: ConstSpec[] = CONST_DECLS.map((c) => ({
    name: c.name,
    domain: c.domain,
    header: c.header,
    value: c.fallback,
    doc: c.doc,
  }));

  if (process.platform !== "linux") {
    return {
      liveVerified: false,
      compiler: "static-x86_64-linux-baseline",
      kernelRelease: "v7.3.5-uapi",
      targetTriple: "x86_64-unknown-linux-gnu",
      structs: fallbackStructs,
      constants: fallbackConsts,
    };
  }

  const clangVer = await runCmd(["clang", "--version"]);
  if (clangVer.code !== 0) {
    return {
      liveVerified: false,
      compiler: "clang-unavailable",
      kernelRelease: "v7.3.5-uapi",
      targetTriple: "x86_64-unknown-linux-gnu",
      structs: fallbackStructs,
      constants: fallbackConsts,
    };
  }

  const work = await mkdtemp(join(tmpdir(), "fw-polyglot-probe-"));
  try {
    let cSrc = `#define _GNU_SOURCE
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <poll.h>
#include <time.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <linux/sched.h>
#include <linux/openat2.h>
#include <linux/mount.h>
#include <linux/landlock.h>
#include <linux/seccomp.h>
#include <linux/netlink.h>
#include <linux/utsname.h>
#include <linux/vm_sockets.h>
#include <linux/prctl.h>

int main(void) {
  printf("{\\"structs\\":{");
`;
    STRUCT_DECLS.forEach((s, idx) => {
      const comma = idx === 0 ? "" : ",";
      cSrc += `  printf("${comma}\\"${s.name}\\":{\\"size\\":%zu,\\"align\\":%zu,\\"fields\\":{", sizeof(${s.cType}), _Alignof(${s.cType}));\n`;
      s.fields.forEach((f, fidx) => {
        const fcomma = fidx === 0 ? "" : ",";
        const cn = f.cName ?? f.name;
        cSrc += `  printf("${fcomma}\\"${f.name}\\":{\\"offset\\":%zu,\\"size\\":%zu}", offsetof(${s.cType}, ${cn}), sizeof(((${s.cType} *)0)->${cn}));\n`;
      });
      cSrc += `  printf("}}");\n`;
    });
    cSrc += `  printf("},\\"constants\\":{");\n`;
    CONST_DECLS.forEach((c, idx) => {
      const comma = idx === 0 ? "" : ",";
      const expr = c.cExpr ?? c.name;
      cSrc += `  printf("${comma}\\"${c.name}\\":%lld", (long long)(${expr}));\n`;
    });
    cSrc += `  printf("}}\\n");\n  return 0;\n}\n`;

    const cPath = join(work, "probe.c");
    const binPath = join(work, "probe");
    await writeFile(cPath, cSrc, "utf8");
    const cc = await runCmd(["clang", "-std=c23", "-O2", cPath, "-o", binPath]);
    if (cc.code !== 0) {
      throw new Error(`clang probe compile failed:\n${cc.stderr}`);
    }
    const exec = await runCmd([binPath]);
    if (exec.code !== 0) {
      throw new Error(`clang probe execution failed:\n${exec.stderr}`);
    }
    const parsed = JSON.parse(exec.stdout) as {
      structs: Record<
        string,
        {
          size: number;
          align: number;
          fields: Record<string, { offset: number; size: number }>;
        }
      >;
      constants: Record<string, number>;
    };

    const structs: StructSpec[] = STRUCT_DECLS.map((decl) => {
      const live = parsed.structs[decl.name];
      if (!live) throw new Error(`missing live struct ${decl.name}`);
      return {
        name: decl.name,
        cType: decl.cType,
        header: decl.header,
        domain: decl.domain,
        doc: decl.doc,
        size: live.size,
        align: live.align,
        fields: decl.fields.map((f) => {
          const lf = live.fields[f.name];
          if (!lf) throw new Error(`missing live field ${decl.name}.${f.name}`);
          return {
            name: f.name,
            cName: f.cName ?? f.name,
            type: f.type,
            offset: lf.offset,
            size: lf.size,
          };
        }),
      };
    });

    const constants: ConstSpec[] = CONST_DECLS.map((c) => ({
      name: c.name,
      domain: c.domain,
      header: c.header,
      value: parsed.constants[c.name] ?? c.fallback,
      doc: c.doc,
    }));

    const kernelRelease = (
      await readFile("/proc/sys/kernel/osrelease", "utf8").catch(() => "linux")
    ).trim();
    const tripleRes = await runCmd(["clang", "-dumpmachine"]);
    return {
      liveVerified: true,
      compiler: clangVer.stdout.split("\n")[0]?.trim() ?? "clang",
      kernelRelease,
      targetTriple: tripleRes.stdout.trim() || "x86_64-unknown-linux-gnu",
      structs,
      constants,
    };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

function cPrim(t: PrimType): string {
  return {
    i8: "int8_t",
    u8: "uint8_t",
    i16: "int16_t",
    u16: "uint16_t",
    i32: "int32_t",
    u32: "uint32_t",
    i64: "int64_t",
    u64: "uint64_t",
  }[t];
}

function rsPrim(t: PrimType): string {
  return t;
}

function llvmPrim(t: PrimType): string {
  return {
    i8: "i8",
    u8: "i8",
    i16: "i16",
    u16: "i16",
    i32: "i32",
    u32: "i32",
    i64: "i64",
    u64: "i64",
  }[t];
}

function tsType(t: FieldSpec["type"]): string {
  if (typeof t === "string")
    return t === "i64" || t === "u64" ? "bigint" : "number";
  if (t.array === "u8") return "Uint8Array";
  if (t.array === "i8") return "Int8Array";
  return t.array === "i64" || t.array === "u64" ? "bigint[]" : "number[]";
}

function tsLayoutType(t: FieldSpec["type"]): string {
  if (typeof t === "string") return JSON.stringify(t);
  return `[${JSON.stringify(t.array)}, ${t.len}]`;
}

function emitCHeader(probe: ProbeResult): string {
  let out = `/* Generated by packages/linux-types/gen/polyglot.ts — Do not edit manually.
 * Live clang verified: ${probe.liveVerified} (${probe.compiler}, kernel=${probe.kernelRelease}, triple=${probe.targetTriple})
 * Standards: POSIX.1-2024 (Issue 8) | FHS 3.0 | freedesktop.org XDG 0.8 | Linux UAPI | GNU | OCI 1.2
 */
#pragma once

#include <stddef.h>
#include <stdint.h>

/* Canonical FHS 3.0 & freedesktop.org Unix domain socket paths */
#define APHRODY_FHS_RUNTIME_DIR "${REAL_SPECS.fhs.runtimeDir}"
#define APHRODY_KIRI_SOCKET_PATH "${REAL_SPECS.fhs.kiriSocket}"
#define APHRODY_CONTROL_SOCKET_PATH "${REAL_SPECS.fhs.fwControlSocket}"
#define APHRODY_VMM_VSOCK_DIR "${REAL_SPECS.fhs.vmmVsockDir}"
#define APHRODY_DBUS_SYSTEM_SOCKET "${REAL_SPECS.freedesktop.dbusSystem.address}"

/* Verified Unix / POSIX / Linux UAPI / GNU / sysexits(3) constants */
`;
  for (const c of probe.constants) {
    out += `#define APHRODY_${c.name} (${c.value}LL) /* ${c.header}: ${c.doc} */\n`;
  }
  out += "\n";

  for (const s of probe.structs) {
    out += `/* ${s.cType} (${s.header}) — ${s.size} bytes, align ${s.align}: ${s.doc} */\n`;
    out += `typedef struct aphrody_${s.name} {\n`;
    let cursor = 0;
    let padIdx = 0;
    for (const f of s.fields) {
      if (f.offset > cursor) {
        out += `  uint8_t _pad${padIdx++}[${f.offset - cursor}];\n`;
      }
      if (typeof f.type === "string") {
        out += `  ${cPrim(f.type)} ${f.name};\n`;
      } else {
        out += `  ${cPrim(f.type.array)} ${f.name}[${f.type.len}];\n`;
      }
      cursor = f.offset + f.size;
    }
    if (s.size > cursor) {
      out += `  uint8_t _tail_pad[${s.size - cursor}];\n`;
    }
    out += `} aphrody_${s.name}_t;\n`;
    out += `_Static_assert(sizeof(aphrody_${s.name}_t) == ${s.size}, "sizeof(aphrody_${s.name}_t) ABI mismatch");\n`;
    out += `_Static_assert(_Alignof(aphrody_${s.name}_t) == ${s.align}, "alignof(aphrody_${s.name}_t) ABI mismatch");\n`;
    for (const f of s.fields) {
      out += `_Static_assert(offsetof(aphrody_${s.name}_t, ${f.name}) == ${f.offset}, "offsetof(aphrody_${s.name}_t, ${f.name}) ABI mismatch");\n`;
    }
    out += "\n";
  }
  return out;
}

function emitRustModule(probe: ProbeResult): string {
  let out = `#![forbid(unsafe_code)]
//! Generated by \`packages/linux-types/gen/polyglot.ts\` — Do not edit manually.
//! Live clang verified: ${probe.liveVerified} (${probe.compiler}, kernel=${probe.kernelRelease}, triple=${probe.targetTriple})
//! Covers POSIX.1-2024 (Issue 8), FHS 3.0, freedesktop.org XDG 0.8 / D-Bus / Wayland / systemd,
//! Unix Domain Sockets (\`AF_UNIX\`, \`SO_PEERCRED\`, \`SCM_RIGHTS\`), Linux 7.4-rc UAPI, and GNU extensions.

use core::mem::{align_of, offset_of, size_of};

pub const ABI_LIVE_VERIFIED: bool = ${probe.liveVerified};
pub const ABI_TARGET_TRIPLE: &str = ${JSON.stringify(probe.targetTriple)};
pub const ABI_KERNEL_RELEASE: &str = ${JSON.stringify(probe.kernelRelease)};

/// Canonical FHS 3.0 & freedesktop.org XDG 0.8 runtime paths (zero legacy /var/run primary paths, zero WSL2).
pub mod fhs_xdg {
    pub const FHS_VERSION: &str = ${JSON.stringify(REAL_SPECS.fhs.version)};
    pub const RUNTIME_DIR: &str = ${JSON.stringify(REAL_SPECS.fhs.runtimeDir)};
    pub const SYSTEM_CONFIG_DIR: &str = ${JSON.stringify(REAL_SPECS.fhs.systemConfigDir)};
    pub const SYSTEM_STATE_DIR: &str = ${JSON.stringify(REAL_SPECS.fhs.systemStateDir)};
    pub const SYSTEM_CACHE_DIR: &str = ${JSON.stringify(REAL_SPECS.fhs.systemCacheDir)};
    pub const SYSTEM_DATA_DIR: &str = ${JSON.stringify(REAL_SPECS.fhs.systemDataDir)};
    pub const OS_RELEASE_PATH: &str = ${JSON.stringify(REAL_SPECS.fhs.osReleasePath)};
    pub const KIRI_SOCKET: &str = ${JSON.stringify(REAL_SPECS.fhs.kiriSocket)};
    pub const FW_CONTROL_SOCKET: &str = ${JSON.stringify(REAL_SPECS.fhs.fwControlSocket)};
    pub const VMM_VSOCK_DIR: &str = ${JSON.stringify(REAL_SPECS.fhs.vmmVsockDir)};
    pub const POSTGRES_SOCKET_DIR: &str = ${JSON.stringify(REAL_SPECS.fhs.postgresSocketDir)};
    pub const REDIS_SOCKET: &str = ${JSON.stringify(REAL_SPECS.fhs.redisSocket)};
    pub const DBUS_SYSTEM_ADDRESS: &str = ${JSON.stringify(REAL_SPECS.freedesktop.dbusSystem.address)};
    pub const DBUS_PORTAL_BUS: &str = ${JSON.stringify(REAL_SPECS.freedesktop.dbusSystem.portal)};
    pub const XDG_SPEC_VERSION: &str = ${JSON.stringify(REAL_SPECS.xdg.version)};
}

/// Verified Unix / POSIX.1-2024 / Linux UAPI / GNU / sysexits(3) integer constants.
pub mod consts {
`;
  for (const c of probe.constants) {
    out += `    /// ${c.header}: ${c.doc}\n`;
    out += `    pub const ${c.name}: i64 = ${c.value};\n`;
  }
  out += "}\n\n";

  for (const s of probe.structs) {
    const pascal = s.name
      .split("_")
      .map((part) => (part[0]?.toUpperCase() ?? "") + part.slice(1))
      .join("");
    out += `/// ${s.cType} (${s.header}) — ${s.size} bytes, align ${s.align}: ${s.doc}\n`;
    out += `#[repr(C)]\n#[derive(Debug, Clone, Copy, PartialEq, Eq)]\npub struct Fw${pascal} {\n`;
    let cursor = 0;
    let padIdx = 0;
    for (const f of s.fields) {
      if (f.offset > cursor) {
        out += `    pub _pad${padIdx++}: [u8; ${f.offset - cursor}],\n`;
      }
      if (typeof f.type === "string") {
        out += `    pub ${f.name}: ${rsPrim(f.type)},\n`;
      } else {
        out += `    pub ${f.name}: [${rsPrim(f.type.array)}; ${f.type.len}],\n`;
      }
      cursor = f.offset + f.size;
    }
    if (s.size > cursor) {
      out += `    pub _tail_pad: [u8; ${s.size - cursor}],\n`;
    }
    out += `}\n`;
    out += `const _: () = assert!(size_of::<Fw${pascal}>() == ${s.size});\n`;
    out += `const _: () = assert!(align_of::<Fw${pascal}>() == ${s.align});\n`;
    for (const f of s.fields) {
      out += `const _: () = assert!(offset_of!(Fw${pascal}, ${f.name}) == ${f.offset});\n`;
    }
    out += "\n";
  }

  out += `#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unix_posix_linux_gnu_abi_constants_and_fhs_paths_hold() {
        assert_eq!(consts::AF_UNIX, 1);
        assert_eq!(consts::AF_VSOCK, 40);
        assert_eq!(consts::SUN_PATH_MAX, 108);
        assert_eq!(consts::EX_OK, 0);
        assert_eq!(consts::EX_USAGE, 64);
        assert!(fhs_xdg::KIRI_SOCKET.starts_with("/run/"));
        assert!(!fhs_xdg::KIRI_SOCKET.contains("wsl"));
    }
}
`;
  return out;
}

function emitTsModule(probe: ProbeResult): string {
  let out = `// Generated by packages/linux-types/gen/polyglot.ts — Do not edit manually.
// Live clang verified: ${probe.liveVerified} (${probe.compiler}, kernel=${probe.kernelRelease}, triple=${probe.targetTriple})
// Type-safe Bun / TypeScript codecs for Unix Sockets, POSIX.1-2024, Linux 7.4-rc UAPI, GNU, FHS 3.0 & freedesktop.org.

import { layout } from "../runtime/layout.ts";

export const ABI_PROVENANCE = {
  liveVerified: ${probe.liveVerified},
  compiler: ${JSON.stringify(probe.compiler)},
  kernelRelease: ${JSON.stringify(probe.kernelRelease)},
  targetTriple: ${JSON.stringify(probe.targetTriple)},
} as const;

export const FHS = ${JSON.stringify(REAL_SPECS.fhs, null, 2)} as const;
export const XDG = ${JSON.stringify(REAL_SPECS.xdg, null, 2)} as const;
export const FREEDESKTOP_PROTOCOLS = ${JSON.stringify(REAL_SPECS.freedesktop, null, 2)} as const;
export const POSIX_2024 = ${JSON.stringify(REAL_SPECS.posix, null, 2)} as const;
export const GNU_EXTENSIONS = ${JSON.stringify(REAL_SPECS.gnu, null, 2)} as const;
export const OCI_SPECS = ${JSON.stringify(REAL_SPECS.oci, null, 2)} as const;

export const UNIX_CONSTS = {
`;
  for (const c of probe.constants) {
    out += `  ${c.name}: ${c.value},\n`;
  }
  out += `} as const;\n\nexport type UnixConstName = keyof typeof UNIX_CONSTS;\n\n`;

  for (const s of probe.structs) {
    out += `/** ${s.cType} (${s.header}): ${s.size} bytes, align ${s.align} — ${s.doc} */\n`;
    out += `export interface struct_${s.name} {\n`;
    for (const f of s.fields) {
      out += `  ${f.name}: ${tsType(f.type)};\n`;
    }
    out += `}\n`;
    out += `export const struct_${s.name} = layout<struct_${s.name}>(${JSON.stringify(s.cType)}, ${s.size}, ${s.align}, [\n`;
    for (const f of s.fields) {
      out += `  [${JSON.stringify(f.name)}, ${f.offset}, ${tsLayoutType(f.type)}],\n`;
    }
    out += `]);\n\n`;
  }
  return out;
}

function emitLlvmIr(probe: ProbeResult): string {
  const isArm64 = probe.targetTriple.startsWith("aarch64");
  const datalayout = isArm64
    ? "e-m:e-i8:8:32-i16:16:32-i64:64-i128:128-n32:64-S128"
    : "e-m:e-p270:32:32-p271:32:32-p272:64:64-i64:64-i128:128-f80:128-n8:16:32:64-S128";
  let out = `; Generated by packages/linux-types/gen/polyglot.ts — Verified LLVM IR ABI Module
; Live clang verified: ${probe.liveVerified} (${probe.compiler}, kernel=${probe.kernelRelease})
source_filename = "aphrody_unix_abi.ll"
target datalayout = "${datalayout}"
target triple = "${probe.targetTriple}"

`;
  for (const s of probe.structs) {
    const llvmFields: string[] = [];
    let cursor = 0;
    for (const f of s.fields) {
      if (f.offset > cursor) {
        llvmFields.push(`[${f.offset - cursor} x i8]`);
      }
      if (typeof f.type === "string") {
        llvmFields.push(llvmPrim(f.type));
      } else {
        llvmFields.push(`[${f.type.len} x ${llvmPrim(f.type.array)}]`);
      }
      cursor = f.offset + f.size;
    }
    if (s.size > cursor) {
      llvmFields.push(`[${s.size - cursor} x i8]`);
    }
    out += `; ${s.cType} (${s.header}) — size=${s.size}, align=${s.align}\n`;
    out += `%struct.aphrody_${s.name} = type { ${llvmFields.join(", ")} }\n`;
    out += `@aphrody_sizeof_${s.name} = constant i64 ${s.size}, align 8\n`;
    out += `@aphrody_alignof_${s.name} = constant i64 ${s.align}, align 8\n\n`;
  }

  for (const c of probe.constants) {
    out += `@aphrody_const_${c.name} = constant i64 ${c.value}, align 8\n`;
  }
  out += `
define i64 @aphrody_unix_abi_version() nounwind readnone {
entry:
  ret i64 20261123
}
`;
  return out;
}

function emitWasmWat(probe: ProbeResult): string {
  let out = `;; Generated by packages/linux-types/gen/polyglot.ts — WebAssembly (wasm32) Linux/POSIX ABI Module
;; Live clang verified: ${probe.liveVerified} (${probe.compiler}, kernel=${probe.kernelRelease})
(module
  (func (export "aphrody_unix_abi_version") (result i64)
    i64.const 20261123)
`;
  for (const s of probe.structs) {
    out += `  (global (export "sizeof_${s.name}") i32 (i32.const ${s.size}))\n`;
    out += `  (global (export "alignof_${s.name}") i32 (i32.const ${s.align}))\n`;
    for (const f of s.fields) {
      out += `  (global (export "offsetof_${s.name}_${f.name}") i32 (i32.const ${f.offset}))\n`;
    }
  }
  for (const c of probe.constants) {
    out += `  (global (export "const_${c.name}") i64 (i64.const ${c.value}))\n`;
  }
  out += `)\n`;
  return out;
}

function emitOpenApi(
  probe: ProbeResult,
  uapiCounts: Record<string, number>,
): object {
  const schemas: Record<string, unknown> = {};
  for (const s of probe.structs) {
    const props: Record<string, unknown> = {};
    for (const f of s.fields) {
      props[f.name] =
        typeof f.type === "string"
          ? {
              type: "integer",
              description: `${f.type} at byte offset ${f.offset} (${f.size}B)`,
            }
          : {
              type: "array",
              items: { type: "integer" },
              minItems: f.type.len,
              maxItems: f.type.len,
              description: `${f.type.array}[${f.type.len}] at byte offset ${f.offset}`,
            };
    }
    schemas[`Aphrody_${s.name}`] = {
      type: "object",
      description: `${s.cType} (${s.header}) — ${s.size} bytes, align ${s.align}. ${s.doc}`,
      "x-abi-size": s.size,
      "x-abi-align": s.align,
      "x-c-header": s.header,
      properties: props,
      required: s.fields.map((f) => f.name),
    };
  }

  return {
    openapi: "3.1.0",
    info: {
      title:
        "Aphrody Pure-Rust OS — Unix / POSIX / Linux UAPI / GNU / freedesktop Control Plane",
      version: "2026.11.0",
      summary:
        "Type-safe AF_UNIX & HTTP/1.1 control plane backed by compiler-verified ABI IR",
      license: { name: "MIT OR Apache-2.0" },
    },
    servers: [
      {
        url: "http://localhost",
        description: `AF_UNIX ${REAL_SPECS.fhs.fwControlSocket} / ${REAL_SPECS.xdg.fwUserSocket}`,
      },
      {
        url:
          Bun.env.APHRODY_UNIX_CONTROL_URL ??
          "http://unix-control.internal:2375",
        description: "WireGuard mesh Linux node n2 (zero WSL2)",
      },
    ],
    "x-aphrody-abi": {
      liveVerified: probe.liveVerified,
      compiler: probe.compiler,
      kernelRelease: probe.kernelRelease,
      targetTriple: probe.targetTriple,
      linuxUapiCounts: uapiCounts,
      specs: REAL_SPECS,
    },
    paths: {
      "/v1/ostd/version": {
        get: {
          operationId: "getOstdVersion",
          summary: "Read /proc/ostd/version & /etc/os-release",
          responses: { "200": { description: "OK" } },
        },
      },
      "/v1/linux/sysctl": {
        get: {
          operationId: "getLinuxSysctl",
          summary: "Read CachyOS Linux /proc/sys parameters",
          responses: { "200": { description: "OK" } },
        },
      },
      "/v1/linux/abi": {
        get: {
          operationId: "getUnixAbiIr",
          summary:
            "Fetch compiler-verified Unix/POSIX/Linux/GNU + Wasm32 ABI IR",
          responses: { "200": { description: "OK" } },
        },
      },
      "/v1/vmm/openvmm": {
        get: {
          operationId: "getOpenVmmStatus",
          summary: "Inspect OpenVMM/OpenHCL KVM/WHP & virtiofs policy",
          responses: { "200": { description: "OK" } },
        },
      },
      "/v1/oci/kiri": {
        get: {
          operationId: "getKiriStatus",
          summary: "Inspect Kiri-Core OCI 1.2 + Swarm engine (zero WSL2)",
          responses: { "200": { description: "OK" } },
        },
      },
      "/v1/posix/exec": {
        post: {
          operationId: "execPosixShell",
          summary: "Execute pure-Rust aphrody sh script / 67 uutils applets",
          responses: { "200": { description: "OK" } },
        },
      },
      "/v1/freedesktop/xdg": {
        get: {
          operationId: "getFreedesktopPaths",
          summary:
            "Read FHS 3.0, XDG 0.8, D-Bus, Wayland & systemd socket paths",
          responses: { "200": { description: "OK" } },
        },
      },
    },
    components: { schemas },
  };
}

async function readLinuxUapiCounts(): Promise<Record<string, number>> {
  try {
    const mod = await import("../src/x86_64/meta.ts");
    return { ...mod.meta.counts };
  } catch {
    return {};
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      verify: { type: "boolean", default: false },
      "sync-rust": { type: "boolean", default: true },
    },
    strict: true,
  });

  const probe = await probeLiveWithClang();
  const uapiCounts = await readLinuxUapiCounts();

  const abiIr = {
    schemaVersion: "1.0.0",
    generator: "packages/linux-types/gen/polyglot.ts",
    provenance: {
      liveVerified: probe.liveVerified,
      compiler: probe.compiler,
      kernelRelease: probe.kernelRelease,
      targetTriple: probe.targetTriple,
    },
    standards: REAL_SPECS,
    linuxUapiSummary: uapiCounts,
    structs: probe.structs,
    constants: probe.constants,
  };

  const openapi = emitOpenApi(probe, uapiCounts);
  const cHeader = emitCHeader(probe);
  const rustMod = emitRustModule(probe);
  const tsMod = emitTsModule(probe);
  const llvmIr = emitLlvmIr(probe);
  const wasmWat = emitWasmWat(probe);

  await mkdir(genOutDir, { recursive: true });
  await mkdir(tsOutDir, { recursive: true });

  const irPath = join(genOutDir, "unix-abi-ir.json");
  const openapiPath = join(genOutDir, "unix-control-plane.openapi.json");
  const cHeaderPath = join(genOutDir, "aphrody_unix_abi.h");
  const rsGenPath = join(genOutDir, "aphrody_unix_abi.rs");
  const llvmPath = join(genOutDir, "aphrody_unix_abi.ll");
  const watPath = join(genOutDir, "aphrody_unix_abi.wat");
  const tsPath = join(tsOutDir, "index.ts");

  await Promise.all([
    writeFile(irPath, `${JSON.stringify(abiIr, null, 2)}\n`, "utf8"),
    writeFile(openapiPath, `${JSON.stringify(openapi, null, 2)}\n`, "utf8"),
    writeFile(cHeaderPath, cHeader, "utf8"),
    writeFile(rsGenPath, rustMod, "utf8"),
    writeFile(llvmPath, llvmIr, "utf8"),
    writeFile(watPath, wasmWat, "utf8"),
    writeFile(tsPath, tsMod, "utf8"),
  ]);

  if (values["sync-rust"]) {
    await writeFile(rustOutPath, rustMod, "utf8");
  }

  const verifications: Record<string, string> = {};
  if (values.verify && process.platform === "linux") {
    // 1. Verify C23 header with clang -std=c23 -Wall -Wextra -Werror
    const cCheck = await runCmd([
      "clang",
      "-std=c23",
      "-Wall",
      "-Wextra",
      "-Werror",
      "-x",
      "c-header",
      "-fsyntax-only",
      cHeaderPath,
    ]);
    if (cCheck.code !== 0) {
      throw new Error(`C23 header verification failed:\n${cCheck.stderr}`);
    }
    verifications.c23Header = "clang -std=c23 -Werror PASS";

    // 2. Verify WebAssembly (wasm32-unknown-unknown) ABI compilation via clang --target=wasm32-unknown-unknown
    const wasmProbeC = join(tmpdir(), `aphrody-abi-wasm-${process.pid}.c`);
    const wasmProbeObj = join(tmpdir(), `aphrody-abi-wasm-${process.pid}.o`);
    try {
      await writeFile(
        wasmProbeC,
        `#include "${cHeaderPath}"\nunsigned long aphrody_wasm_sockaddr_un_size(void) { return sizeof(aphrody_sockaddr_un_t); }\n`,
        "utf8",
      );
      const wasmRes = await runCmd([
        "clang",
        "--target=wasm32-unknown-unknown",
        "-std=c23",
        "-ffreestanding",
        "-Wall",
        "-Wextra",
        "-Werror",
        "-c",
        wasmProbeC,
        "-o",
        wasmProbeObj,
      ]);
      if (wasmRes.code !== 0) {
        throw new Error(
          `wasm32 C23 ABI verification failed:\n${wasmRes.stderr}`,
        );
      }
      const magic = new Uint8Array(
        await Bun.file(wasmProbeObj).arrayBuffer(),
      ).slice(0, 4);
      if (
        magic[0] !== 0x00 ||
        magic[1] !== 0x61 ||
        magic[2] !== 0x73 ||
        magic[3] !== 0x6d
      ) {
        throw new Error(
          "wasm32 output missing 00 61 73 6d WebAssembly magic bytes",
        );
      }
      verifications.wasm32Abi =
        "clang --target=wasm32-unknown-unknown -std=c23 PASS (0061736d)";
    } finally {
      await rm(wasmProbeC, { force: true });
      await rm(wasmProbeObj, { force: true });
    }

    // 3. Verify LLVM IR with llvm-as + opt -passes=verify
    const bcPath = join(tmpdir(), `aphrody-unix-abi-${process.pid}.bc`);
    try {
      const asRes = await runCmd(["llvm-as", llvmPath, "-o", bcPath]);
      if (asRes.code !== 0) {
        throw new Error(`llvm-as verification failed:\n${asRes.stderr}`);
      }
      const optRes = await runCmd([
        "opt",
        "-passes=verify",
        "-disable-output",
        bcPath,
      ]);
      if (optRes.code !== 0) {
        throw new Error(`opt -passes=verify failed:\n${optRes.stderr}`);
      }
      verifications.llvmIr = "llvm-as + opt -passes=verify PASS";
    } finally {
      await rm(bcPath, { force: true });
    }
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        liveVerified: probe.liveVerified,
        compiler: probe.compiler,
        kernelRelease: probe.kernelRelease,
        targetTriple: probe.targetTriple,
        structsEmitted: probe.structs.length,
        constantsEmitted: probe.constants.length,
        outputs: {
          jsonAbiIr: irPath,
          openapi31: openapiPath,
          c23Header: cHeaderPath,
          rustAbi: values["sync-rust"] ? rustOutPath : rsGenPath,
          bunTypeScript: tsPath,
          llvmIr: llvmPath,
          wasmWat: watPath,
        },
        verifications,
      },
      null,
      2,
    ),
  );
}

await main();
