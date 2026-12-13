import { NextRequest, NextResponse } from "next/server";
import { getDb, getName, keyHistory, listExtensionsFor } from "@/lib/registry";

/**
 * GET /api/registry?name=jane - public entry: status, public key, extensions.
 * GET /api/registry           - counts by status and extensions owned.
 */
export async function GET(req: NextRequest) {
  const name = (req.nextUrl.searchParams.get("name") ?? "").toLowerCase().replace(/^@/, "");

  if (!name) {
    const db = getDb();
    const rows = db.prepare("SELECT status, COUNT(*) c FROM names GROUP BY status").all() as {
      status: string;
      c: number;
    }[];
    const extCount = (db.prepare("SELECT COUNT(*) c FROM extensions").get() as { c: number }).c;
    const summary: Record<string, number> = { pending: 0, held: 0, granted: 0 };
    for (const row of rows) summary[row.status] = row.c;
    return NextResponse.json({ names: summary, extensions: extCount });
  }

  const entry = getName(name);
  if (!entry) return NextResponse.json({ available: true, name: `@${name}` }, { status: 404 });
  if (entry.status === "pending")
    return NextResponse.json({ available: false, name: `@${entry.name}`, status: "pending" });
  return NextResponse.json({
    available: false,
    name: `@${entry.name}`,
    status: entry.status,
    publicKey: entry.publicKey,
    keyAddedAt: entry.keyAddedAt,
    // Retired keys: signatures by non-revoked ones still verify as "earlier key".
    previousKeys: keyHistory(entry.name),
    extensions: listExtensionsFor(entry.name).map((e) => e.ext),
    createdAt: entry.createdAt,
    grantedAt: entry.grantedAt ?? null,
  });
}
