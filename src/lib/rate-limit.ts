interface RateLimitRecord {
  count: number;
  resetAt: number;
}

// In-memory token storage (per-instance sliding window)
const ipStore = new Map<string, RateLimitRecord>();

// Periodic cleanup to avoid memory leak
const CLEANUP_INTERVAL_MS = 60 * 1000;
let lastCleanup = Date.now();

function cleanupExpired() {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL_MS) return;
  lastCleanup = now;

  ipStore.forEach((record, key) => {
    if (record.resetAt <= now) {
      ipStore.delete(key);
    }
  });
}

export interface RateLimitOptions {
  limit: number; // Max requests allowed
  windowMs: number; // Time window in milliseconds
}

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
}

/**
 * Check and record a rate limit hit for a given identifier (e.g. client IP)
 */
export function rateLimit(
  identifier: string,
  options: RateLimitOptions = { limit: 60, windowMs: 60 * 1000 }
): RateLimitResult {
  cleanupExpired();

  const now = Date.now();
  const existing = ipStore.get(identifier);

  if (!existing || existing.resetAt <= now) {
    const record: RateLimitRecord = {
      count: 1,
      resetAt: now + options.windowMs,
    };
    ipStore.set(identifier, record);
    return {
      success: true,
      limit: options.limit,
      remaining: options.limit - 1,
      reset: Math.ceil(record.resetAt / 1000),
    };
  }

  existing.count += 1;
  const remaining = Math.max(0, options.limit - existing.count);
  const success = existing.count <= options.limit;

  return {
    success,
    limit: options.limit,
    remaining,
    reset: Math.ceil(existing.resetAt / 1000),
  };
}

/**
 * Extract client IP from incoming Next.js request headers
 */
export function getClientIp(req: Request): string {
  const forwardedFor = req.headers.get("x-forwarded-for");
  if (forwardedFor) {
    return forwardedFor.split(",")[0].trim();
  }
  const realIp = req.headers.get("x-real-ip");
  if (realIp) {
    return realIp.trim();
  }
  return "127.0.0.1";
}
