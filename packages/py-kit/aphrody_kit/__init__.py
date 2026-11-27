"""Python ctypes bindings for the Aphrody Corelib C ABI."""

from __future__ import annotations

import ctypes
import os
import struct
import sys
from pathlib import Path

FRAME_MAGIC = b"APHR"
FRAME_VERSION = 1
_HEADER_STRUCT = struct.Struct("<4sHHI4sQ")


def resolve_abi_library(explicit_path: str | Path | None = None) -> Path:
    """Resolve the compiled `aphrody_abi` shared library path."""
    if explicit_path is not None:
        return Path(explicit_path)
    env_path = os.environ.get("APHRODY_ABI_LIB")
    if env_path:
        return Path(env_path)

    if sys.platform == "win32":
        lib_name = "aphrody_abi.dll"
    elif sys.platform == "darwin":
        lib_name = "libaphrody_abi.dylib"
    else:
        lib_name = "libaphrody_abi.so"

    cache_dir = Path(
        os.environ.get("APHRODY_PREBUILT_DIR", Path.home() / ".cache" / "aphrody" / "prebuilt")
    )
    prebuilt = cache_dir / lib_name
    if prebuilt.is_file():
        return prebuilt

    repo_root = Path(__file__).resolve().parents[3]
    for profile in ("release-thin", "release", "debug"):
        candidate = repo_root / "target" / profile / lib_name
        if candidate.is_file():
            return candidate

    msg = f"Shared library {lib_name} not found. Build with: cargo build -p aphrody-abi"
    raise FileNotFoundError(msg)


class AphrodyAbi:
    """Thin ctypes wrapper over `libaphrody_abi`."""

    def __init__(self, library_path: str | Path | None = None) -> None:
        self.library_path = resolve_abi_library(library_path)
        self._lib = ctypes.CDLL(str(self.library_path))

        self._lib.aphrody_abi_version.argtypes = []
        self._lib.aphrody_abi_version.restype = ctypes.c_uint32

        self._lib.aphrody_wyhash64.argtypes = [ctypes.c_char_p, ctypes.c_size_t, ctypes.c_uint64]
        self._lib.aphrody_wyhash64.restype = ctypes.c_uint64

        self._lib.aphrody_frame_verify.argtypes = [ctypes.c_char_p, ctypes.c_size_t]
        self._lib.aphrody_frame_verify.restype = ctypes.c_int32

        self._lib.aphrody_craft_theme_contrast_x100.argtypes = [ctypes.c_uint32, ctypes.c_uint32]
        self._lib.aphrody_craft_theme_contrast_x100.restype = ctypes.c_uint32

    def abi_version(self) -> int:
        return int(self._lib.aphrody_abi_version())

    def wyhash64(self, data: bytes, seed: int = 0) -> int:
        return int(self._lib.aphrody_wyhash64(data, len(data), seed))

    def encode_frame(self, payload: bytes, flags: int = 0) -> bytes:
        masked_flags = flags & 0xFFFF
        checksum = self.wyhash64(payload, masked_flags)
        header = _HEADER_STRUCT.pack(
            FRAME_MAGIC,
            FRAME_VERSION,
            masked_flags,
            len(payload),
            b"\x00\x00\x00\x00",
            checksum,
        )
        return header + payload

    def verify_frame(self, frame: bytes) -> bool:
        if not frame:
            return False
        return int(self._lib.aphrody_frame_verify(frame, len(frame))) == 0

    def craft_contrast_x100(self, fg_rgb: int, bg_rgb: int) -> int:
        return int(self._lib.aphrody_craft_theme_contrast_x100(fg_rgb, bg_rgb))
