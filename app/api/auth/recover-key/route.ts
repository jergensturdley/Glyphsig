import { NextRequest, NextResponse } from "next/server";
import { getKeyMaterial } from "@/lib/registry";
import { currentSession, notSignedIn } from "@/lib/session";

/**
 * GET /api/auth/recover-key (signed in)
 * { keyBackup } - passphrase-encrypted key; the browser decrypts it.
 * { legacyKeyB64 } - plaintext seed from before keys moved client-side; the
 *   dashboard asks the user to replace it with an encrypted backup.
 * 409 no_key_on_record when neither exists.
 */
export async function GET(req: NextRequest) {
  const s = currentSession(req);
  if (!s) return notSignedIn();
  const { keyBackup, legacySeed } = getKeyMaterial(s.reg.name);
  if (!keyBackup && !legacySeed)
    return NextResponse.json(
      { error: "no_key_on_record", message: "No key backup is stored for this name. Paste your key, or rotate it." },
      { status: 409 },
    );
  return NextResponse.json({
    ok: true,
    name: s.reg.name,
    publicKey: s.reg.publicKey,
    ...(keyBackup ? { keyBackup } : { legacyKeyB64: legacySeed }),
  });
}
