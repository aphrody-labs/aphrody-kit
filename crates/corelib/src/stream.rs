//! Bounded streaming decoder for `FrameHeader || payload` wire frames.
//!
//! Designed for chunked TCP/QUIC/stdio/IPC transports with explicit memory and
//! frame-size ceilings to prevent untrusted peers from triggering unbounded allocations.

use crate::{CoreError, FRAME_MAGIC, FRAME_VERSION, FrameHeader, wyhash64};
use zerocopy::FromBytes;

/// Default maximum payload size accepted by [`FrameStreamDecoder`] (16 MiB).
pub const DEFAULT_MAX_FRAME_BYTES: u32 = 16 * 1024 * 1024;

/// Default maximum internal unread buffer size (32 MiB).
pub const DEFAULT_MAX_BUFFER_BYTES: usize = 32 * 1024 * 1024;

/// Decoded owned frame extracted from a byte stream.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecodedFrame {
    pub flags: u16,
    pub payload: Vec<u8>,
}

/// Bounded streaming decoder for back-to-back Aphrody binary wire frames.
#[derive(Debug)]
pub struct FrameStreamDecoder {
    buf: Vec<u8>,
    read_pos: usize,
    max_frame_bytes: u32,
    max_buffer_bytes: usize,
    frames_decoded: u64,
}

impl Default for FrameStreamDecoder {
    fn default() -> Self {
        Self::new(DEFAULT_MAX_FRAME_BYTES, DEFAULT_MAX_BUFFER_BYTES)
    }
}

impl FrameStreamDecoder {
    #[must_use]
    pub fn new(max_frame_bytes: u32, max_buffer_bytes: usize) -> Self {
        let min_buf = size_of::<FrameHeader>().saturating_add(max_frame_bytes as usize);
        Self {
            buf: Vec::new(),
            read_pos: 0,
            max_frame_bytes,
            max_buffer_bytes: max_buffer_bytes.max(min_buf),
            frames_decoded: 0,
        }
    }

    #[must_use]
    pub const fn max_frame_bytes(&self) -> u32 {
        self.max_frame_bytes
    }

    #[must_use]
    pub fn buffered_len(&self) -> usize {
        self.buf.len().saturating_sub(self.read_pos)
    }

    #[must_use]
    pub const fn frames_decoded(&self) -> u64 {
        self.frames_decoded
    }

    /// Append an incoming transport chunk, rejecting inputs that would exceed `max_buffer_bytes`.
    pub fn push(&mut self, chunk: &[u8]) -> Result<(), CoreError> {
        if chunk.is_empty() {
            return Ok(());
        }
        self.compact_if_needed();
        let next_len = self.buffered_len().saturating_add(chunk.len());
        if next_len > self.max_buffer_bytes {
            return Err(CoreError::frame_too_large(format!(
                "buffered stream size {next_len} exceeds limit {}",
                self.max_buffer_bytes
            )));
        }
        self.buf.extend_from_slice(chunk);
        Ok(())
    }

    /// Decode the next complete verified frame from the buffer, if available.
    pub fn next_frame(&mut self) -> Result<Option<DecodedFrame>, CoreError> {
        let header_len = size_of::<FrameHeader>();
        let unread = &self.buf[self.read_pos..];
        if unread.len() < header_len {
            return Ok(None);
        }

        let (header, rest) = FrameHeader::ref_from_prefix(unread)
            .map_err(|_| CoreError::invalid_frame("truncated FrameHeader"))?;

        if header.magic != FRAME_MAGIC {
            self.clear();
            return Err(CoreError::invalid_frame("invalid frame magic in stream"));
        }
        if header.version() != FRAME_VERSION {
            let v = header.version();
            self.clear();
            return Err(CoreError::invalid_frame(format!(
                "unsupported frame version {v}"
            )));
        }

        let payload_len = header.payload_len();
        if payload_len > self.max_frame_bytes {
            self.clear();
            return Err(CoreError::frame_too_large(format!(
                "frame payload {payload_len} exceeds max_frame_bytes {}",
                self.max_frame_bytes
            )));
        }

        let payload_len_usize = payload_len as usize;
        if rest.len() < payload_len_usize {
            return Ok(None);
        }

        let flags = header.flags();
        let expected_checksum = header.checksum();
        let payload_slice = &rest[..payload_len_usize];
        let actual_checksum = wyhash64(payload_slice, u64::from(flags));
        if actual_checksum != expected_checksum {
            self.clear();
            return Err(CoreError::invalid_frame("stream frame checksum mismatch"));
        }

        let payload = payload_slice.to_vec();
        self.read_pos += header_len + payload_len_usize;
        self.frames_decoded = self.frames_decoded.saturating_add(1);
        self.compact_if_needed();

        Ok(Some(DecodedFrame { flags, payload }))
    }

    /// Drain all currently complete frames from the buffer.
    pub fn drain_frames(&mut self) -> Result<Vec<DecodedFrame>, CoreError> {
        let mut out = Vec::new();
        while let Some(frame) = self.next_frame()? {
            out.push(frame);
        }
        Ok(out)
    }

    /// Reset internal buffer state after a framing error or reconnect.
    pub fn clear(&mut self) {
        self.buf.clear();
        self.read_pos = 0;
    }

    fn compact_if_needed(&mut self) {
        if self.read_pos == 0 {
            return;
        }
        if self.read_pos >= self.buf.len() {
            self.buf.clear();
            self.read_pos = 0;
        } else if self.read_pos >= 4096 && self.read_pos * 2 >= self.buf.len() {
            self.buf.copy_within(self.read_pos.., 0);
            self.buf.truncate(self.buf.len() - self.read_pos);
            self.read_pos = 0;
        }
    }
}
