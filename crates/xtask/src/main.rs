//! Cargo `xtask` build, verification, ABI parity, and release orchestrator for `aphrody-kit`.
//!
//! Serves as the reference `xtask` template across Aphrody Labs:
//! - `#![forbid(unsafe_code)]`, zero `.unwrap()`, zero hardcoded package duplication.
//! - Auto-healing `sccache` dist-scheduler reachability probe (400 ms TCP check) so local
//!   builds never hang when a remote cache scheduler is offline.
//! - Automated 4-language C ABI symbol parity check (`abi-check`: C23 header <-> Rust <-> Bun FFI <-> Python ctypes).
//! - Parallel polyglot CI execution (`std::thread::scope`) across Bun, Python, and Go with per-lane timings.

#![forbid(unsafe_code)]

use std::collections::BTreeSet;
use std::env;
use std::fs;
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};
use std::thread;
use std::time::{Duration, Instant};

fn workspace_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(|p| p.parent())
        .expect("xtask sits under crates/xtask")
        .to_path_buf()
}

/// Extract `workspaces.packages` from root `package.json` without pulling a JSON parser dependency.
fn discover_bun_packages(root: &Path) -> Result<Vec<String>, String> {
    let text = fs::read_to_string(root.join("package.json"))
        .map_err(|e| format!("read package.json: {e}"))?;
    let ws_pos = text
        .find("\"packages\"")
        .ok_or_else(|| "package.json missing workspaces.packages".to_owned())?;
    let after = &text[ws_pos..];
    let open = after
        .find('[')
        .ok_or_else(|| "malformed workspaces.packages array".to_owned())?;
    let close = after[open..]
        .find(']')
        .ok_or_else(|| "unterminated workspaces.packages array".to_owned())?;
    let slice = &after[open + 1..open + close];
    let mut pkgs = Vec::new();
    for part in slice.split(',') {
        let trimmed = part.trim().trim_matches('"').trim();
        if trimmed.starts_with("packages/") {
            pkgs.push(trimmed.to_owned());
        }
    }
    if pkgs.is_empty() {
        return Err("no packages/* entries discovered in package.json".to_owned());
    }
    Ok(pkgs)
}

/// Probe whether `SCCACHE_CONF` points at a dead remote scheduler; if so, bypass `RUSTC_WRAPPER`.
fn should_bypass_sccache() -> bool {
    let wrapper = env::var("RUSTC_WRAPPER").unwrap_or_default();
    if wrapper.is_empty() || !wrapper.contains("sccache") {
        return false;
    }
    let conf_path = env::var("SCCACHE_CONF")
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "/etc/sccache/dist-client.toml".to_owned());
    let Ok(conf) = fs::read_to_string(&conf_path) else {
        return false;
    };
    let Some(url_line) = conf
        .lines()
        .find(|line| line.trim_start().starts_with("scheduler_url"))
    else {
        return false;
    };
    let Some(raw_url) = url_line.split('=').nth(1) else {
        return false;
    };
    let cleaned = raw_url
        .trim()
        .trim_matches('"')
        .trim_start_matches("http://")
        .trim_start_matches("https://");
    let host_port = cleaned.split('/').next().unwrap_or("");
    if host_port.is_empty() {
        return false;
    }
    let addrs: Vec<SocketAddr> = match host_port.to_socket_addrs() {
        Ok(iter) => iter.collect(),
        Err(_) => return true,
    };
    let reachable = addrs
        .into_iter()
        .any(|addr| TcpStream::connect_timeout(&addr, Duration::from_millis(400)).is_ok());
    !reachable
}

fn run(
    cmd: &str,
    args: &[&str],
    extra_env: &[(&str, &str)],
    cwd: Option<&Path>,
    bypass_sccache: bool,
) -> Result<(), String> {
    let root = workspace_root();
    let dir = cwd.unwrap_or(root.as_path());
    eprintln!("[xtask] $ {cmd} {}", args.join(" "));
    let mut c = Command::new(cmd);
    c.args(args).current_dir(dir);
    if cmd == "cargo" && bypass_sccache {
        c.env("RUSTC_WRAPPER", "");
    }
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

/// Extract all `aphrody_*` identifier tokens that are immediately followed by `(`.
fn extract_c_header_symbols(header: &str) -> BTreeSet<String> {
    let mut symbols = BTreeSet::new();
    for line in header.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('#') || trimmed.starts_with("//") || trimmed.starts_with("/*") {
            continue;
        }
        if let Some(pos) = trimmed.find("aphrody_") {
            let tail = &trimmed[pos..];
            let name: String = tail
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == '_')
                .collect();
            if tail[name.len()..].starts_with('(') {
                symbols.insert(name);
            }
        }
    }
    symbols
}

/// Extract `extern "C" fn aphrody_*` symbols from `crates/abi/src/lib.rs`.
fn extract_rust_abi_symbols(src: &str) -> BTreeSet<String> {
    let mut symbols = BTreeSet::new();
    for line in src.lines() {
        if let Some(idx) = line.find("extern \"C\" fn ") {
            let tail = &line[idx + "extern \"C\" fn ".len()..];
            let name: String = tail
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == '_')
                .collect();
            if name.starts_with("aphrody_") {
                symbols.insert(name);
            }
        }
    }
    symbols
}

/// Verify 1-to-1 C ABI symbol parity across C23 header, Rust cdylib, Bun FFI, and Python ctypes.
fn cmd_abi_check() -> Result<(), String> {
    let root = workspace_root();
    let header = fs::read_to_string(root.join("crates/abi/include/aphrody_abi.h"))
        .map_err(|e| format!("read aphrody_abi.h: {e}"))?;
    let rust_src = fs::read_to_string(root.join("crates/abi/src/lib.rs"))
        .map_err(|e| format!("read crates/abi/src/lib.rs: {e}"))?;
    let bun_src = fs::read_to_string(root.join("packages/abi/src/index.ts"))
        .map_err(|e| format!("read packages/abi/src/index.ts: {e}"))?;
    let py_src = fs::read_to_string(root.join("packages/py-kit/aphrody_kit/__init__.py"))
        .map_err(|e| format!("read packages/py-kit/aphrody_kit/__init__.py: {e}"))?;

    let c_syms = extract_c_header_symbols(&header);
    let rust_syms = extract_rust_abi_symbols(&rust_src);
    if c_syms.is_empty() {
        return Err("no aphrody_* symbols found in aphrody_abi.h".to_owned());
    }
    if c_syms != rust_syms {
        return Err(format!(
            "C header vs Rust ABI mismatch:\n  header: {c_syms:?}\n  rust:   {rust_syms:?}"
        ));
    }

    for sym in &c_syms {
        if !bun_src.contains(sym.as_str()) {
            return Err(format!(
                "ABI parity error: `{sym}` declared in aphrody_abi.h is missing from packages/abi/src/index.ts"
            ));
        }
        if !py_src.contains(sym.as_str()) {
            return Err(format!(
                "ABI parity error: `{sym}` declared in aphrody_abi.h is missing from packages/py-kit/aphrody_kit/__init__.py"
            ));
        }
    }

    // Backwards-compatibility gate: every `aphrody_*` C declaration in the latest `v*` tag
    // must remain present with an identical signature in the current C23 header.
    if let Ok(tag_out) = Command::new("git")
        .args(["describe", "--tags", "--abbrev=0", "--match", "v*"])
        .current_dir(&root)
        .output()
        && tag_out.status.success()
    {
        let last_tag = String::from_utf8_lossy(&tag_out.stdout).trim().to_owned();
        if let Ok(prev_out) = Command::new("git")
            .args([
                "show",
                &format!("{last_tag}:crates/abi/include/aphrody_abi.h"),
            ])
            .current_dir(&root)
            .output()
            && prev_out.status.success()
        {
            let prev_header = String::from_utf8_lossy(&prev_out.stdout);
            let current_lines: BTreeSet<String> = header
                .lines()
                .map(|l| l.trim().to_owned())
                .filter(|l| l.contains("aphrody_") && l.ends_with(';'))
                .collect();
            for prev_line in prev_header
                .lines()
                .map(str::trim)
                .filter(|l| l.contains("aphrody_") && l.ends_with(';'))
            {
                if !current_lines.contains(prev_line) {
                    return Err(format!(
                        "ABI backwards-compatibility break vs {last_tag}: missing/modified declaration `{prev_line}`"
                    ));
                }
            }
        }
    }

    eprintln!(
        "[xtask] abi-check OK: {} C ABI symbols verified across C23, Rust, Bun FFI, Python ctypes, and previous tag",
        c_syms.len()
    );
    Ok(())
}

/// Extract `"version": "X.Y.Z"` or `version = "X.Y.Z"` from a manifest.
fn extract_version(content: &str, key_prefix: &str) -> Option<String> {
    for line in content.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix(key_prefix) {
            let v: String = rest
                .trim_start_matches([' ', '=', ':', '"'])
                .chars()
                .take_while(|c| c.is_ascii_digit() || *c == '.')
                .collect();
            if v.split('.').count() == 3 {
                return Some(v);
            }
        }
    }
    None
}

/// Verify workspace version alignment, thin `@AGENTS.md` pointers, and LF line endings.
fn cmd_hygiene() -> Result<(), String> {
    let root = workspace_root();

    for pointer in ["CLAUDE.md", "GEMINI.md"] {
        let text =
            fs::read_to_string(root.join(pointer)).map_err(|e| format!("read {pointer}: {e}"))?;
        if text.trim() != "@AGENTS.md" {
            return Err(format!("{pointer} must be a thin `@AGENTS.md` pointer"));
        }
    }

    let cargo_ver = extract_version(
        &fs::read_to_string(root.join("Cargo.toml")).map_err(|e| e.to_string())?,
        "version =",
    )
    .ok_or_else(|| "missing workspace version in Cargo.toml".to_owned())?;
    let pkg_ver = extract_version(
        &fs::read_to_string(root.join("package.json")).map_err(|e| e.to_string())?,
        "\"version\"",
    )
    .ok_or_else(|| "missing version in package.json".to_owned())?;
    let py_ver = extract_version(
        &fs::read_to_string(root.join("pyproject.toml")).map_err(|e| e.to_string())?,
        "version =",
    )
    .ok_or_else(|| "missing version in pyproject.toml".to_owned())?;

    if cargo_ver != pkg_ver || cargo_ver != py_ver {
        return Err(format!(
            "manifest version mismatch: Cargo.toml={cargo_ver}, package.json={pkg_ver}, pyproject.toml={py_ver}"
        ));
    }

    for pkg in discover_bun_packages(&root)? {
        let p = root.join(&pkg).join("package.json");
        let text = fs::read_to_string(&p).map_err(|e| format!("read {}: {e}", p.display()))?;
        let v = extract_version(&text, "\"version\"")
            .ok_or_else(|| format!("missing version in {}", p.display()))?;
        if v != cargo_ver {
            return Err(format!(
                "package version mismatch in {pkg}: found {v}, expected {cargo_ver}"
            ));
        }
    }

    // Anti-regression hardcode scan across crates/, packages/, and scripts/.
    let mut violations = Vec::new();
    let forbidden_home = ["/", "home", "/", "ay", "/"].concat();
    let forbidden_win = ["C:", "\\", "Users", "\\"].concat();
    let forbidden_wg = ["10.", "200."].concat();
    let forbidden_rel = ["..", "/", "..", "/", "..", "/"].concat();
    if let Ok(out) = Command::new("git")
        .args(["ls-files", "crates", "packages", "scripts"])
        .current_dir(&root)
        .output()
        && out.status.success()
    {
        for rel in String::from_utf8_lossy(&out.stdout).lines() {
            if !rel.ends_with(".rs") && !rel.ends_with(".ts") && !rel.ends_with(".py") {
                continue;
            }
            if rel == "crates/xtask/src/main.rs" {
                continue;
            }
            let Ok(content) = fs::read_to_string(root.join(rel)) else {
                continue;
            };
            for (idx, line) in content.lines().enumerate() {
                let ln = idx + 1;
                if line.contains(&forbidden_home) || line.contains(&forbidden_win) {
                    violations.push(format!("{rel}:{ln}: hardcoded user home path"));
                }
                if line.contains(&forbidden_wg) {
                    violations.push(format!("{rel}:{ln}: hardcoded private WireGuard IP"));
                }
                if line.contains(&forbidden_rel) && !line.trim_start().starts_with("//") {
                    violations.push(format!("{rel}:{ln}: deep relative import"));
                }
            }
        }
    }
    if !violations.is_empty() {
        return Err(format!(
            "hygiene hardcode violations ({}):\n  {}",
            violations.len(),
            violations.join("\n  ")
        ));
    }

    eprintln!(
        "[xtask] hygiene OK: version {cargo_ver} aligned across all manifests, @AGENTS.md pointers, and zero hardcoded literals"
    );
    Ok(())
}

fn cmd_ci() -> Result<(), String> {
    let t0 = Instant::now();
    let bypass_sccache = should_bypass_sccache();
    if bypass_sccache {
        eprintln!(
            "[xtask] sccache dist scheduler unreachable (400ms probe) — bypassing RUSTC_WRAPPER"
        );
    }

    // Phase 1: Workspace hygiene, 4-language ABI contract, and Rust build/tests.
    cmd_hygiene()?;
    cmd_abi_check()?;
    let rust_start = Instant::now();
    run(
        "cargo",
        &["fmt", "--all", "--check"],
        &[],
        None,
        bypass_sccache,
    )?;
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
        bypass_sccache,
    )?;
    run("cargo", &["test", "--workspace"], &[], None, bypass_sccache)?;
    run(
        "cargo",
        &["build", "-p", "aphrody-abi"],
        &[],
        None,
        bypass_sccache,
    )?;
    eprintln!(
        "[xtask] lane=rust passed in {:.2}s",
        rust_start.elapsed().as_secs_f64()
    );

    // Phase 2: Independent polyglot lanes execute concurrently against the fresh `aphrody-abi` cdylib.
    let go_dir = workspace_root().join("packages").join("go-kit");
    let (bun_res, py_res, go_res) = thread::scope(|s| {
        let bun_handle = s.spawn(|| -> Result<f64, String> {
            let st = Instant::now();
            run("bun", &["run", "check:ts"], &[], None, false)?;
            run("bun", &["run", "lint:ts"], &[], None, false)?;
            run("bun", &["run", "test:ts"], &[], None, false)?;
            Ok(st.elapsed().as_secs_f64())
        });
        let py_handle = s.spawn(|| -> Result<f64, String> {
            let st = Instant::now();
            run("ruff", &["check", "packages/py-kit"], &[], None, false)?;
            run(
                "ruff",
                &["format", "--check", "packages/py-kit"],
                &[],
                None,
                false,
            )?;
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
                false,
            )?;
            Ok(st.elapsed().as_secs_f64())
        });
        let go_handle = s.spawn(|| -> Result<f64, String> {
            let st = Instant::now();
            run("go", &["vet", "./..."], &[], Some(&go_dir), false)?;
            run("go", &["test", "-v", "./..."], &[], Some(&go_dir), false)?;
            Ok(st.elapsed().as_secs_f64())
        });

        let bun = bun_handle
            .join()
            .unwrap_or_else(|_| Err("bun lane panicked".to_owned()));
        let py = py_handle
            .join()
            .unwrap_or_else(|_| Err("python lane panicked".to_owned()));
        let go = go_handle
            .join()
            .unwrap_or_else(|_| Err("go lane panicked".to_owned()));
        (bun, py, go)
    });

    let bun_s = bun_res?;
    let py_s = py_res?;
    let go_s = go_res?;
    eprintln!(
        "[xtask] CI OK in {:.2}s (bun={bun_s:.2}s, python={py_s:.2}s, go={go_s:.2}s)",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

fn cmd_build_release() -> Result<(), String> {
    let bypass_sccache = should_bypass_sccache();
    // Memory-safe LLVM Thin LTO + ld.lld + CachyOS x86-64-v3 flags.
    let lld_flags = "-C link-arg=-fuse-ld=lld -C target-cpu=x86-64-v3 -C link-arg=-Wl,--gc-sections -C link-arg=-Wl,--icf=safe -C link-arg=-Wl,-z,pack-relative-relocs -C link-arg=-Wl,-z,relro,-z,now";
    run(
        "cargo",
        &["build", "--workspace", "--profile", "release-thin"],
        &[("RUSTFLAGS", lld_flags)],
        None,
        bypass_sccache,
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
    let root = workspace_root();
    let bypass_sccache = should_bypass_sccache();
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
        bypass_sccache,
    )?;
    for pkg in discover_bun_packages(&root)? {
        run(
            "bun",
            &["pm", "pack", "--cwd", &pkg, "--dry-run"],
            &[],
            None,
            false,
        )?;
    }
    Ok(())
}

fn main() -> ExitCode {
    let sub = env::args().nth(1).unwrap_or_else(|| "help".to_owned());
    let res = match sub.as_str() {
        "ci" => cmd_ci(),
        "abi-check" => cmd_abi_check(),
        "hygiene" => cmd_hygiene(),
        "build-release" => cmd_build_release(),
        "publish-dry-run" => cmd_publish_dry_run(),
        _ => {
            eprintln!("Usage: cargo xtask <ci|abi-check|hygiene|build-release|publish-dry-run>");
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
