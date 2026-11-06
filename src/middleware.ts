import type { APIContext, MiddlewareHandler } from 'astro';
import { createRateLimiter } from '@/shared/rate-limit';
import { RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS } from 'astro:env/server';

const THROTTLED_PATHS = new Set([
  '/api/donations/checkout',
  '/api/club/checkout',
  '/api/bookings',
]);

const limiter = createRateLimiter({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: RATE_LIMIT_MAX,
});

function clientIp(context: APIContext): string {
  try {
    return context.clientAddress || 'unknown';
  } catch {
    return 'unknown';
  }
}

export const onRequest: MiddlewareHandler = async (context, next) => {
  const path = context.url.pathname.replace(/\/+$/, '');
  if (context.request.method !== 'POST' || !THROTTLED_PATHS.has(path)) {
    return next();
  }

  const decision = limiter.check(`${clientIp(context)}:${path}`);
  if (decision.ok) return next();

  return new Response(JSON.stringify({ error: 'RATE_LIMITED' }), {
    status: 429,
    headers: {
      'Content-Type': 'application/json',
      'Retry-After': String(Math.ceil(decision.retryAfterMs / 1000)),
    },
  });
};
