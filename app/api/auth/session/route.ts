import { NextRequest, NextResponse } from "next/server";
import { signOut, getSessionByToken, SESSION_COOKIE } from "@/lib/registry";

export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token) signOut(token);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}

/** GET returns the current session's registration info, if any. */
export async function GET(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.json({ session: null });
  const reg = getSessionByToken(token);
  if (!reg) return NextResponse.json({ session: null });
  return NextResponse.json({
    session: {
      name: reg.name,
      klass: reg.klass,
      status: reg.status,
      publicKey: reg.publicKey,
      holdId: reg.holdId,
    },
  });
}