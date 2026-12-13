import { NextRequest, NextResponse } from "next/server";
import { confirmSignup } from "@/lib/registry";
import { bad, ipLimited, readBody, str, tooMany } from "@/lib/http";
import { failResponse } from "@/lib/errors";
import { setSessionCookie } from "@/lib/session";

/** POST /api/reserve/confirm { name, code } -> activates the hold and signs in. */
export async function POST(req: NextRequest) {
  if (ipLimited(req, "confirm", 20, 15 * 60_000)) return tooMany();
  const body = await readBody(req);
  if (body instanceof NextResponse) return body;
  const name = str(body, "name")?.replace(/^@/, "").toLowerCase();
  const code = str(body, "code");
  if (!name || !code) return bad("name and code required");
  const result = confirmSignup(name, code);
  if (!result.ok) return failResponse(result);
  const res = NextResponse.json({ ok: true, name: result.name, status: result.status, expiresAt: result.expiresAt });
  setSessionCookie(req, res, result.token);
  return res;
}
