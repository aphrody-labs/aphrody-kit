//! Structured, non-panicking error taxonomy for `aphrody-corelib`.

use thiserror::Error;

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

    #[must_use]
    pub fn frame_too_large(reason: impl Into<String>) -> Self {
        Self::Structured {
            code: "FRAME_TOO_LARGE",
            message: reason.into(),
            hint: "Split payload or raise FrameStreamDecoder max_frame_bytes / max_buffer_bytes.",
        }
    }

    #[must_use]
    pub fn capacity_exceeded(reason: impl Into<String>) -> Self {
        Self::Structured {
            code: "CAPACITY_EXCEEDED",
            message: reason.into(),
            hint: "Reclaim unused slots or partition across multiple Arena instances.",
        }
    }

    /// Machine-readable error code (`"INVALID_FRAME"`, `"FRAME_TOO_LARGE"`, `"CAPACITY_EXCEEDED"`).
    #[must_use]
    pub const fn code(&self) -> &'static str {
        match self {
            Self::Structured { code, .. } => code,
        }
    }
}
