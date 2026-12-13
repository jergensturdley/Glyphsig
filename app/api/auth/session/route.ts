import { NextRequest, NextResponse } from "next/server";
import { signOut, SESSION_COOKIE } from "@/lib/registry";
import { clearSessionCookie, currentSession } from "@/lib/session";

/** POST signs out. */
export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token) signOut(token);
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}

/** GET returns the current session's registration info, if any. */
export async function GET(req: NextRequest) {
  const s = currentSession(req);
  if (!s) return NextResponse.json({ session: null });
  return NextResponse.json({
    session: {
      name: s.reg.name,
      klass: s.reg.klass,
      status: s.reg.status,
      publicKey: s.reg.publicKey,
      holdId: s.reg.holdId,
      grantSource: s.reg.grantSource ?? null,
      paidUntil: s.reg.paidUntil ?? null,
      hasBilling: !!s.reg.stripeCustomer,
    },
  });
}
