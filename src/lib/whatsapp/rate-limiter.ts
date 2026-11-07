import { connectToDatabase } from "@/lib/db/mongodb";
import { SystemRateLimit } from "@/lib/db/models/SystemRateLimit";

export const DEFAULT_MARKETING_RATE_LIMIT_PER_SEC = 10;
export const MAX_ALLOWED_MARKETING_RATE_LIMIT_PER_SEC = 20;

export interface TokenAcquisitionResult {
  acquired: boolean;
  tokensUsed: number;
  maxTokens: number;
  windowKey: string;
  waitMs: number;
}

/**
 * Calculates the current 1-second window key.
 * Format: "mktg_dispatch_{second_epoch}"
 */
export function getWindowKey(epochSeconds?: number): string {
  const sec = epochSeconds !== undefined ? epochSeconds : Math.floor(Date.now() / 1000);
  return `mktg_dispatch_${sec}`;
}

/**
 * Milliseconds remaining until the next 1-second window boundary.
 */
export function getMillisecondsUntilNextWindow(): number {
  const now = Date.now();
  const nextSec = Math.ceil(now / 1000) * 1000;
  return Math.max(10, nextSec - now + 5); // 5ms buffer to guarantee landing in next window
}

/**
 * Atomically attempts to acquire 1 dispatch token from the global shared rate limiter.
 *
 * Concurrency Safety Architecture:
 * 1. Step 1: Idempotently ensure the document for the current window exists via unconditional updateOne($setOnInsert).
 *    Any concurrent E11000 race during insertion is safely absorbed because the document is guaranteed to exist.
 * 2. Step 2: Atomically increment tokensUsed via findOneAndUpdate with condition tokensUsed < maxTokens and upsert: false.
 *    If capacity is exhausted, it returns null without attempting an insert, avoiding MongoDB duplicate-key errors.
 */
export async function tryAcquireMarketingToken(
  limitPerSec = DEFAULT_MARKETING_RATE_LIMIT_PER_SEC
): Promise<TokenAcquisitionResult> {
  await connectToDatabase();

  const effectiveLimit = Math.min(
    Math.max(1, limitPerSec),
    MAX_ALLOWED_MARKETING_RATE_LIMIT_PER_SEC
  );

  const now = Date.now();
  const currentSecond = Math.floor(now / 1000);
  const windowKey = getWindowKey(currentSecond);
  const waitMs = getMillisecondsUntilNextWindow();

  // Step 1: Ensure window document exists (idempotent init)
  try {
    await SystemRateLimit.updateOne(
      { key: windowKey },
      {
        $setOnInsert: {
          key: windowKey,
          tokensUsed: 0,
          maxTokens: effectiveLimit,
          windowSeconds: 1,
          expiresAt: new Date(now + 120_000), // 2 min TTL
        },
      },
      { upsert: true }
    );
  } catch (err: any) {
    // If another concurrent worker inserted at the exact same millisecond, ignore E11000
    if (!err.message?.includes("E11000") && err.code !== 11000) {
      throw err;
    }
  }

  // Step 2: Atomically claim 1 token if under limit (WITHOUT upsert!)
  const updatedDoc = await SystemRateLimit.findOneAndUpdate(
    {
      key: windowKey,
      tokensUsed: { $lt: effectiveLimit },
    },
    {
      $inc: { tokensUsed: 1 },
    },
    {
      new: true,
      upsert: false,
    }
  );

  if (updatedDoc) {
    return {
      acquired: true,
      tokensUsed: updatedDoc.tokensUsed,
      maxTokens: effectiveLimit,
      windowKey,
      waitMs: 0,
    };
  }

  // Capacity exhausted for this second
  return {
    acquired: false,
    tokensUsed: effectiveLimit,
    maxTokens: effectiveLimit,
    windowKey,
    waitMs,
  };
}

/**
 * Acquires a token, optionally waiting for window rollover if currently exhausted.
 * Includes distributed pacing support to prevent boundary bursts across concurrent workers.
 */
export async function acquireMarketingDispatchToken(options?: {
  limitPerSec?: number;
  waitForToken?: boolean;
  maxWaitMs?: number;
  smoothPacing?: boolean;
}): Promise<TokenAcquisitionResult> {
  const limitPerSec = options?.limitPerSec ?? DEFAULT_MARKETING_RATE_LIMIT_PER_SEC;
  const waitForToken = options?.waitForToken ?? true;
  const maxWaitMs = options?.maxWaitMs ?? 5000;
  const smoothPacing = options?.smoothPacing ?? true;

  const startTime = Date.now();

  while (true) {
    const res = await tryAcquireMarketingToken(limitPerSec);
    if (res.acquired) {
      if (smoothPacing) {
        // Enforce distributed smooth pacing (min 95ms spacing between dispatches)
        const minSpacingMs = Math.floor(1000 / limitPerSec);
        const pacingDoc = await SystemRateLimit.findOneAndUpdate(
          { key: "mktg_dispatch_pacing" },
          {
            $set: {
              key: "mktg_dispatch_pacing",
              lastDispatchedAt: new Date(),
              expiresAt: new Date(Date.now() + 60_000),
            },
          },
          { upsert: true, new: false }
        );

        if (pacingDoc?.lastDispatchedAt) {
          const elapsedSinceLast = Date.now() - new Date(pacingDoc.lastDispatchedAt).getTime();
          if (elapsedSinceLast < minSpacingMs && elapsedSinceLast >= 0) {
            const pauseMs = minSpacingMs - elapsedSinceLast;
            await new Promise((resolve) => setTimeout(resolve, pauseMs));
          }
        }
      }
      return res;
    }

    if (!waitForToken) {
      return res;
    }

    const elapsed = Date.now() - startTime;
    if (elapsed + res.waitMs > maxWaitMs) {
      return res; // Timed out waiting for token
    }

    // Wait until next window boundary
    await new Promise((resolve) => setTimeout(resolve, res.waitMs));
  }
}

