import { NextRequest, NextResponse } from "next/server";
import { signIn, SESSION_COOKIE, SESSION_TTL_MS } from "@/lib/registry";

export async function POST(req: NextRequest) {
  let body: { name?: string; email?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  const name = (body.name ?? "").replace(/^@/, "").toLowerCase();
  const email = (body.email ?? "").trim();
  if (!name || !email)
    return NextResponse.json({ error: "name and email required" }, { status: 400 });

  const result = signIn(name, email);
  if ("error" in result)
    return NextResponse.json({ error: result.error }, { status: 401 });

  const res = NextResponse.json({
    ok: true,
    name: result.name,
    expiresAt: result.expiresAt,
  });
  res.cookies.set(SESSION_COOKIE, result.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
  return res;
}