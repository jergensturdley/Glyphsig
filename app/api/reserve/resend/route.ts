import { NextRequest, NextResponse } from "next/server";
import { resendSignupCode } from "@/lib/registry";
import { deliverCode } from "@/lib/mailer";
import { bad, ipLimited, rateLimited, readBody, str, tooMany } from "@/lib/http";

/** POST /api/reserve/resend { name } -> new signup code for a pending name. Always 200. */
export async function POST(req: NextRequest) {
  const body = await readBody(req);
  if (body instanceof NextResponse) return body;
  const name = str(body, "name")?.replace(/^@/, "").toLowerCase();
  if (!name) return bad("name required");
  if (ipLimited(req, "resend", 10, 60 * 60_000) || rateLimited(`resend:n:${name}`, 3, 15 * 60_000))
    return tooMany();
  const r = resendSignupCode(name);
  if (r) {
    try {
      await deliverCode(name, r.email, r.code, "signup");
    } catch (e) {
      console.error("[sealpost] could not deliver signup code:", e);
    }
  }
  return NextResponse.json({ ok: true });
}
