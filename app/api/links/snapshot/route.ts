import { NextRequest, NextResponse } from "next/server";
import { takeSnapshot, SnapshotError } from "@/lib/snapshot";
import { LinkError } from "@/lib/link-statement";
import { bad, ipLimited, readBody, str, tooMany } from "@/lib/http";
import { crossOrigin, currentSession, notSignedIn } from "@/lib/session";

/**
 * POST /api/links/snapshot { url } (signed in) -> { url, sha256, bytes, contentType, redirected }
 * Fetches the link from the server and hashes it, so the browser can sign the hash.
 */
export async function POST(req: NextRequest) {
  if (crossOrigin(req)) return bad("cross-origin request", 403);
  const s = currentSession(req);
  if (!s) return notSignedIn();
  if (ipLimited(req, "snapshot", 30, 60 * 60 * 1000)) return tooMany();
  const body = await readBody(req);
  if (body instanceof NextResponse) return body;
  const url = str(body, "url");
  if (!url) return bad("url required");
  try {
    return NextResponse.json(await takeSnapshot(url));
  } catch (e) {
    if (e instanceof SnapshotError || e instanceof LinkError) return bad(e.message, 422);
    console.error("[glyphsig] snapshot failed:", e);
    return bad("Could not fetch that link.", 502);
  }
}
