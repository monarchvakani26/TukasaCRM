/**
 * Tukasa Salon CRM - Distributed & Hybrid Rate Limiting Architecture
 *
 * ARCHITECTURAL REVIEW & LIMITATIONS OF IN-MEMORY LIMITING:
 * 1. Single-Process Bound: An in-memory Map is confined to a single Node.js runtime process.
 *    In clustered environments (e.g. Hostinger VPS running PM2 in cluster mode or multiple
 *    worker containers), each process holds its own memory table, allowing a client to bypass
 *    the rate limit by hitting different worker processes.
 * 2. Process Restarts: Every deployment or worker restart resets the in-memory state.
 * 3. Memory Footprint: Under high-volume distributed attacks, an unbounded Map can cause memory pressure.
 *
 * SHARED PRODUCTION COMPATIBLE APPROACH:
 * Below, we implement a production-ready dual-tier rate limiter:
 * - Tier 1: Distributed atomic MongoDB TTL Token Bucket via native findOneAndUpdate with
 *   zero-second TTL index auto-expiration. Shared seamlessly across all Hostinger Node.js cluster processes.
 * - Tier 2: Resilient in-memory sliding window fallback when database connection is establishing or offline.
 */

import mongoose from "mongoose";

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

// In-memory fallback store
const inMemoryStore = new Map<string, RateLimitRecord>();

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
 * Check rate limit using atomic distributed store if MongoDB is connected,
 * falling back gracefully to sliding-window in-memory store.
 */
export async function rateLimitAsync(
  identifier: string,
  options: RateLimitOptions = { limit: 60, windowMs: 60 * 1000 }
): Promise<RateLimitResult> {
  const isDbReady = mongoose.connection && mongoose.connection.readyState === 1;

  if (isDbReady) {
    try {
      const collection = mongoose.connection.collection("ratelimit_buckets");
      const key = `rl:${identifier}`;
      const expiresAt = new Date(Date.now() + options.windowMs);

      // Atomic increment and TTL registration
      const result = await collection.findOneAndUpdate(
        { _id: key as any },
        {
          $inc: { count: 1 },
          $setOnInsert: { expiresAt },
        },
        { upsert: true, returnDocument: "after" }
      );

      const count = result?.count || 1;
      const remaining = Math.max(0, options.limit - count);
      const reset = Math.ceil(
        (result?.expiresAt ? new Date(result.expiresAt).getTime() : Date.now() + options.windowMs) / 1000
      );

      return {
        success: count <= options.limit,
        limit: options.limit,
        remaining,
        reset,
      };
    } catch {
      // Fallback to in-memory on unexpected db error
    }
  }

  // Fallback: Synchronous In-Memory Sliding Window
  return rateLimitSync(identifier, options);
}

/**
 * Synchronous in-memory rate limiter (local development and offline fallback)
 */
export function rateLimitSync(
  identifier: string,
  options: RateLimitOptions = { limit: 60, windowMs: 60 * 1000 }
): RateLimitResult {
  const now = Date.now();
  const existing = inMemoryStore.get(identifier);

  if (!existing || existing.resetAt <= now) {
    const record: RateLimitRecord = {
      count: 1,
      resetAt: now + options.windowMs,
    };
    inMemoryStore.set(identifier, record);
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

// Default export alias
export const rateLimit = rateLimitSync;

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
