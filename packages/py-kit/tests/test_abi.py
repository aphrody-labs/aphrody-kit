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
        self.assertEqual(abi.abi_version(), (1 << 16) | 2)
        self.assertEqual(abi.frame_max_size(), 16 * 1024 * 1024)
        shard = abi.rendezvous_pick(b"aphrody-kit", 4, 7)
        self.assertGreaterEqual(shard, 0)
        self.assertLess(shard, 4)
        self.assertEqual(abi.rendezvous_pick(b"aphrody-kit", 4, 7), shard)
        self.assertEqual(abi.wyhash64(b"aphrody-wire-v1", 7), 0x30D07F43DFE56BD2)
        h1 = abi.wyhash64(b"aphrody-python-uv", 42)
        h2 = abi.wyhash64(b"aphrody-python-uv", 42)
        self.assertEqual(h1, h2)
        self.assertNotEqual(h1, abi.wyhash64(b"aphrody-python-uv", 43))
        self.assertEqual(abi.craft_contrast_x100(0xFFFFFF, 0x000000), 2100)
        mid = abi.craft_oklch_lerp_rgb(0xFF2E93, 0x3B82F6, 0.5)
        self.assertNotEqual(mid, 0xFF2E93)
        self.assertNotEqual(mid, 0x3B82F6)
        self.assertEqual(abi.craft_ime_window_len(4096, 2048), 1024)

    def test_frame_roundtrip_and_diff(self) -> None:
        abi = AphrodyAbi()
        frame = abi.encode_frame(b"aphrody-python-wire\x00null-safe", flags=9)
        self.assertTrue(abi.verify_frame(frame))
        tampered = bytearray(frame)
        tampered[-1] ^= 0x01
        self.assertFalse(abi.verify_frame(bytes(tampered)))
        self.assertFalse(abi.verify_frame(b""))

        a = bytes([10, 20, 30, 255, 10, 20, 30, 255])
        b = bytes([10, 20, 30, 255, 240, 20, 30, 255])
        self.assertEqual(abi.craft_frame_diff_pixels(a, b, 0), 1)
        self.assertEqual(abi.craft_frame_diff_pixels(a, a, 0), 0)


if __name__ == "__main__":
    unittest.main()
