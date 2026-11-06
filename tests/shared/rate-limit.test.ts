import { describe, expect, it } from 'vitest';
import { createRateLimiter } from '@/shared/rate-limit';

function clock(times: number[]): () => number {
  let step = 0;
  return () => times[Math.min(step++, times.length - 1)];
}

describe('createRateLimiter', () => {
  it('allows up to the limit within the window and reports remaining', () => {
    const limiter = createRateLimiter({ windowMs: 10_000, max: 3 }, clock([1_000]));

    expect(limiter.check('a')).toEqual({ ok: true, remaining: 2, retryAfterMs: 0 });
    expect(limiter.check('a')).toEqual({ ok: true, remaining: 1, retryAfterMs: 0 });
    expect(limiter.check('a')).toEqual({ ok: true, remaining: 0, retryAfterMs: 0 });
  });

  it('blocks once max is exceeded within the window', () => {
    const limiter = createRateLimiter({ windowMs: 10_000, max: 10 }, clock([1_000]));

    for (let i = 0; i < 10; i += 1) {
      expect(limiter.check('a').ok).toBe(true);
    }

    const blocked = limiter.check('a');
    expect(blocked.ok).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterMs).toBe(10_000);
  });

  it('re-allows after the window expires', () => {
    const limiter = createRateLimiter(
      { windowMs: 10_000, max: 2 },
      clock([1_000, 1_100, 1_200, 11_200, 11_300]),
    );

    expect(limiter.check('a').ok).toBe(true);
    expect(limiter.check('a').ok).toBe(true);
    expect(limiter.check('a').ok).toBe(false);

    expect(limiter.check('a').ok).toBe(true);
    expect(limiter.check('a').ok).toBe(true);
    expect(limiter.check('a').ok).toBe(false);
  });

  it('isolates keys by IP and route', () => {
    const limiter = createRateLimiter({ windowMs: 10_000, max: 1 }, clock([1_000]));

    expect(limiter.check('10.0.0.1:/api/bookings').ok).toBe(true);
    expect(limiter.check('10.0.0.1:/api/bookings').ok).toBe(false);

    expect(limiter.check('10.0.0.1:/api/club/checkout').ok).toBe(true);
    expect(limiter.check('10.0.0.2:/api/bookings').ok).toBe(true);
  });

  it('reports positive retryAfterMs on block and granular to seconds', () => {
    const limiter = createRateLimiter(
      { windowMs: 6_500, max: 1 },
      clock([1_000, 1_500]),
    );

    limiter.check('a');
    const blocked = limiter.check('a');
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterMs).toBe(6_000);
    expect(Math.ceil(blocked.retryAfterMs / 1000)).toBe(6);
  });

  it('prunes expired buckets on each pass', () => {
    const limiter = createRateLimiter(
      { windowMs: 10_000, max: 1 },
      clock([1_000, 1_000, 1_000, 12_000]),
    );

    limiter.check('a');
    limiter.check('b');
    limiter.check('c');
    expect(limiter.size()).toBe(3);

    limiter.check('d');
    expect(limiter.size()).toBe(1);
  });
});
