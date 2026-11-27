//! Revision-tracked state (`Tracked<T>`) and deterministic 128-bit `MemoKey` view caching
//! inspired by `storytold/craft-tracked` and `gpui-fast` retained view splicing.

use std::collections::{HashMap, VecDeque};

use aphrody_corelib::wyhash64;
use serde::{Deserialize, Serialize};

/// Monotonic state revision counter used to invalidate retained views without deep equality.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Default, Serialize, Deserialize,
)]
pub struct Revision(pub u64);

/// Model wrapper whose revision increments strictly on mutable access.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tracked<T> {
    value: T,
    revision: Revision,
}

impl<T> Tracked<T> {
    #[must_use]
    pub const fn new(value: T) -> Self {
        Self {
            value,
            revision: Revision(1),
        }
    }

    #[must_use]
    pub const fn revision(&self) -> Revision {
        self.revision
    }

    #[must_use]
    pub const fn get(&self) -> &T {
        &self.value
    }

    /// Mutate the inner value and advance its revision monotonically.
    pub fn update<R>(&mut self, f: impl FnOnce(&mut T) -> R) -> R {
        let out = f(&mut self.value);
        self.revision = Revision(self.revision.0.wrapping_add(1).max(1));
        out
    }

    /// Replace the inner value only if it differs, returning whether the revision changed.
    pub fn set_if_changed(&mut self, next: T) -> bool
    where
        T: PartialEq,
    {
        if self.value == next {
            return false;
        }
        self.value = next;
        self.revision = Revision(self.revision.0.wrapping_add(1).max(1));
        true
    }
}

/// Deterministic 128-bit memoization key combining type/view identity, revisions, and props bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct MemoKey {
    pub lo: u64,
    pub hi: u64,
}

impl MemoKey {
    const SEED_LO: u64 = 0x243f_6a88_85a3_08d3;
    const SEED_HI: u64 = 0x1319_8a2e_0370_7344;

    /// Build a 128-bit memo key over a view tag, dependency revisions, and serialized props bytes.
    #[must_use]
    pub fn compute(view_tag: &str, revisions: &[Revision], props: &[u8]) -> Self {
        let mut lo = wyhash64(view_tag.as_bytes(), Self::SEED_LO);
        let mut hi = wyhash64(view_tag.as_bytes(), Self::SEED_HI);
        for rev in revisions {
            let bytes = rev.0.to_le_bytes();
            lo = wyhash64(&bytes, lo);
            hi = wyhash64(&bytes, hi);
        }
        lo = wyhash64(props, lo);
        hi = wyhash64(props, hi);
        Self { lo, hi }
    }
}

/// Bounded view-memoization cache (FIFO/ring eviction, O(1) lookup, zero unbounded RAM growth).
#[derive(Debug)]
pub struct MemoCache<V> {
    capacity: usize,
    entries: HashMap<MemoKey, V>,
    order: VecDeque<MemoKey>,
    hits: u64,
    misses: u64,
}

impl<V> MemoCache<V> {
    #[must_use]
    pub fn with_capacity(capacity: usize) -> Self {
        let cap = capacity.max(1);
        Self {
            capacity: cap,
            entries: HashMap::with_capacity(cap),
            order: VecDeque::with_capacity(cap),
            hits: 0,
            misses: 0,
        }
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    #[must_use]
    pub const fn hits(&self) -> u64 {
        self.hits
    }

    #[must_use]
    pub const fn misses(&self) -> u64 {
        self.misses
    }

    /// Return a cached view value or compute and memoize it on miss.
    pub fn get_or_insert_with(&mut self, key: MemoKey, build: impl FnOnce() -> V) -> &V {
        if self.entries.contains_key(&key) {
            self.hits += 1;
            return self.entries.get(&key).expect("verified key exists");
        }
        self.misses += 1;
        if self.entries.len() >= self.capacity
            && let Some(evicted) = self.order.pop_front()
        {
            self.entries.remove(&evicted);
        }
        self.order.push_back(key);
        self.entries.insert(key, build());
        self.entries.get(&key).expect("just inserted")
    }

    pub fn clear(&mut self) {
        self.entries.clear();
        self.order.clear();
    }
}
