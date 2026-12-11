import crypto from "crypto";
import type { NextRequest } from "next/server";

export function generateBookingManageToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

export function hashBookingManageToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function verifyBookingManageToken(
  providedToken: string | null | undefined,
  storedHash: string | null | undefined
): boolean {
  if (!providedToken || !storedHash) return false;
  const candidateHash = hashBookingManageToken(providedToken.trim());
  const a = Buffer.from(candidateHash, "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function extractManageTokenFromRequest(
  req: NextRequest,
  bodyToken?: unknown
): string | null {
  const auth = req.headers.get("authorization");
  if (auth && auth.startsWith("Bearer ")) {
    const bearer = auth.slice("Bearer ".length).trim();
    if (bearer) return bearer;
  }

  const queryToken =
    req.nextUrl.searchParams.get("token") || req.nextUrl.searchParams.get("t");
  if (queryToken?.trim()) return queryToken.trim();

  if (typeof bodyToken === "string" && bodyToken.trim()) {
    return bodyToken.trim();
  }

  return null;
}
