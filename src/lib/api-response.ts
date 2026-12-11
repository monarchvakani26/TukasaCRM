import { NextResponse } from "next/server";
import { env } from "@/config/env";
import { rateLimit, rateLimitAsync, getClientIp } from "./rate-limit";

/**
 * Build CORS headers based on allowed origins configuration
 */
export function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin");
  const allowedOrigins = env.ALLOWED_BOOKING_ORIGINS.split(",").map((s) =>
    s.trim()
  );

  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With",
    "Access-Control-Max-Age": "86400",
  };

  if (origin && (allowedOrigins.includes("*") || allowedOrigins.includes(origin))) {
    headers["Access-Control-Allow-Origin"] = origin;
  } else if (allowedOrigins.includes("*")) {
    headers["Access-Control-Allow-Origin"] = "*";
  } else if (process.env.NODE_ENV !== "production") {
    // In local development, permit localhost caller
    headers["Access-Control-Allow-Origin"] = origin || "*";
  }

  return headers;
}

/**
 * Handle OPTIONS preflight request for CORS
 */
export function handleOptions(req: Request) {
  return new NextResponse(null, {
    status: 204,
    headers: getCorsHeaders(req),
  });
}

/**
 * Guard endpoint with sliding window rate limiting
 */
export function checkRateLimit(
  req: Request,
  limit: number = 60,
  windowMs: number = 60 * 1000
) {
  const ip = getClientIp(req);
  const result = rateLimit(ip, { limit, windowMs });

  const headers: Record<string, string> = {
    "X-RateLimit-Limit": result.limit.toString(),
    "X-RateLimit-Remaining": result.remaining.toString(),
    "X-RateLimit-Reset": result.reset.toString(),
  };

  return {
    isAllowed: result.success,
    headers,
  };
}

/**
 * Guard endpoint with distributed MongoDB TTL Token Bucket rate limiting
 * (Shared across multi-process Node.js clusters on Hostinger/VPS)
 */
export async function checkRateLimitAsync(
  req: Request,
  limit: number = 60,
  windowMs: number = 60 * 1000,
  scope?: string
) {
  const ip = getClientIp(req);
  const identifier = scope ? `${scope}:${ip}` : ip;
  const result = await rateLimitAsync(identifier, { limit, windowMs });

  const headers: Record<string, string> = {
    "X-RateLimit-Limit": result.limit.toString(),
    "X-RateLimit-Remaining": result.remaining.toString(),
    "X-RateLimit-Reset": result.reset.toString(),
  };

  return {
    isAllowed: result.success,
    headers,
  };
}

/**
 * Success JSON Response
 */
export function apiSuccess<T>(
  data: T,
  status: number = 200,
  additionalHeaders: Record<string, string> = {}
) {
  return NextResponse.json(
    {
      success: true,
      data,
    },
    {
      status,
      headers: {
        ...additionalHeaders,
      },
    }
  );
}

/**
 * Error JSON Response
 */
export function apiError(
  message: string,
  code: string = "BAD_REQUEST",
  status: number = 400,
  details?: unknown,
  additionalHeaders: Record<string, string> = {}
) {
  return NextResponse.json(
    {
      success: false,
      error: {
        code,
        message,
        details,
      },
    },
    {
      status,
      headers: {
        ...additionalHeaders,
      },
    }
  );
}

