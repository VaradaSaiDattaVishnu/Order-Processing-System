import rateLimit from 'express-rate-limit';
import RedisStore from 'rate-limit-redis';
import { connectRedis } from '@shared/common';

/**
 * Rate Limiter using Redis as a backing store.
 *
 * INTERVIEW INSIGHT:
 * "We use Redis-backed rate limiting instead of in-memory because in production
 * we might have multiple API Gateway instances behind a load balancer. In-memory
 * rate limiting would be per-instance (100 req/min * 3 instances = 300 req/min total).
 * Redis gives us a single shared counter — true global rate limiting."
 */
export function createRateLimiter() {
  const redisUri = process.env.REDIS_URI || 'redis://localhost:6379';
  const client = connectRedis(redisUri);

  return rateLimit({
    windowMs: 60 * 1000,    // 1 minute window
    max: 100,                // 100 requests per minute per IP
    standardHeaders: true,   // Return rate limit info in headers
    legacyHeaders: false,
    store: new RedisStore({
      // @ts-expect-error - type mismatch between ioredis and rate-limit-redis
      sendCommand: (...args: string[]) => client.call(...args),
    }),
    message: { error: 'Too many requests, please try again later' },
  });
}
