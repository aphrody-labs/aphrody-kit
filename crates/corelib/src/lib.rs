//! Pure-Rust, zero-copy foundation library (`#![forbid(unsafe_code)]`).
//!
//! Modular building blocks shared across Rust crates, C ABI (`aphrody-abi`),
//! Bun FFI (`@aphrody/abi`), Python (`aphrody_kit`), and Go (`go-kit`):
//! - [`error`]: structured non-panicking error taxonomy (`CoreError`)
//! - [`hash`]: deterministic 64-bit Wyhash (`wyhash64`)
//! - [`arena`]: zero-copy 8-byte generational handles (`SlotId`, `Arena<T>`)
//! - [`frame`]: zero-copy 24-byte unaligned wire frames (`FrameHeader`, `try_encode_frame`, `verify_frame`)
//! - [`stream`]: bounded anti-DoS streaming frame decoder (`FrameStreamDecoder`)
//! - [`resilience`]: deterministic monotonic `TokenBucket` & `CircuitBreaker`
//! - [`shard`]: deterministic Highest Random Weight (HRW) cluster routing (`RendezvousRouter`)

#![forbid(unsafe_code)]

pub mod arena;
pub mod error;
pub mod frame;
pub mod hash;
pub mod resilience;
pub mod shard;
pub mod stream;

pub use arena::{Arena, SlotId};
pub use error::CoreError;
pub use frame::{
    FRAME_MAGIC, FRAME_VERSION, FrameHeader, encode_frame, try_encode_frame, verify_frame,
};
pub use hash::wyhash64;
pub use resilience::{BreakerState, CircuitBreaker, TokenBucket};
pub use shard::{RendezvousRouter, ShardNode, rendezvous_pick_index};
pub use stream::{
    DEFAULT_MAX_BUFFER_BYTES, DEFAULT_MAX_FRAME_BYTES, DecodedFrame, FrameStreamDecoder,
};

#[cfg(test)]
mod tests {
    use super::*;
    use zerocopy::{FromBytes, IntoBytes};

    #[test]
    fn arena_reuses_slots_and_invalidates_stale_handles() {
        let mut arena = Arena::new();
        let a = arena.try_insert("alpha").expect("insert alpha");
        let b = arena.insert("beta");
        assert_eq!(arena.len(), 2);
        assert_eq!(arena.get(a), Some(&"alpha"));

        // Verify zero-copy byte roundtrip of SlotId.
        let bytes = a.as_bytes();
        assert_eq!(bytes.len(), 8);
        let decoded = SlotId::read_from_bytes(bytes).expect("zerocopy SlotId");
        assert_eq!(decoded, a);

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
        let mut wire = try_encode_frame(payload, 7).expect("encode frame");
        let (hdr, body) = verify_frame(&wire).expect("valid frame");
        assert_eq!(hdr.flags(), 7);
        assert_eq!(body, payload);

        let last = wire.len() - 1;
        wire[last] ^= 0x01;
        let err = verify_frame(&wire).expect_err("tampered frame must fail");
        assert_eq!(err.code(), "INVALID_FRAME");
    }

    #[test]
    fn stream_decoder_handles_fragmented_chunks_and_dos_limits() {
        let mut dec = FrameStreamDecoder::new(64, 256);
        let f1 = encode_frame(b"chunked-alpha", 1);
        let f2 = encode_frame(b"chunked-beta", 2);
        let mut combined = Vec::new();
        combined.extend_from_slice(&f1);
        combined.extend_from_slice(&f2);

        let mut out = Vec::new();
        for piece in combined.chunks(3) {
            dec.push(piece).expect("within buffer limit");
            out.extend(dec.drain_frames().expect("valid stream"));
        }
        assert_eq!(out.len(), 2);
        assert_eq!(
            out[0],
            DecodedFrame {
                flags: 1,
                payload: b"chunked-alpha".to_vec()
            }
        );
        assert_eq!(
            out[1],
            DecodedFrame {
                flags: 2,
                payload: b"chunked-beta".to_vec()
            }
        );
        assert_eq!(dec.frames_decoded(), 2);
        assert_eq!(dec.buffered_len(), 0);

        let oversized = encode_frame(&[0xAA; 128], 0);
        dec.push(&oversized).expect("fits buffer");
        let err = dec.next_frame().expect_err("must reject oversized payload");
        assert_eq!(err.code(), "FRAME_TOO_LARGE");
        assert_eq!(dec.buffered_len(), 0);
    }

    #[test]
    fn token_bucket_and_circuit_breaker_are_deterministic() {
        let mut bucket = TokenBucket::new(5, 10, 1_000_000_000);
        assert!(bucket.try_acquire(3, 1_000_000_000));
        assert!(!bucket.try_acquire(3, 1_000_000_000));
        assert_eq!(bucket.available(1_200_000_000), 4);
        assert!(bucket.try_acquire(4, 1_200_000_000));
        assert_eq!(bucket.available(1_200_000_000), 0);

        let mut cb = CircuitBreaker::new(2, 500_000_000, 2);
        assert_eq!(cb.state(), BreakerState::Closed);
        assert!(cb.allow(100));
        cb.record_failure(100);
        assert_eq!(cb.state(), BreakerState::Closed);
        cb.record_failure(200);
        assert_eq!(cb.state(), BreakerState::Open);
        assert!(!cb.allow(500_000_199));
        assert!(cb.allow(500_000_200));
        assert_eq!(cb.state(), BreakerState::HalfOpen);
        cb.record_success();
        assert_eq!(cb.state(), BreakerState::HalfOpen);
        cb.record_success();
        assert_eq!(cb.state(), BreakerState::Closed);
        assert_eq!(cb.transitions(), 3);
    }

    #[test]
    fn rendezvous_router_minimal_remapping_and_replica_order() {
        let nodes = vec![
            ShardNode::new("n1", 2),
            ShardNode::new("n2", 2),
            ShardNode::new("n3", 1),
        ];
        let mut router = RendezvousRouter::new(nodes, 42);
        let before: Vec<String> = (0..400)
            .map(|i| {
                router
                    .route(format!("job-{i}").as_bytes())
                    .expect("non-empty")
                    .id
                    .clone()
            })
            .collect();

        router.add_node(ShardNode::new("n4", 1));
        let moved = (0..400)
            .filter(|&i| {
                router
                    .route(format!("job-{i}").as_bytes())
                    .expect("non-empty")
                    .id
                    != before[i]
            })
            .count();
        assert!(
            moved > 20 && moved < 160,
            "unexpected HRW churn: {moved}/400"
        );

        let reps = router.route_replicas(b"aphrody-kit@v0.5.0", 2);
        assert_eq!(reps.len(), 2);
        assert_ne!(reps[0].id, reps[1].id);

        let pick = rendezvous_pick_index(b"aphrody-kit", 4, 7);
        assert!(pick < 4);
        assert_eq!(pick, rendezvous_pick_index(b"aphrody-kit", 4, 7));
    }
}
