export interface RateLimitDecision {
  ok: boolean;
  remaining: number;
  retryAfterMs: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
}

export interface RateLimiter {
  check(key: string): RateLimitDecision;
  size(): number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(
  { windowMs, max }: RateLimiterOptions,
  now: () => number = () => Date.now(),
): RateLimiter {
  const buckets = new Map<string, Bucket>();

  return {
    check(key) {
      const at = now();
      pruneExpired(at);

      const bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= at) {
        buckets.set(key, { count: 1, resetAt: at + windowMs });
        return { ok: true, remaining: max - 1, retryAfterMs: 0 };
      }

      if (bucket.count >= max) {
        return { ok: false, remaining: 0, retryAfterMs: bucket.resetAt - at };
      }

      bucket.count += 1;
      return { ok: true, remaining: max - bucket.count, retryAfterMs: 0 };
    },
    size() {
      return buckets.size;
    },
  };

  function pruneExpired(at: number): void {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= at) buckets.delete(key);
    }
  }
}
