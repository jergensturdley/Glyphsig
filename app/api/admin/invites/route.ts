import { NextRequest, NextResponse } from "next/server";
import { createInvite, listInvites, revokeInvite } from "@/lib/registry";
import { bad, readBody, requireAdmin, str } from "@/lib/http";

/** GET /api/admin/invites - all invites with their use. */
export async function GET(req: NextRequest) {
  const deny = requireAdmin(req);
  if (deny) return deny;
  return NextResponse.json({ invites: listInvites() });
}

/** POST /api/admin/invites { note?, count? } - mint invite codes (single use). */
export async function POST(req: NextRequest) {
  const deny = requireAdmin(req);
  if (deny) return deny;
  const body = await readBody(req);
  if (body instanceof NextResponse) return body;
  const count = body.count === undefined ? 1 : body.count;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 100)
    return bad("count must be an integer from 1 to 100");
  const note = str(body, "note");
  return NextResponse.json({ invites: Array.from({ length: count }, () => createInvite(note)) });
}

/** DELETE /api/admin/invites { code } - revoke an unused invite. */
export async function DELETE(req: NextRequest) {
  const deny = requireAdmin(req);
  if (deny) return deny;
  const body = await readBody(req);
  if (body instanceof NextResponse) return body;
  const code = str(body, "code");
  if (!code) return bad("code required");
  if (!revokeInvite(code)) return bad("no unused invite with that code", 404);
  return NextResponse.json({ ok: true });
}
