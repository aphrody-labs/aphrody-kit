"""End-to-end unittest verifying Python ctypes -> Rust C ABI."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from aphrody_kit import AphrodyAbi


class TestAphrodyAbi(unittest.TestCase):
    """Verify compiled Rust C ABI calls from Python."""

    def test_abi_version_hash_and_contrast(self) -> None:
        abi = AphrodyAbi()
        self.assertEqual(abi.abi_version(), 1 << 16)
        self.assertEqual(abi.wyhash64(b"aphrody-wire-v1", 7), 0x30D07F43DFE56BD2)
        h1 = abi.wyhash64(b"aphrody-python-uv", 42)
        h2 = abi.wyhash64(b"aphrody-python-uv", 42)
        self.assertEqual(h1, h2)
        self.assertNotEqual(h1, abi.wyhash64(b"aphrody-python-uv", 43))
        self.assertEqual(abi.craft_contrast_x100(0xFFFFFF, 0x000000), 2100)

    def test_frame_roundtrip_and_tamper_rejection(self) -> None:
        abi = AphrodyAbi()
        frame = abi.encode_frame(b"aphrody-python-wire\x00null-safe", flags=9)
        self.assertTrue(abi.verify_frame(frame))
        tampered = bytearray(frame)
        tampered[-1] ^= 0x01
        self.assertFalse(abi.verify_frame(bytes(tampered)))
        self.assertFalse(abi.verify_frame(b""))


if __name__ == "__main__":
    unittest.main()
