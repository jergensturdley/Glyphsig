import { NextRequest, NextResponse } from "next/server";
import { addExtension, EXT_RE, getExtension, getName, removeExtension } from "@/lib/registry";
import { bad, ipLimited, readBody, str, tooMany } from "@/lib/http";
import { failResponse } from "@/lib/errors";
import { crossOrigin, currentSession, notSignedIn } from "@/lib/session";

/**
 * GET /api/extensions?ext=report - who owns .report.
 * POST /api/extensions { ext, owner } - is .ext free for @owner?
 * PUT /api/extensions { ext } (signed in) - claim .ext for your name.
 * DELETE /api/extensions?ext=report (signed in) - give it up.
 * (At signup, extensions are claimed atomically inside /api/reserve.)
 */
export async function GET(req: NextRequest) {
  const ext = (req.nextUrl.searchParams.get("ext") ?? "").toLowerCase().replace(/^\./, "");
  if (!ext) return bad("missing ext");
  if (!EXT_RE.test(ext)) return bad("invalid extension");
  const entry = getExtension(ext);
  if (!entry) return NextResponse.json({ ext, available: true });
  return NextResponse.json({
    ext,
    available: false,
    owner: `@${entry.owner}`,
    ownerStatus: getName(entry.owner)?.status ?? "held",
    since: entry.createdAt,
  });
}

export async function POST(req: NextRequest) {
  const body = await readBody(req);
  if (body instanceof NextResponse) return body;
  const ext = (str(body, "ext") ?? "").toLowerCase().replace(/^\./, "");
  const owner = (str(body, "owner") ?? "").toLowerCase().replace(/^@/, "");
  if (!ext || !EXT_RE.test(ext)) return bad("missing or invalid ext");
  if (!owner) return bad("missing owner");
  const existing = getExtension(ext);
  if (existing) return bad(`.${ext} is already owned by @${existing.owner}`, 409);
  if (!getName(owner)) return bad(`@${owner} has no hold in the registry`, 404);
  return NextResponse.json({
    claimable: true,
    ext,
    owner: `@${owner}`,
    note: "Submit with /api/reserve to claim atomically.",
  });
}

export async function PUT(req: NextRequest) {
  if (crossOrigin(req)) return bad("cross-origin request", 403);
  const s = currentSession(req);
  if (!s) return notSignedIn();
  if (ipLimited(req, "ext", 30, 60 * 60 * 1000)) return tooMany();
  const body = await readBody(req);
  if (body instanceof NextResponse) return body;
  const r = addExtension(s.reg.name, str(body, "ext") ?? "");
  if (!r.ok) return failResponse(r);
  return NextResponse.json({ extensions: r.extensions });
}

export async function DELETE(req: NextRequest) {
  if (crossOrigin(req)) return bad("cross-origin request", 403);
  const s = currentSession(req);
  if (!s) return notSignedIn();
  const r = removeExtension(s.reg.name, req.nextUrl.searchParams.get("ext") ?? "");
  if (!r.ok) return failResponse(r);
  return NextResponse.json({ extensions: r.extensions });
}
