import { NextRequest, NextResponse } from "next/server";
import { linksFor, publicLink } from "@/lib/links";
import { canonicalizeUrl, LinkError } from "@/lib/link-statement";
import { ipLimited, tooMany } from "@/lib/http";

const CORS = { "Access-Control-Allow-Origin": "*" };

/**
 * GET /api/links/lookup?url=... -> who has signed statements about this exact
 * link, plus how many other signed links exist on the same host. Public and
 * CORS-open so mail filters and browser extensions can ask at click time.
 * { url, host, idn, statements: [...], vouched, sameHost }
 */
export async function GET(req: NextRequest) {
  if (ipLimited(req, "lookup", 300, 60 * 1000)) return tooMany();
  const raw = req.nextUrl.searchParams.get("url") ?? "";
  try {
    const c = canonicalizeUrl(raw);
    const { exact, sameHost } = linksFor(c.url);
    return NextResponse.json(
      {
        url: c.url,
        host: c.host,
        idn: c.idn,
        statements: exact.map(publicLink),
        vouched: exact.some((v) => v.verdict === "valid"),
        sameHost,
      },
      { headers: { ...CORS, "Cache-Control": "public, max-age=60" } },
    );
  } catch (e) {
    if (e instanceof LinkError) return NextResponse.json({ error: e.message }, { status: 400, headers: CORS });
    throw e;
  }
}
