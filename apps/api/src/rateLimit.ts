import { Redis } from 'ioredis';
import { config } from './config.js';

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec: number;
  remaining: number;
}

export interface SlidingWindowRateLimiter {
  checkAndConsume(key: string): Promise<RateLimitResult>;
  close(): Promise<void>;
}

export class MemorySlidingWindowLimiter implements SlidingWindowRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private buckets = new Map<string, number[]>();

  constructor(maxRequests = 5, windowMs = 10_000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  async checkAndConsume(key: string, now = Date.now()): Promise<RateLimitResult> {
    const cutoff = now - this.windowMs;
    const prev = this.buckets.get(key) ?? [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= this.maxRequests) {
      this.buckets.set(key, active);
      const oldest = active[0];
      const retryAfterMs = Math.max(1000, oldest + this.windowMs - now);
      return {
        allowed: false,
        retryAfterSec: Math.ceil(retryAfterMs / 1000),
        remaining: 0,
      };
    }

    active.push(now);
    this.buckets.set(key, active);
    return {
      allowed: true,
      retryAfterSec: 0,
      remaining: this.maxRequests - active.length,
    };
  }

  async close(): Promise<void> {
    this.buckets.clear();
  }
}

export class RedisSlidingWindowLimiter implements SlidingWindowRateLimiter {
  private redis: Redis;
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(redisUrl: string, maxRequests = 5, windowMs = 10_000) {
    this.redis = new Redis(redisUrl, { maxRetriesPerRequest: 3 });
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  async checkAndConsume(key: string): Promise<RateLimitResult> {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const redisKey = `rl:${key}`;

    // Atomic check-and-add via Lua so concurrent requests cannot race
    const lua = `
      local key = KEYS[1]
      local now = tonumber(ARGV[1])
      local cutoff = tonumber(ARGV[2])
      local limit = tonumber(ARGV[3])
      local windowMs = tonumber(ARGV[4])
      local member = ARGV[5]

      redis.call('ZREMRANGEBYSCORE', key, '-inf', cutoff)
      local count = redis.call('ZCARD', key)
      if count >= limit then
        local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
        local oldestScore = tonumber(oldest[2]) or now
        return {0, oldestScore + windowMs - now, 0}
      end
      redis.call('ZADD', key, now, member)
      redis.call('PEXPIRE', key, windowMs)
      return {1, 0, limit - count - 1}
    `;

    const uniqueMember = `${now}:${Math.random().toString(36).slice(2, 10)}`;
    const res = (await this.redis.eval(
      lua,
      1,
      redisKey,
      String(now),
      String(cutoff),
      String(this.maxRequests),
      String(this.windowMs),
      uniqueMember,
    )) as [number, number, number];

    const allowed = res[0] === 1;
    const retryAfterMs = Math.max(1000, Number(res[1]) || 1000);
    return {
      allowed,
      retryAfterSec: allowed ? 0 : Math.ceil(retryAfterMs / 1000),
      remaining: Number(res[2]) || 0,
    };
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}

let limiterInstance: SlidingWindowRateLimiter | null = null;

export function getChatRateLimiter(): SlidingWindowRateLimiter {
  if (limiterInstance) return limiterInstance;
  if (config.redisUrl) {
    limiterInstance = new RedisSlidingWindowLimiter(config.redisUrl, 5, 10_000);
  } else {
    limiterInstance = new MemorySlidingWindowLimiter(5, 10_000);
  }
  return limiterInstance;
}
