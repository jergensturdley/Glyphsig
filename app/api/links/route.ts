import { NextRequest, NextResponse } from "next/server";
import { createLink, listLinks, publicLink, verifyLink } from "@/lib/links";
import { cleanNote, LinkError, type LinkKind, type LinkStatement } from "@/lib/link-statement";
import { bad, ipLimited, readBody, str, tooMany } from "@/lib/http";
import { failResponse } from "@/lib/errors";
import { crossOrigin, currentSession, notSignedIn } from "@/lib/session";

/** GET /api/links (signed in) -> your signed links, newest first. */
export async function GET(req: NextRequest) {
  const s = currentSession(req);
  if (!s) return notSignedIn();
  return NextResponse.json({ links: listLinks(s.reg.name).map((l) => publicLink(verifyLink(l))) });
}

/**
 * POST /api/links { statement: { signer, kind, url, issuedAt, expiresAt?, sha256?, note? }, signature }
 * The statement is signed in the browser; the server checks it against your
 * current key and stores it. -> { id, path }
 */
export async function POST(req: NextRequest) {
  if (crossOrigin(req)) return bad("cross-origin request", 403);
  const s = currentSession(req);
  if (!s) return notSignedIn();
  if (ipLimited(req, "links", 60, 60 * 60 * 1000)) return tooMany();
  const body = await readBody(req);
  if (body instanceof NextResponse) return body;
  const st = body.statement;
  const signature = str(body, "signature");
  if (!st || typeof st !== "object" || Array.isArray(st) || !signature) return bad("statement and signature required");
  const o = st as Record<string, unknown>;
  for (const k of ["signer", "kind", "url", "issuedAt", "expiresAt", "sha256", "note"])
    if (o[k] !== undefined && o[k] !== null && typeof o[k] !== "string") return bad(`statement.${k} must be a string`);
  let note: string | undefined;
  try {
    note = cleanNote(o.note as string | undefined);
  } catch (e) {
    if (e instanceof LinkError) return bad(e.message);
    throw e;
  }
  if ((o.note ?? undefined) !== note) return bad("statement.note is not normalised");
  const statement: LinkStatement = {
    signer: String(o.signer ?? ""),
    kind: o.kind as LinkKind,
    url: String(o.url ?? ""),
    issuedAt: String(o.issuedAt ?? ""),
    expiresAt: (o.expiresAt as string | null) || undefined,
    sha256: (o.sha256 as string | null) || undefined,
    note,
  };
  const r = createLink(s.reg.name, statement, signature);
  if (!r.ok) return failResponse(r);
  return NextResponse.json({ id: r.id, path: `/v/${r.id}` }, { status: 201 });
}
