import { NextRequest, NextResponse } from "next/server";
import { getLink, recordCheck } from "@/lib/links";
import { takeSnapshot, SnapshotError } from "@/lib/snapshot";
import { bad, ipLimited, tooMany } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/links/:id/check -> fetch a snapshot link again and compare.
 * { outcome: "same" | "changed" | "error", sha256?, url?, message? }
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const l = getLink((await params).id);
  if (!l) return bad("no such signed link", 404);
  if (l.kind !== "snapshot") return bad("only snapshots can be re-checked", 409);
  if (ipLimited(req, "recheck", 20, 10 * 60 * 1000)) return tooMany();
  try {
    const s = await takeSnapshot(l.url);
    const outcome = s.sha256 === l.sha256 ? "same" : "changed";
    recordCheck(l.id, outcome);
    return NextResponse.json({ outcome, sha256: s.sha256, url: s.url, bytes: s.bytes });
  } catch (e) {
    recordCheck(l.id, "error");
    return NextResponse.json({
      outcome: "error",
      message: e instanceof SnapshotError ? e.message : "Could not fetch the link.",
    });
  }
}
