import { NextRequest, NextResponse } from "next/server";
import { rotateKey } from "@/lib/registry";
import { bad, readBody, str } from "@/lib/http";
import { failResponse } from "@/lib/errors";
import { crossOrigin, currentSession, notSignedIn } from "@/lib/session";

/**
 * POST /api/auth/rotate-key { publicKey, keyBackup?, compromised? } (signed in)
 * Registers a new client-generated public key. Signs out other sessions.
 * Signatures made with the previous key keep verifying as "earlier key",
 * unless compromised=true, which revokes them.
 */
export async function POST(req: NextRequest) {
  if (crossOrigin(req)) return bad("cross-origin request", 403);
  const s = currentSession(req);
  if (!s) return notSignedIn();
  const body = await readBody(req);
  if (body instanceof NextResponse) return body;
  const publicKey = str(body, "publicKey");
  if (!publicKey) return bad("publicKey required");
  if (body.keyBackup !== undefined && typeof body.keyBackup !== "string") return bad("keyBackup must be a string");
  if (body.compromised !== undefined && typeof body.compromised !== "boolean") return bad("compromised must be a boolean");
  const r = rotateKey(s.reg.name, publicKey, str(body, "keyBackup"), s.token, body.compromised === true);
  if (!r.ok) return failResponse(r);
  return NextResponse.json({ ok: true, name: s.reg.name, publicKey });
}
