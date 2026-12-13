// Small helpers shared by route handlers: body parsing, type-safe field
// access, client IP, rate limiting, and the admin bearer check.
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getConfig } from "./config.ts";

export type Body = Record<string, unknown>;

/** Parse a JSON object body, or return a 400 response. */
export async function readBody(req: NextRequest): Promise<Body | NextResponse> {
  try {
    const v = await req.json();
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Body;
  } catch {
    /* fall through */
  }
  return bad("body must be a JSON object");
}

export function bad(error: string, status = 400): NextResponse {
  return NextResponse.json({ error }, { status });
}

export function str(b: Body, key: string): string | undefined {
  const v = b[key];
  return typeof v === "string" ? v : undefined;
}

/** Array of strings, undefined if absent, null if present but malformed. */
export function strArr(b: Body, key: string): string[] | undefined | null {
  const v = b[key];
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) return null;
  return v as string[];
}

export function clientIp(req: NextRequest): string {
  if (getConfig().trustProxy) {
    const fwd = req.headers.get("x-forwarded-for");
    if (fwd) return fwd.split(",")[0].trim();
  }
  return req.headers.get("x-real-ip") ?? "local";
}

// In-memory fixed-window limiter. Enough for a single-process self-hosted
// instance; put a proxy limiter in front for multi-process deployments.
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  if (buckets.size > 10_000) {
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
  }
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  b.count++;
  return b.count > max;
}

/**
 * Per-client limit. Without a trusted proxy header the client is unknown and
 * every visitor shares one bucket, so that bucket gets 10x the allowance;
 * per-name limits still apply. Run behind a proxy with SEALPOST_TRUST_PROXY=1
 * for real per-IP limits.
 */
export function ipLimited(req: NextRequest, scope: string, max: number, windowMs: number): boolean {
  const ip = clientIp(req);
  return rateLimited(`${scope}:${ip}`, ip === "local" ? max * 10 : max, windowMs);
}

export function tooMany(): NextResponse {
  return NextResponse.json({ error: "too many requests, try again later" }, { status: 429 });
}

/** Returns a response if the request is not an authorized admin call. */
export function requireAdmin(req: NextRequest): NextResponse | null {
  const token = getConfig().adminToken;
  if (!token) return NextResponse.json({ error: "not found" }, { status: 404 });
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = crypto.createHash("sha256").update(got).digest();
  const b = crypto.createHash("sha256").update(token).digest();
  if (!got || !crypto.timingSafeEqual(a, b)) return bad("unauthorized", 401);
  return null;
}
