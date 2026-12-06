import { NextRequest, NextResponse } from "next/server";
import { getSessionByToken, recoverPrivateKey, SESSION_COOKIE } from "@/lib/registry";

/**
 * Recover the signing key for the signed-in registration.
 * Requires a valid session (the user proved control of name + email).
 */
export async function GET(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token)
    return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const reg = getSessionByToken(token);
  if (!reg)
    return NextResponse.json({ error: "not signed in" }, { status: 401 });

  const key = recoverPrivateKey(reg.name);
  if (!key)
    return NextResponse.json(
      {
        error: "no_key_on_record",
        message:
          "This registration predates key recovery — its signing key was not stored. Rotate the key to get a new one.",
      },
      { status: 409 },
    );
  return NextResponse.json({ ok: true, name: reg.name, privateKeyB64: key });
}