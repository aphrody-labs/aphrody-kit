//! Deterministic Highest Random Weight (HRW / Rendezvous) consistent hashing.
//!
//! Powered by [`crate::wyhash64`] so Rust, Bun FFI, Python, and Go compute identical
//! shard placements for cluster build routing (`n1`–`n4`), cache partitioning, and
//! multi-replica fanout with minimal key movement (`~1/N`) on topology changes.

use crate::wyhash64;

/// A routable cluster node with a positive integer capacity weight.
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct ShardNode {
    pub id: String,
    pub weight: u32,
}

impl ShardNode {
    #[must_use]
    pub fn new(id: impl Into<String>, weight: u32) -> Self {
        Self {
            id: id.into(),
            weight: weight.max(1),
        }
    }
}

/// Stateless index-based HRW shard selector for C ABI / FFI parity.
///
/// Picks an index in `0..node_count` maximizing `wyhash64(key, seed ^ index_mix)`.
/// Returns `0` when `node_count <= 1`.
#[must_use]
pub fn rendezvous_pick_index(key: &[u8], node_count: u32, seed: u64) -> u32 {
    if node_count <= 1 {
        return 0;
    }
    let key_hash = wyhash64(key, seed);
    let mut best_idx = 0u32;
    let mut best_score = 0u64;
    for idx in 0..node_count {
        let score = wyhash64(&idx.to_le_bytes(), key_hash ^ 0x9e37_79b9_7f4a_7c15);
        if idx == 0 || score > best_score {
            best_score = score;
            best_idx = idx;
        }
    }
    best_idx
}

/// Weighted Rendezvous (HRW) router over named cluster nodes.
#[derive(Debug, Clone, Default)]
pub struct RendezvousRouter {
    nodes: Vec<ShardNode>,
    seed: u64,
}

impl RendezvousRouter {
    #[must_use]
    pub fn new(nodes: Vec<ShardNode>, seed: u64) -> Self {
        Self { nodes, seed }
    }

    #[must_use]
    pub fn nodes(&self) -> &[ShardNode] {
        &self.nodes
    }

    pub fn add_node(&mut self, node: ShardNode) {
        if let Some(existing) = self.nodes.iter_mut().find(|n| n.id == node.id) {
            existing.weight = node.weight;
        } else {
            self.nodes.push(node);
        }
    }

    pub fn remove_node(&mut self, id: &str) -> bool {
        let before = self.nodes.len();
        self.nodes.retain(|n| n.id != id);
        self.nodes.len() != before
    }

    /// Score `(key, node)` using weighted 128-bit multiplication to avoid float divergence.
    #[must_use]
    fn score_node(&self, key_hash: u64, node: &ShardNode) -> u128 {
        let h = wyhash64(node.id.as_bytes(), key_hash ^ self.seed);
        u128::from(h).saturating_mul(u128::from(node.weight))
    }

    /// Select the primary node for `key`, or `None` if the router has no nodes.
    #[must_use]
    pub fn route(&self, key: &[u8]) -> Option<&ShardNode> {
        let key_hash = wyhash64(key, self.seed);
        self.nodes.iter().max_by(|a, b| {
            self.score_node(key_hash, a)
                .cmp(&self.score_node(key_hash, b))
                .then_with(|| b.id.cmp(&a.id))
        })
    }

    /// Select up to `replicas` distinct nodes ordered by descending HRW score.
    #[must_use]
    pub fn route_replicas(&self, key: &[u8], replicas: usize) -> Vec<&ShardNode> {
        if self.nodes.is_empty() || replicas == 0 {
            return Vec::new();
        }
        let key_hash = wyhash64(key, self.seed);
        let mut scored: Vec<(u128, &ShardNode)> = self
            .nodes
            .iter()
            .map(|n| (self.score_node(key_hash, n), n))
            .collect();
        scored.sort_by(|(sa, na), (sb, nb)| sb.cmp(sa).then_with(|| na.id.cmp(&nb.id)));
        scored
            .into_iter()
            .take(replicas)
            .map(|(_, node)| node)
            .collect()
    }
}
