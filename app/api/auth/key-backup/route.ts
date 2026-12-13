import { NextRequest, NextResponse } from "next/server";
import { setKeyBackup } from "@/lib/registry";
import { bad, readBody } from "@/lib/http";
import { failResponse } from "@/lib/errors";
import { crossOrigin, currentSession, notSignedIn } from "@/lib/session";

/**
 * PUT /api/auth/key-backup { keyBackup: string | null } (signed in)
 * Store or delete the passphrase-encrypted key. Always erases any legacy
 * plaintext seed for this name.
 */
export async function PUT(req: NextRequest) {
  if (crossOrigin(req)) return bad("cross-origin request", 403);
  const s = currentSession(req);
  if (!s) return notSignedIn();
  const body = await readBody(req);
  if (body instanceof NextResponse) return body;
  const kb = body.keyBackup;
  if (kb !== null && typeof kb !== "string") return bad("keyBackup must be a string or null");
  const r = setKeyBackup(s.reg.name, kb);
  if (!r.ok) return failResponse(r);
  return NextResponse.json({ ok: true });
}
