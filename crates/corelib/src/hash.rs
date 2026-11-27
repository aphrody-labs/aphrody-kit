//! Deterministic 64-bit Wyhash-inspired mixing hash (zero allocations, cross-language parity).

/// Fast deterministic 64-bit mixing hash matching `@aphrody/abi`, `py-kit`, and `go-kit`.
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
