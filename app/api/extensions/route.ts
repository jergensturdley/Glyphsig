import { NextRequest, NextResponse } from "next/server";
import { EXT_RE, getExtension, getName } from "@/lib/registry";
import { bad, readBody, str } from "@/lib/http";

/**
 * GET /api/extensions?ext=report - who owns .report.
 * POST /api/extensions { ext, owner } - is .ext free for @owner?
 * (Claiming happens atomically inside /api/reserve.)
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
