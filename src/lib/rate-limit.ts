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

import crypto from "crypto";
import mongoose from "mongoose";

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

// In-memory fallback store
const inMemoryStore = new Map<string, RateLimitRecord>();
let rateLimitTtlIndexEnsured = false;

export const LOGIN_EMAIL_IP_MAX_ATTEMPTS = 5;
export const LOGIN_IP_MAX_ATTEMPTS = 20;
export const LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

async function getRateLimitCollection() {
  const collection = mongoose.connection.collection("ratelimit_buckets");
  if (!rateLimitTtlIndexEnsured) {
    rateLimitTtlIndexEnsured = true;
    collection
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
      .catch(() => {
        rateLimitTtlIndexEnsured = false;
      });
  }
  return collection;
}

async function incrementMongoRateLimitBucket(
  key: string,
  windowMs: number
): Promise<{ count: number; expiresAt: Date }> {
  const collection = await getRateLimitCollection();
  const now = new Date();

  const active = await collection.findOneAndUpdate(
    { _id: key as any, expiresAt: { $gt: now } },
    { $inc: { count: 1 } },
    { returnDocument: "after" }
  );

  if (active) {
    return {
      count: active.count || 1,
      expiresAt: new Date(active.expiresAt),
    };
  }

  const newExpiresAt = new Date(now.getTime() + windowMs);
  try {
    const resetDoc = await collection.findOneAndUpdate(
      {
        _id: key as any,
        $or: [{ expiresAt: { $lte: now } }, { expiresAt: { $exists: false } }],
      },
      { $set: { count: 1, expiresAt: newExpiresAt } },
      { upsert: true, returnDocument: "after" }
    );
    return {
      count: resetDoc?.count || 1,
      expiresAt: resetDoc?.expiresAt ? new Date(resetDoc.expiresAt) : newExpiresAt,
    };
  } catch (err: any) {
    if (err?.code === 11000) {
      const raced = await collection.findOneAndUpdate(
        { _id: key as any },
        { $inc: { count: 1 } },
        { returnDocument: "after" }
      );
      return {
        count: raced?.count || 1,
        expiresAt: raced?.expiresAt ? new Date(raced.expiresAt) : newExpiresAt,
      };
    }
    throw err;
  }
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
      const key = `rl:${identifier}`;
      const bucket = await incrementMongoRateLimitBucket(key, options.windowMs);
      const count = bucket.count;
      const remaining = Math.max(0, options.limit - count);
      const reset = Math.ceil(bucket.expiresAt.getTime() / 1000);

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
 * Extract client IP from Headers or plain Node header maps (used by NextAuth & API routes)
 */
export function extractClientIpFromHeaders(
  headers?: Headers | Record<string, string | string[] | undefined>
): string {
  if (!headers) return "127.0.0.1";

  const readHeader = (name: string): string | undefined => {
    if (typeof (headers as Headers).get === "function") {
      return (headers as Headers).get(name) ?? undefined;
    }
    const record = headers as Record<string, string | string[] | undefined>;
    const val = record[name] ?? record[name.toLowerCase()];
    return Array.isArray(val) ? val[0] : val;
  };

  const forwardedFor = readHeader("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = readHeader("x-real-ip");
  if (realIp?.trim()) {
    return realIp.trim();
  }

  return "127.0.0.1";
}

/**
 * Extract client IP from incoming Next.js request headers
 */
export function getClientIp(req: Request): string {
  return extractClientIpFromHeaders(req.headers);
}

function buildLoginRateLimitKeys(ip: string, email?: string): { ipKey: string; emailIpKey: string | null } {
  const safeIp = ip || "127.0.0.1";
  const normalizedEmail = (email || "").trim().toLowerCase();
  const emailHash = normalizedEmail
    ? crypto.createHash("sha256").update(normalizedEmail).digest("hex").slice(0, 24)
    : null;
  return {
    ipKey: `rl:login_fail:ip:${safeIp}`,
    emailIpKey: emailHash ? `rl:login_fail:ip_email:${safeIp}:${emailHash}` : null,
  };
}

/**
 * Checks whether the caller IP or (IP + email) pair is currently throttled due to
 * recent failed login attempts. Uses non-mutating read so successful logins never increment counters
 * and temporary blocks expire cleanly after LOGIN_RATE_LIMIT_WINDOW_MS.
 */
export async function checkLoginRateLimit(
  ip: string,
  email?: string,
  options: {
    emailIpMaxAttempts?: number;
    ipMaxAttempts?: number;
    windowMs?: number;
  } = {}
): Promise<{ allowed: boolean; retryAfterSeconds?: number }> {
  const emailIpMax = options.emailIpMaxAttempts ?? LOGIN_EMAIL_IP_MAX_ATTEMPTS;
  const ipMax = options.ipMaxAttempts ?? LOGIN_IP_MAX_ATTEMPTS;
  const { ipKey, emailIpKey } = buildLoginRateLimitKeys(ip, email);

  const isDbReady = mongoose.connection && mongoose.connection.readyState === 1;
  const nowMs = Date.now();

  if (isDbReady) {
    try {
      const collection = await getRateLimitCollection();
      const now = new Date(nowMs);
      const keys = emailIpKey ? [ipKey, emailIpKey] : [ipKey];
      const docs = await collection
        .find({ _id: { $in: keys as any }, expiresAt: { $gt: now } })
        .toArray();

      let maxRetrySec = 0;
      for (const doc of docs) {
        const keyStr = String(doc._id);
        const limit = keyStr === ipKey ? ipMax : emailIpMax;
        if ((doc.count || 0) >= limit) {
          const retrySec = Math.max(
            1,
            Math.ceil((new Date(doc.expiresAt).getTime() - nowMs) / 1000)
          );
          if (retrySec > maxRetrySec) maxRetrySec = retrySec;
        }
      }

      if (maxRetrySec > 0) {
        return { allowed: false, retryAfterSeconds: maxRetrySec };
      }
      return { allowed: true };
    } catch {
      // Fall through to in-memory check on transient DB failure
    }
  }

  const checkMemoryKey = (key: string, limit: number): number => {
    const rec = inMemoryStore.get(key);
    if (!rec || rec.resetAt <= nowMs) return 0;
    return rec.count >= limit ? Math.max(1, Math.ceil((rec.resetAt - nowMs) / 1000)) : 0;
  };

  const ipRetry = checkMemoryKey(ipKey, ipMax);
  const emailRetry = emailIpKey ? checkMemoryKey(emailIpKey, emailIpMax) : 0;
  const maxRetry = Math.max(ipRetry, emailRetry);
  return maxRetry > 0 ? { allowed: false, retryAfterSeconds: maxRetry } : { allowed: true };
}

/**
 * Records a failed login attempt for both IP and (IP + email) buckets.
 */
export async function recordFailedLoginAttempt(
  ip: string,
  email?: string,
  options: { windowMs?: number } = {}
): Promise<void> {
  const windowMs = options.windowMs ?? LOGIN_RATE_LIMIT_WINDOW_MS;
  const { ipKey, emailIpKey } = buildLoginRateLimitKeys(ip, email);

  const isDbReady = mongoose.connection && mongoose.connection.readyState === 1;
  if (isDbReady) {
    try {
      await incrementMongoRateLimitBucket(ipKey, windowMs);
      if (emailIpKey) {
        await incrementMongoRateLimitBucket(emailIpKey, windowMs);
      }
      return;
    } catch {
      // Fall back to memory tracking if DB fails unexpectedly
    }
  }

  rateLimitSync(ipKey, { limit: LOGIN_IP_MAX_ATTEMPTS, windowMs });
  if (emailIpKey) {
    rateLimitSync(emailIpKey, { limit: LOGIN_EMAIL_IP_MAX_ATTEMPTS, windowMs });
  }
}

/**
 * Clears the (IP + email) failed-login counter upon a successful login
 * so legitimate users who had earlier typos are immediately reset.
 */
export async function clearFailedLoginAttempts(ip: string, email?: string): Promise<void> {
  const { emailIpKey } = buildLoginRateLimitKeys(ip, email);
  if (!emailIpKey) return;

  inMemoryStore.delete(emailIpKey);

  const isDbReady = mongoose.connection && mongoose.connection.readyState === 1;
  if (isDbReady) {
    try {
      const collection = await getRateLimitCollection();
      await collection.deleteOne({ _id: emailIpKey as any });
    } catch {
      // Non-critical cleanup failure
    }
  }
}
