// Session cookie helpers shared by the auth routes.
import { NextRequest, NextResponse } from "next/server";
import { getConfig } from "./config.ts";
import { getSessionByToken, SESSION_COOKIE, SESSION_TTL_MS, type RegistryName } from "./registry.ts";

/**
 * Secure cookies only when the request actually arrived over HTTPS, so private
 * instances served over plain HTTP on a LAN can still sign in.
 */
function isHttps(req: NextRequest): boolean {
  if (getConfig().trustProxy) {
    const proto = req.headers.get("x-forwarded-proto");
    if (proto) return proto.split(",")[0].trim() === "https";
  }
  return req.nextUrl.protocol === "https:";
}

export function setSessionCookie(req: NextRequest, res: NextResponse, token: string): void {
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps(req),
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
}

export function currentSession(req: NextRequest): { token: string; reg: RegistryName } | null {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const reg = getSessionByToken(token);
  return reg ? { token, reg } : null;
}

export function notSignedIn(): NextResponse {
  return NextResponse.json({ error: "not signed in" }, { status: 401 });
}

/**
 * Same-origin check for cookie-authenticated mutations. SameSite=Lax already
 * blocks cross-site POSTs in modern browsers; this covers the rest.
 */
export function crossOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}
