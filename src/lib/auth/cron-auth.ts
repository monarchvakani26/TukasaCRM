import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";

/**
 * Verifies CRON_SECRET strictly from Authorization: Bearer header
 * using constant-time SHA-256 digest comparison.
 * Query-string secrets (?token=...) are intentionally never accepted.
 */
export function verifyCronBearerAuth(req: NextRequest): NextResponse | null {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const isProduction = process.env.NODE_ENV === "production";

  if (isProduction && !cronSecret) {
    console.error("CRITICAL: CRON_SECRET environment variable is missing in production environment.");
    return NextResponse.json(
      {
        success: false,
        error: "Server configuration error: CRON_SECRET is not configured.",
      },
      { status: 500 }
    );
  }

  if (!cronSecret) {
    console.warn("[DEV ONLY] CRON_SECRET is not set; allowing local development execution.");
    return null;
  }

  const authHeader = req.headers.get("authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const presented = match?.[1]?.trim() || "";

  if (!presented) {
    return NextResponse.json(
      {
        success: false,
        error: "Unauthorized cron execution. Valid Authorization: Bearer token required.",
      },
      { status: 401 }
    );
  }

  const expectedDigest = crypto.createHash("sha256").update(cronSecret, "utf8").digest();
  const presentedDigest = crypto.createHash("sha256").update(presented, "utf8").digest();

  if (!crypto.timingSafeEqual(expectedDigest, presentedDigest)) {
    return NextResponse.json(
      {
        success: false,
        error: "Unauthorized cron execution. Valid Authorization: Bearer token required.",
      },
      { status: 401 }
    );
  }

  return null;
}

/**
 * Strictly validates ?batch query parameter as a positive integer within [1, maxSize].
 * Rejects non-numeric, zero, negative, fractional, or oversized inputs.
 */
export function parseStrictCronBatchSize(
  req: NextRequest,
  defaultSize = 20,
  maxSize = 50
): { ok: true; batchSize: number } | { ok: false; response: NextResponse } {
  const raw = req.nextUrl.searchParams.get("batch");
  if (raw === null || raw.trim() === "") {
    return { ok: true, batchSize: defaultSize };
  }

  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          error: `Invalid batch parameter. Must be an integer between 1 and ${maxSize}.`,
        },
        { status: 400 }
      ),
    };
  }

  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maxSize) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          error: `Invalid batch parameter. Must be an integer between 1 and ${maxSize}.`,
        },
        { status: 400 }
      ),
    };
  }

  return { ok: true, batchSize: parsed };
}
