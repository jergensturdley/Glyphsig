import { NextRequest, NextResponse } from "next/server";
import { getExtension, getName, EXTENSION_PRICE } from "@/lib/registry";

/**
 * GET /api/extensions?ext=report
 * Look up a custom extension's owner.
 *
 * POST /api/extensions  { ext, owner }
 * Check-own: is .ext free, and is it claimable by @owner?
 * (Actual claiming happens atomically inside /api/reserve.)
 */
export async function GET(req: NextRequest) {
  const ext = (req.nextUrl.searchParams.get("ext") ?? "").toLowerCase();
  if (!ext) return NextResponse.json({ error: "missing ext" }, { status: 400 });
  const entry = getExtension(ext);
  if (!entry) {
    return NextResponse.json({ ext, available: true, price: EXTENSION_PRICE });
  }
  return NextResponse.json({
    ext,
    available: false,
    owner: `@${entry.owner}`,
    ownerStatus: getName(entry.owner)?.status ?? "held",
    since: entry.createdAt,
  });
}

export async function POST(req: NextRequest) {
  let body: { ext?: string; owner?: string };
  try {
    body = (await req.json()) as { ext?: string; owner?: string };
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const ext = (body.ext ?? "").toLowerCase();
  const owner = (body.owner ?? "").toLowerCase().replace(/^@/, "");
  if (!ext) return NextResponse.json({ error: "missing ext" }, { status: 400 });
  if (!owner) return NextResponse.json({ error: "missing owner" }, { status: 400 });

  const existing = getExtension(ext);
  if (existing) {
    return NextResponse.json(
      { error: `.${ext} is already owned by @${existing.owner}` },
      { status: 409 },
    );
  }
  const nameEntry = getName(owner);
  if (!nameEntry) {
    return NextResponse.json(
      { error: `@${owner} has no hold in the registry` },
      { status: 404 },
    );
  }
  // Claiming is done via /api/reserve to keep name+extensions atomic.
  return NextResponse.json({
    claimable: true,
    ext,
    owner: `@${owner}`,
    price: EXTENSION_PRICE,
    note: "Submit with /api/reserve to claim atomically.",
  });
}
