import { NextRequest, NextResponse } from "next/server";
import {
  getSessionByToken,
  rotateKey,
  SESSION_COOKIE,
} from "@/lib/registry";

/**
 * Rotate the signing key for the signed-in registration.
 * Generates a fresh keypair, updates the registry, and returns the new
 * private key (shown once — store it). Works even for legacy registrations
 * that have no recoverable seed.
 */
export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token)
    return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const reg = getSessionByToken(token);
  if (!reg)
    return NextResponse.json({ error: "not signed in" }, { status: 401 });

  const result = rotateKey(reg.name);
  if ("error" in result)
    return NextResponse.json({ error: result.error }, { status: 404 });

  return NextResponse.json({
    ok: true,
    name: reg.name,
    privateKeyB64: result.privateKey,
    note: "Store this now — it is shown once. Old signatures stop verifying.",
  });
}