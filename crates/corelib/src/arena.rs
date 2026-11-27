//! Generational arena (`Arena<T>`) and zero-copy 8-byte handle (`SlotId`).

use crate::CoreError;
use zerocopy::{FromBytes, Immutable, IntoBytes, KnownLayout, Unaligned};

/// Compact 8-byte generational handle (`#[repr(C)]`, zero-copy safe, alignment 1).
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, Hash, FromBytes, IntoBytes, Immutable, KnownLayout, Unaligned,
)]
#[repr(C)]
pub struct SlotId {
    pub index: [u8; 4],
    pub generation: [u8; 4],
}

// Compile-time zero-copy ABI layout invariants for `SlotId`.
const _: () = assert!(size_of::<SlotId>() == 8);
const _: () = assert!(align_of::<SlotId>() == 1);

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
#[derive(Debug)]
pub struct Arena<T> {
    slots: Vec<(u32, Option<T>)>,
    free: Vec<u32>,
    len: usize,
}

impl<T> Default for Arena<T> {
    fn default() -> Self {
        Self::new()
    }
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

    /// Fallibly insert `value`, returning `CoreError::capacity_exceeded` if slot count would overflow `u32`.
    pub fn try_insert(&mut self, value: T) -> Result<SlotId, CoreError> {
        if let Some(idx) = self.free.pop()
            && let Some(slot) = self.slots.get_mut(idx as usize)
        {
            slot.1 = Some(value);
            self.len += 1;
            return Ok(SlotId::new(idx, slot.0));
        }
        let idx = u32::try_from(self.slots.len())
            .map_err(|_| CoreError::capacity_exceeded("arena slot count exceeds u32::MAX"))?;
        self.slots.push((1, Some(value)));
        self.len += 1;
        Ok(SlotId::new(idx, 1))
    }

    /// Insert `value` into the arena. Panics only if more than `u32::MAX` live/historical slots exist.
    pub fn insert(&mut self, value: T) -> SlotId {
        self.try_insert(value)
            .expect("arena capacity exceeds u32::MAX")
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
