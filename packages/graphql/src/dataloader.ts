/**
 * Zero-dependency per-request microtask-batched DataLoader for eliminating N+1 queries
 * across SQLite, D1, Durable Objects, R2, and gRPC backends.
 */

export type BatchLoadFn<K, V> = (
  keys: readonly K[],
) => Promise<readonly (V | Error)[]>;

export interface DataLoaderOptions<K, C = K> {
  readonly cache?: boolean;
  readonly maxBatchSize?: number;
  readonly cacheKeyFn?: (key: K) => C;
}

interface PendingEntry<K, V> {
  readonly key: K;
  resolve: (value: V) => void;
  reject: (err: unknown) => void;
}

export class DataLoader<K, V, C = K> {
  readonly #batchFn: BatchLoadFn<K, V>;
  readonly #cacheEnabled: boolean;
  readonly #maxBatchSize: number;
  readonly #cacheKeyFn: (key: K) => C;
  readonly #cache = new Map<C, Promise<V>>();
  #queue: PendingEntry<K, V>[] = [];
  #scheduled = false;

  constructor(
    batchLoadFn: BatchLoadFn<K, V>,
    options: DataLoaderOptions<K, C> = {},
  ) {
    this.#batchFn = batchLoadFn;
    this.#cacheEnabled = options.cache ?? true;
    this.#maxBatchSize = Math.max(1, options.maxBatchSize ?? 256);
    this.#cacheKeyFn = options.cacheKeyFn ?? ((k: K) => k as unknown as C);
  }

  load(key: K): Promise<V> {
    const cacheKey = this.#cacheKeyFn(key);
    if (this.#cacheEnabled) {
      const hit = this.#cache.get(cacheKey);
      if (hit) return hit;
    }

    const promise = new Promise<V>((resolve, reject) => {
      this.#queue.push({ key, resolve, reject });
      if (!this.#scheduled) {
        this.#scheduled = true;
        queueMicrotask(() => this.#dispatch());
      }
    });

    if (this.#cacheEnabled) {
      this.#cache.set(cacheKey, promise);
    }
    return promise;
  }

  loadMany(keys: readonly K[]): Promise<readonly (V | Error)[]> {
    return Promise.all(
      keys.map((k) =>
        this.load(k).catch((err) =>
          err instanceof Error ? err : new Error(String(err)),
        ),
      ),
    );
  }

  prime(key: K, value: V | Error): this {
    if (!this.#cacheEnabled) return this;
    const cacheKey = this.#cacheKeyFn(key);
    if (!this.#cache.has(cacheKey)) {
      this.#cache.set(
        cacheKey,
        value instanceof Error ? Promise.reject(value) : Promise.resolve(value),
      );
    }
    return this;
  }

  clear(key: K): this {
    this.#cache.delete(this.#cacheKeyFn(key));
    return this;
  }

  clearAll(): this {
    this.#cache.clear();
    return this;
  }

  #dispatch(): void {
    this.#scheduled = false;
    const all = this.#queue;
    this.#queue = [];
    for (let i = 0; i < all.length; i += this.#maxBatchSize) {
      const slice = all.slice(i, i + this.#maxBatchSize);
      void this.#runBatch(slice);
    }
  }

  async #runBatch(batch: readonly PendingEntry<K, V>[]): Promise<void> {
    try {
      const keys = batch.map((e) => e.key);
      const values = await this.#batchFn(keys);
      if (!Array.isArray(values) || values.length !== batch.length) {
        throw new Error(
          `DataLoader batchLoadFn must return an array of length ${batch.length}, got ${Array.isArray(values) ? values.length : typeof values}`,
        );
      }
      for (let i = 0; i < batch.length; i++) {
        const entry = batch[i]!;
        const val = values[i]!;
        if (val instanceof Error) {
          this.#cache.delete(this.#cacheKeyFn(entry.key));
          entry.reject(val);
        } else {
          entry.resolve(val);
        }
      }
    } catch (err) {
      for (const entry of batch) {
        this.#cache.delete(this.#cacheKeyFn(entry.key));
        entry.reject(err);
      }
    }
  }
}
