import { NextRequest, NextResponse } from "next/server";
import { requestSignIn } from "@/lib/registry";
import { warnIfInsecure } from "@/lib/config";
import { deliverCode } from "@/lib/mailer";
import { bad, ipLimited, rateLimited, readBody, str, tooMany } from "@/lib/http";
import { failResponse } from "@/lib/errors";
import { setSessionCookie } from "@/lib/session";

/**
 * POST /api/auth { name, email }
 * Verification on: emails a sign-in code if name + email match, and always
 * answers { ok, codeSent: true } so it can't be used to probe registrations.
 * SEALPOST_VERIFY=off: a match signs in directly.
 */
export async function POST(req: NextRequest) {
  warnIfInsecure();
  const body = await readBody(req);
  if (body instanceof NextResponse) return body;
  const name = str(body, "name")?.replace(/^@/, "").toLowerCase();
  const email = str(body, "email")?.trim();
  if (!name || !email) return bad("name and email required");
  if (ipLimited(req, "auth", 10, 15 * 60_000) || rateLimited(`auth:n:${name}`, 5, 15 * 60_000))
    return tooMany();

  const step = requestSignIn(name, email);
  if ("ok" in step) return failResponse(step);
  if (step.kind === "session") {
    const res = NextResponse.json({ ok: true, name: step.session.name, expiresAt: step.session.expiresAt });
    setSessionCookie(req, res, step.session.token);
    return res;
  }
  if (step.deliver) {
    try {
      await deliverCode(step.deliver.name, step.deliver.email, step.deliver.code, "signin");
    } catch (e) {
      console.error("[sealpost] could not deliver sign-in code:", e);
    }
  }
  return NextResponse.json({
    ok: true,
    codeSent: true,
    note: "If that name and email match a registration, a code is on its way.",
  });
}
