import { NextRequest, NextResponse } from "next/server";
import { getLink, publicLink, revokeLink, verifyLink } from "@/lib/links";
import { bad } from "@/lib/http";
import { failResponse } from "@/lib/errors";
import { crossOrigin, currentSession, notSignedIn } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/links/:id -> the statement, its signature and a fresh verdict. Public. */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const l = getLink((await params).id);
  if (!l) return bad("no such signed link", 404);
  return NextResponse.json(publicLink(verifyLink(l)), { headers: { "Access-Control-Allow-Origin": "*" } });
}

/** DELETE /api/links/:id (the signer) -> withdraws the statement. */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  if (crossOrigin(req)) return bad("cross-origin request", 403);
  const s = currentSession(req);
  if (!s) return notSignedIn();
  const r = revokeLink((await params).id, s.reg.name);
  if (!r.ok) return failResponse(r);
  return NextResponse.json({ ok: true });
}
