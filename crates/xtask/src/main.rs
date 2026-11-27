//! Cargo `xtask` build, verification, and release orchestrator for `aphrody-kit`.

#![forbid(unsafe_code)]

use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::{Command, ExitCode};

const BUN_PACKAGES: &[&str] = &[
    "packages/abi",
    "packages/apm",
    "packages/bun-types",
    "packages/core",
    "packages/craft-web",
    "packages/ffi",
    "packages/ghidra",
    "packages/gnu",
    "packages/ingest",
    "packages/linux-types",
    "packages/plugin",
];

fn workspace_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(|p| p.parent())
        .expect("xtask sits under crates/xtask")
        .to_path_buf()
}

fn run(
    cmd: &str,
    args: &[&str],
    extra_env: &[(&str, &str)],
    cwd: Option<&PathBuf>,
) -> Result<(), String> {
    let root = workspace_root();
    let dir = cwd.unwrap_or(&root);
    eprintln!("[xtask] $ {cmd} {}", args.join(" "));
    let mut c = Command::new(cmd);
    c.args(args).current_dir(dir);
    for (k, v) in extra_env {
        c.env(k, v);
    }
    let status = c
        .status()
        .map_err(|e| format!("failed to spawn {cmd}: {e}"))?;
    if !status.success() {
        return Err(format!("{cmd} {} exited with {status}", args.join(" ")));
    }
    Ok(())
}

fn cmd_ci() -> Result<(), String> {
    run("cargo", &["fmt", "--all", "--check"], &[], None)?;
    run(
        "cargo",
        &[
            "clippy",
            "--workspace",
            "--all-targets",
            "--",
            "-D",
            "warnings",
        ],
        &[],
        None,
    )?;
    run("cargo", &["test", "--workspace"], &[], None)?;
    run("cargo", &["build", "-p", "aphrody-abi"], &[], None)?;
    run("bun", &["run", "check:ts"], &[], None)?;
    run("bun", &["run", "lint:ts"], &[], None)?;
    run("bun", &["run", "test:ts"], &[], None)?;
    run("ruff", &["check", "packages/py-kit"], &[], None)?;
    run("ruff", &["format", "--check", "packages/py-kit"], &[], None)?;
    run(
        "uv",
        &[
            "run",
            "--no-project",
            "python3",
            "-m",
            "unittest",
            "discover",
            "-s",
            "packages/py-kit/tests",
            "-v",
        ],
        &[],
        None,
    )?;
    let go_dir = workspace_root().join("packages").join("go-kit");
    run("go", &["vet", "./..."], &[], Some(&go_dir))?;
    run("go", &["test", "-v", "./..."], &[], Some(&go_dir))?;
    Ok(())
}

fn cmd_build_release() -> Result<(), String> {
    // Memory-safe LLVM Thin LTO + ld.lld + CachyOS x86-64-v3 flags.
    let lld_flags = "-C link-arg=-fuse-ld=lld -C target-cpu=x86-64-v3 -C link-arg=-Wl,--gc-sections -C link-arg=-Wl,--icf=safe -C link-arg=-Wl,-z,pack-relative-relocs -C link-arg=-Wl,-z,relro,-z,now";
    run(
        "cargo",
        &["build", "--workspace", "--profile", "release-thin"],
        &[("RUSTFLAGS", lld_flags)],
        None,
    )?;

    let root = workspace_root();
    let target_dir = root.join("target").join("release-thin");
    let dist_dir = root.join("dist").join("prebuilt");
    fs::create_dir_all(&dist_dir).map_err(|e| format!("mkdir {}: {e}", dist_dir.display()))?;

    for name in [
        "libaphrody_abi.so",
        "libaphrody_abi.a",
        "libaphrody_abi.dylib",
        "aphrody_abi.dll",
    ] {
        let src = target_dir.join(name);
        if src.is_file() {
            let dst = dist_dir.join(name);
            fs::copy(&src, &dst)
                .map_err(|e| format!("copy {} -> {}: {e}", src.display(), dst.display()))?;
        }
    }
    let header_src = root
        .join("crates")
        .join("abi")
        .join("include")
        .join("aphrody_abi.h");
    if header_src.is_file() {
        let header_dst = dist_dir.join("aphrody_abi.h");
        fs::copy(&header_src, &header_dst).map_err(|e| format!("copy header: {e}"))?;
    }
    Ok(())
}

fn cmd_publish_dry_run() -> Result<(), String> {
    run(
        "cargo",
        &[
            "package",
            "--workspace",
            "--exclude",
            "xtask",
            "--allow-dirty",
            "--no-verify",
        ],
        &[],
        None,
    )?;
    for pkg in BUN_PACKAGES {
        run("bun", &["pm", "pack", "--cwd", pkg, "--dry-run"], &[], None)?;
    }
    Ok(())
}

fn main() -> ExitCode {
    let sub = env::args().nth(1).unwrap_or_else(|| "help".to_owned());
    let res = match sub.as_str() {
        "ci" => cmd_ci(),
        "build-release" => cmd_build_release(),
        "publish-dry-run" => cmd_publish_dry_run(),
        _ => {
            eprintln!("Usage: cargo xtask <ci|build-release|publish-dry-run>");
            Ok(())
        }
    };
    match res {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("[xtask] error: {err}");
            ExitCode::FAILURE
        }
    }
}
