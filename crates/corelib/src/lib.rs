//! Pure-Rust, zero-copy foundation library (`#![forbid(unsafe_code)]`).
//!
//! Provides compact `#[repr(C)]` POD structures via `zerocopy`, generational arena handles,
//! deterministic 64-bit Wyhash hashing, and structured errors for reuse across Rust, C ABI,
//! Bun FFI, Python, and Go.

#![forbid(unsafe_code)]

use thiserror::Error;
use zerocopy::{FromBytes, Immutable, IntoBytes, KnownLayout, Unaligned};

/// Magic tag identifying an Aphrody binary wire frame (`"APHR"` in little-endian).
pub const FRAME_MAGIC: [u8; 4] = *b"APHR";

/// Wire protocol version supported by [`FrameHeader`].
pub const FRAME_VERSION: u16 = 1;

/// Structured error shared across corelib boundaries.
#[derive(Debug, Error, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub enum CoreError {
    #[error("[{code}] {message} (hint: {hint})")]
    Structured {
        code: &'static str,
        message: String,
        hint: &'static str,
    },
}

impl CoreError {
    #[must_use]
    pub fn invalid_frame(reason: impl Into<String>) -> Self {
        Self::Structured {
            code: "INVALID_FRAME",
            message: reason.into(),
            hint: "Verify frame magic 'APHR', version 1, payload length, and Wyhash64 checksum.",
        }
    }
}

/// Compact 8-byte generational handle (`#[repr(C)]`, zero-copy safe).
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, Hash, FromBytes, IntoBytes, Immutable, KnownLayout, Unaligned,
)]
#[repr(C)]
pub struct SlotId {
    pub index: [u8; 4],
    pub generation: [u8; 4],
}

impl SlotId {
    #[must_use]
    pub const fn new(index: u32, generation: u32) -> Self {
        Self {
            index: index.to_le_bytes(),
            generation: generation.to_le_bytes(),
        }
    }

    #[must_use]
    pub const fn index(self) -> u32 {
        u32::from_le_bytes(self.index)
    }

    #[must_use]
    pub const fn generation(self) -> u32 {
        u32::from_le_bytes(self.generation)
    }
}

/// Generational arena eliminating dangling handles without `unsafe` or `Rc`/`RefCell`.
#[derive(Debug, Default)]
pub struct Arena<T> {
    slots: Vec<(u32, Option<T>)>,
    free: Vec<u32>,
    len: usize,
}

impl<T> Arena<T> {
    #[must_use]
    pub fn new() -> Self {
        Self {
            slots: Vec::new(),
            free: Vec::new(),
            len: 0,
        }
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.len
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    pub fn insert(&mut self, value: T) -> SlotId {
        self.len += 1;
        if let Some(idx) = self.free.pop() {
            let slot = &mut self.slots[idx as usize];
            slot.1 = Some(value);
            SlotId::new(idx, slot.0)
        } else {
            let idx = u32::try_from(self.slots.len()).expect("arena capacity exceeds u32::MAX");
            self.slots.push((1, Some(value)));
            SlotId::new(idx, 1)
        }
    }

    #[must_use]
    pub fn get(&self, id: SlotId) -> Option<&T> {
        let (slot_gen, val) = self.slots.get(id.index() as usize)?;
        if *slot_gen == id.generation() {
            val.as_ref()
        } else {
            None
        }
    }

    #[must_use]
    pub fn get_mut(&mut self, id: SlotId) -> Option<&mut T> {
        let (slot_gen, val) = self.slots.get_mut(id.index() as usize)?;
        if *slot_gen == id.generation() {
            val.as_mut()
        } else {
            None
        }
    }

    pub fn iter(&self) -> impl Iterator<Item = (SlotId, &T)> {
        self.slots.iter().enumerate().filter_map(|(idx, (g, val))| {
            let v = val.as_ref()?;
            let idx_u32 = u32::try_from(idx).ok()?;
            Some((SlotId::new(idx_u32, *g), v))
        })
    }

    pub fn remove(&mut self, id: SlotId) -> Option<T> {
        let idx = id.index() as usize;
        let (slot_gen, val) = self.slots.get_mut(idx)?;
        if *slot_gen != id.generation() {
            return None;
        }
        let removed = val.take()?;
        *slot_gen = slot_gen.wrapping_add(1).max(1);
        self.free.push(id.index());
        self.len -= 1;
        Some(removed)
    }
}

/// 24-byte unaligned zero-copy wire header (`#[repr(C)]`, little-endian fields).
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, FromBytes, IntoBytes, Immutable, KnownLayout, Unaligned,
)]
#[repr(C)]
pub struct FrameHeader {
    pub magic: [u8; 4],
    pub version: [u8; 2],
    pub flags: [u8; 2],
    pub payload_len: [u8; 4],
    pub reserved: [u8; 4],
    pub checksum: [u8; 8],
}

impl FrameHeader {
    #[must_use]
    pub fn for_payload(payload: &[u8], flags: u16) -> Self {
        let len = u32::try_from(payload.len()).expect("payload exceeds u32::MAX");
        let hash = wyhash64(payload, u64::from(flags));
        Self {
            magic: FRAME_MAGIC,
            version: FRAME_VERSION.to_le_bytes(),
            flags: flags.to_le_bytes(),
            payload_len: len.to_le_bytes(),
            reserved: [0; 4],
            checksum: hash.to_le_bytes(),
        }
    }

    #[must_use]
    pub const fn version(self) -> u16 {
        u16::from_le_bytes(self.version)
    }

    #[must_use]
    pub const fn flags(self) -> u16 {
        u16::from_le_bytes(self.flags)
    }

    #[must_use]
    pub const fn payload_len(self) -> u32 {
        u32::from_le_bytes(self.payload_len)
    }

    #[must_use]
    pub const fn checksum(self) -> u64 {
        u64::from_le_bytes(self.checksum)
    }
}

/// Encode a complete zero-copy wire frame (`FrameHeader || payload`).
#[must_use]
pub fn encode_frame(payload: &[u8], flags: u16) -> Vec<u8> {
    let header = FrameHeader::for_payload(payload, flags);
    let mut out = Vec::with_capacity(size_of::<FrameHeader>() + payload.len());
    out.extend_from_slice(header.as_bytes());
    out.extend_from_slice(payload);
    out
}

/// Parse and verify a wire frame without copying its payload.
pub fn verify_frame(bytes: &[u8]) -> Result<(&FrameHeader, &[u8]), CoreError> {
    let (header, payload) = FrameHeader::ref_from_prefix(bytes)
        .map_err(|_| CoreError::invalid_frame("buffer shorter than 24-byte FrameHeader"))?;
    if header.magic != FRAME_MAGIC {
        return Err(CoreError::invalid_frame("invalid frame magic"));
    }
    if header.version() != FRAME_VERSION {
        return Err(CoreError::invalid_frame(format!(
            "unsupported frame version {}",
            header.version()
        )));
    }
    let expected_len = header.payload_len() as usize;
    if payload.len() != expected_len {
        return Err(CoreError::invalid_frame(format!(
            "payload length mismatch: header={expected_len}, actual={}",
            payload.len()
        )));
    }
    let actual_hash = wyhash64(payload, u64::from(header.flags()));
    if actual_hash != header.checksum() {
        return Err(CoreError::invalid_frame("checksum mismatch"));
    }
    Ok((header, payload))
}

/// Fast deterministic 64-bit mixing hash (Wyhash-inspired, zero allocations, cross-language).
#[must_use]
pub fn wyhash64(data: &[u8], seed: u64) -> u64 {
    const K0: u64 = 0xa076_1d64_78bd_642f;
    const K1: u64 = 0xe703_7ed1_a0b4_28db;
    const K2: u64 = 0x8ebc_6af0_9c88_c6e3;

    let mix = |a: u64, b: u64| -> u64 {
        let wide = u128::from(a).wrapping_mul(u128::from(b));
        (wide as u64) ^ ((wide >> 64) as u64)
    };

    let mut acc = seed ^ mix(seed ^ K0, K1);
    let (chunks, rem) = data.as_chunks::<8>();
    for chunk in chunks {
        let word = u64::from_le_bytes(*chunk);
        acc = mix(acc ^ word, K1);
    }
    if !rem.is_empty() {
        let mut tail = [0u8; 8];
        tail[..rem.len()].copy_from_slice(rem);
        acc = mix(acc ^ u64::from_le_bytes(tail), K2);
    }
    mix(acc ^ (data.len() as u64), K0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arena_reuses_slots_and_invalidates_stale_handles() {
        let mut arena = Arena::new();
        let a = arena.insert("alpha");
        let b = arena.insert("beta");
        assert_eq!(arena.len(), 2);
        assert_eq!(arena.get(a), Some(&"alpha"));
        assert_eq!(arena.remove(a), Some("alpha"));
        assert_eq!(arena.get(a), None);

        let c = arena.insert("gamma");
        assert_eq!(c.index(), a.index());
        assert_ne!(c.generation(), a.generation());
        assert_eq!(arena.get(a), None);
        assert_eq!(arena.get(b), Some(&"beta"));
        assert_eq!(arena.get(c), Some(&"gamma"));

        if let Some(slot) = arena.get_mut(c) {
            *slot = "gamma-updated";
        }
        assert_eq!(arena.get(c), Some(&"gamma-updated"));
        assert_eq!(arena.iter().count(), 2);
    }

    #[test]
    fn zerocopy_frame_roundtrip_and_tamper_detection() {
        assert_eq!(wyhash64(b"aphrody-wire-v1", 7), 0x30d0_7f43_dfe5_6bd2);
        let payload = b"aphrody-corelib-zerocopy";
        let mut wire = encode_frame(payload, 7);
        let (hdr, body) = verify_frame(&wire).expect("valid frame");
        assert_eq!(hdr.flags(), 7);
        assert_eq!(body, payload);

        let last = wire.len() - 1;
        wire[last] ^= 0x01;
        assert!(verify_frame(&wire).is_err());
    }
}
