//! Deterministic resilience primitives (`TokenBucket` and `CircuitBreaker`).
//!
//! All timestamps are explicit monotonic nanoseconds (`u64`), making behavior
//! 100% deterministic and testable without wall-clock flakiness or `unsafe`.

const NANOS_PER_SEC: u128 = 1_000_000_000;

/// Integer-scaled monotonic token bucket rate limiter.
///
/// Stores tokens in micro-tokens (`1_000_000` units per token) so sub-second
/// refills never lose precision and avoid floating-point rounding drift.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TokenBucket {
    capacity_units: u64,
    tokens_units: u64,
    rate_per_sec: u64,
    last_refill_ns: u64,
}

const SCALE: u64 = 1_000_000;

impl TokenBucket {
    /// Create a full token bucket starting at `now_ns`.
    #[must_use]
    pub fn new(capacity: u64, rate_per_sec: u64, now_ns: u64) -> Self {
        let capacity_units = capacity.saturating_mul(SCALE);
        Self {
            capacity_units,
            tokens_units: capacity_units,
            rate_per_sec,
            last_refill_ns: now_ns,
        }
    }

    /// Refill available tokens up to `now_ns` (monotonic; backwards timestamps are ignored).
    pub fn refill(&mut self, now_ns: u64) {
        if now_ns <= self.last_refill_ns {
            return;
        }
        let elapsed_ns = u128::from(now_ns - self.last_refill_ns);
        let added = elapsed_ns
            .saturating_mul(u128::from(self.rate_per_sec))
            .saturating_mul(u128::from(SCALE))
            / NANOS_PER_SEC;
        let added_u64 = u64::try_from(added).unwrap_or(u64::MAX);
        self.tokens_units = self
            .tokens_units
            .saturating_add(added_u64)
            .min(self.capacity_units);
        self.last_refill_ns = now_ns;
    }

    /// Attempt to consume `cost` whole tokens at `now_ns`.
    pub fn try_acquire(&mut self, cost: u64, now_ns: u64) -> bool {
        self.refill(now_ns);
        let needed = cost.saturating_mul(SCALE);
        if self.tokens_units >= needed {
            self.tokens_units -= needed;
            true
        } else {
            false
        }
    }

    /// Number of whole tokens currently available at `now_ns`.
    #[must_use]
    pub fn available(&mut self, now_ns: u64) -> u64 {
        self.refill(now_ns);
        self.tokens_units / SCALE
    }
}

/// Current state of a [`CircuitBreaker`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub enum BreakerState {
    Closed,
    Open,
    HalfOpen,
}

/// Deterministic three-state circuit breaker for RPC, cluster, and edge calls.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CircuitBreaker {
    state: BreakerState,
    failure_threshold: u32,
    half_open_success_target: u32,
    open_duration_ns: u64,
    consecutive_failures: u32,
    half_open_successes: u32,
    opened_at_ns: u64,
    transitions: u64,
}

impl CircuitBreaker {
    #[must_use]
    pub fn new(
        failure_threshold: u32,
        open_duration_ns: u64,
        half_open_success_target: u32,
    ) -> Self {
        Self {
            state: BreakerState::Closed,
            failure_threshold: failure_threshold.max(1),
            half_open_success_target: half_open_success_target.max(1),
            open_duration_ns,
            consecutive_failures: 0,
            half_open_successes: 0,
            opened_at_ns: 0,
            transitions: 0,
        }
    }

    #[must_use]
    pub const fn state(&self) -> BreakerState {
        self.state
    }

    #[must_use]
    pub const fn transitions(&self) -> u64 {
        self.transitions
    }

    /// Check whether a request is allowed at `now_ns`, transitioning `Open -> HalfOpen` once cooldown elapses.
    pub fn allow(&mut self, now_ns: u64) -> bool {
        match self.state {
            BreakerState::Closed | BreakerState::HalfOpen => true,
            BreakerState::Open => {
                if now_ns.saturating_sub(self.opened_at_ns) >= self.open_duration_ns {
                    self.state = BreakerState::HalfOpen;
                    self.half_open_successes = 0;
                    self.transitions = self.transitions.saturating_add(1);
                    true
                } else {
                    false
                }
            }
        }
    }

    /// Record a successful probe/call.
    pub fn record_success(&mut self) {
        self.consecutive_failures = 0;
        if self.state == BreakerState::HalfOpen {
            self.half_open_successes = self.half_open_successes.saturating_add(1);
            if self.half_open_successes >= self.half_open_success_target {
                self.state = BreakerState::Closed;
                self.half_open_successes = 0;
                self.transitions = self.transitions.saturating_add(1);
            }
        }
    }

    /// Record a failed probe/call at `now_ns`.
    pub fn record_failure(&mut self, now_ns: u64) {
        match self.state {
            BreakerState::Closed => {
                self.consecutive_failures = self.consecutive_failures.saturating_add(1);
                if self.consecutive_failures >= self.failure_threshold {
                    self.state = BreakerState::Open;
                    self.opened_at_ns = now_ns;
                    self.transitions = self.transitions.saturating_add(1);
                }
            }
            BreakerState::HalfOpen => {
                self.state = BreakerState::Open;
                self.opened_at_ns = now_ns;
                self.half_open_successes = 0;
                self.transitions = self.transitions.saturating_add(1);
            }
            BreakerState::Open => {
                self.opened_at_ns = now_ns;
            }
        }
    }
}
