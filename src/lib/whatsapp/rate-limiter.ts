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
  assignedSlotMs?: number;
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
 * Atomically reserves a sequential, non-overlapping dispatch time slot across distributed workers.
 *
 * Algorithm:
 * Uses a MongoDB aggregation pipeline inside findOneAndUpdate on the shared collection:
 * nextSlotMs = Math.max(existing.nextSlotMs || 0, now) + minSpacingMs
 *
 * Assigned slot for this worker = updatedDoc.nextSlotMs - minSpacingMs.
 * 
 * Guarantees:
 * 1. Concurrency Safety: Handled atomically by MongoDB engine document write locking.
 * 2. Slot Uniqueness: Every simultaneous worker receives a unique slot separated by at least minSpacingMs.
 * 3. Rolling Window Cap: With minSpacingMs >= 100ms, no more than 10 dispatches can ever occur in any 1-second rolling window.
 */
export async function reserveMarketingDispatchSlot(
  minSpacingMs = 100,
  maxRetries = 3
): Promise<{ assignedSlotMs: number; delayMs: number }> {
  await connectToDatabase();

  const collection = SystemRateLimit.collection;
  const now = Date.now();

  // Ensure document exists (idempotent init)
  try {
    await collection.updateOne(
      { key: "mktg_dispatch_pacing" },
      {
        $setOnInsert: {
          key: "mktg_dispatch_pacing",
          tokensUsed: 0,
          maxTokens: 10,
          windowSeconds: 1,
          nextSlotMs: 0,
          expiresAt: new Date(now + 120_000),
        },
      },
      { upsert: true }
    );
  } catch (err: any) {
    if (!err.message?.includes("E11000") && err.code !== 11000) {
      throw err;
    }
  }

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const callTime = Date.now();
      const updated = await collection.findOneAndUpdate(
        { key: "mktg_dispatch_pacing" },
        [
          {
            $set: {
              nextSlotMs: {
                $add: [
                  { $max: [{ $ifNull: ["$nextSlotMs", 0] }, callTime] },
                  minSpacingMs,
                ],
              },
              expiresAt: new Date(callTime + 120_000),
            },
          },
        ],
        { returnDocument: "after" }
      );

      const nextSlotMs = (updated as any)?.value ? (updated as any).value.nextSlotMs : (updated as any)?.nextSlotMs;
      if (typeof nextSlotMs !== "number") {
        throw new Error("Failed to reserve dispatch slot: nextSlotMs is not numeric");
      }

      const assignedSlotMs = nextSlotMs - minSpacingMs;
      const delayMs = Math.max(0, assignedSlotMs - Date.now());

      return { assignedSlotMs, delayMs };
    } catch (err: any) {
      if (attempt === maxRetries) throw err;
      await new Promise((r) => setTimeout(r, 20 * attempt));
    }
  }

  throw new Error("Failed to reserve marketing dispatch slot after retries");
}

/**
 * Acquires a token, optionally waiting for window rollover if currently exhausted.
 * Includes atomic distributed pacing support to prevent boundary bursts across concurrent workers.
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
      let assignedSlotMs = Date.now();
      if (smoothPacing) {
        // Enforce atomic distributed smooth pacing (min 105ms spacing between dispatches)
        // 105ms ensures that even with OS timer jitter, no more than 10 dispatches can ever fit in any rolling 1000ms window (10 * 105 = 1050ms > 1000ms)
        const minSpacingMs = Math.max(105, Math.ceil(1000 / limitPerSec));
        const slot = await reserveMarketingDispatchSlot(minSpacingMs);
        assignedSlotMs = slot.assignedSlotMs;
        while (Date.now() < assignedSlotMs) {
          const remaining = assignedSlotMs - Date.now();
          if (remaining > 0) {
            await new Promise((resolve) => setTimeout(resolve, Math.max(1, remaining)));
          }
        }
      }
      return {
        ...res,
        assignedSlotMs,
      };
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

