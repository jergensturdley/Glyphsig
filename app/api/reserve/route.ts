import { NextRequest, NextResponse } from "next/server";
import { abandonSignup, reserve } from "@/lib/registry";
import { warnIfInsecure } from "@/lib/config";
import { deliverCode } from "@/lib/mailer";
import { bad, ipLimited, readBody, str, strArr, tooMany } from "@/lib/http";
import { failResponse } from "@/lib/errors";

/**
 * POST /api/reserve
 * { name, email, extensions?, publicKey?, keyBackup?, invite? }
 * publicKey: the client's Ed25519 public key (recommended). Without it the
 * server generates a keypair and returns the private key once; it is not stored.
 * When verification is on, the name stays "pending" until /api/reserve/confirm.
 */
export async function POST(req: NextRequest) {
  warnIfInsecure();
  if (ipLimited(req, "reserve", 10, 60 * 60_000)) return tooMany();
  const body = await readBody(req);
  if (body instanceof NextResponse) return body;
  const name = str(body, "name");
  const email = str(body, "email");
  const extensions = strArr(body, "extensions");
  if (!name || !email) return bad("name and email required");
  if (extensions === null) return bad("extensions must be an array of strings");
  for (const k of ["publicKey", "keyBackup", "invite"])
    if (body[k] !== undefined && typeof body[k] !== "string") return bad(`${k} must be a string`);

  const result = reserve({
    name: name.replace(/^@/, ""),
    email,
    extensions: extensions ?? [],
    publicKey: str(body, "publicKey"),
    keyBackup: str(body, "keyBackup"),
    invite: str(body, "invite"),
  });
  if (!result.ok) return failResponse(result);

  if (result.verificationCode) {
    try {
      await deliverCode(result.name, email.trim(), result.verificationCode, "signup");
    } catch (e) {
      console.error("[glyphsig] could not deliver signup code:", e);
      abandonSignup(result.name);
      return bad("could not send the verification email; try again later", 502);
    }
  }

  return NextResponse.json({
    holdId: result.holdId,
    status: result.status,
    name: result.name,
    grantedExtensions: result.grantedExtensions,
    needsVerification: result.needsVerification,
    ...(result.privateKeyB64
      ? {
          privateKeyB64: result.privateKeyB64,
          note: "Store privateKeyB64 now. It is shown once and the server does not keep it.",
        }
      : {}),
  });
}
