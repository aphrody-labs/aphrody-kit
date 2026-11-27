//! Zero-copy binary wire framing (`FrameHeader || payload`).

use crate::{CoreError, wyhash64};
use zerocopy::{FromBytes, Immutable, IntoBytes, KnownLayout, Unaligned};

/// Magic tag identifying an Aphrody binary wire frame (`"APHR"` in little-endian).
pub const FRAME_MAGIC: [u8; 4] = *b"APHR";

/// Wire protocol version supported by [`FrameHeader`].
pub const FRAME_VERSION: u16 = 1;

/// 24-byte unaligned zero-copy wire header (`#[repr(C)]`, little-endian fields, no padding).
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

// Compile-time zero-copy wire layout invariants matching `packages/abi`, `packages/py-kit`, and `packages/go-kit`.
const _: () = assert!(size_of::<FrameHeader>() == 24);
const _: () = assert!(align_of::<FrameHeader>() == 1);

impl FrameHeader {
    /// Fallibly construct a header for `payload`, rejecting payloads longer than `u32::MAX`.
    pub fn try_for_payload(payload: &[u8], flags: u16) -> Result<Self, CoreError> {
        let len = u32::try_from(payload.len())
            .map_err(|_| CoreError::frame_too_large("payload length exceeds u32::MAX"))?;
        let hash = wyhash64(payload, u64::from(flags));
        Ok(Self {
            magic: FRAME_MAGIC,
            version: FRAME_VERSION.to_le_bytes(),
            flags: flags.to_le_bytes(),
            payload_len: len.to_le_bytes(),
            reserved: [0; 4],
            checksum: hash.to_le_bytes(),
        })
    }

    #[must_use]
    pub fn for_payload(payload: &[u8], flags: u16) -> Self {
        Self::try_for_payload(payload, flags).expect("payload exceeds u32::MAX")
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

/// Fallibly encode a zero-copy wire frame (`FrameHeader || payload`).
pub fn try_encode_frame(payload: &[u8], flags: u16) -> Result<Vec<u8>, CoreError> {
    let header = FrameHeader::try_for_payload(payload, flags)?;
    let mut out = Vec::with_capacity(size_of::<FrameHeader>().saturating_add(payload.len()));
    out.extend_from_slice(header.as_bytes());
    out.extend_from_slice(payload);
    Ok(out)
}

/// Encode a complete zero-copy wire frame (`FrameHeader || payload`).
#[must_use]
pub fn encode_frame(payload: &[u8], flags: u16) -> Vec<u8> {
    try_encode_frame(payload, flags).expect("payload exceeds u32::MAX")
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
