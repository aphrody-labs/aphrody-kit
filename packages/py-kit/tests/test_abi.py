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
        h1 = abi.wyhash64(b"aphrody-python-uv", 42)
        h2 = abi.wyhash64(b"aphrody-python-uv", 42)
        self.assertEqual(h1, h2)
        self.assertNotEqual(h1, abi.wyhash64(b"aphrody-python-uv", 43))
        self.assertEqual(abi.craft_contrast_x100(0xFFFFFF, 0x000000), 2100)


if __name__ == "__main__":
    unittest.main()
