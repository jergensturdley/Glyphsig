import { NextRequest, NextResponse } from "next/server";
import {
  getName,
  listExtensionsFor,
  getDb,
} from "@/lib/registry";

/**
 * GET /api/registry?name=jane
 * Public registry lookup: hold status, owned extensions, public key.
 *
 * GET /api/registry (no name)
 * Summary stats: held names, granted names, extensions registered.
 */
export async function GET(req: NextRequest) {
  const name = (req.nextUrl.searchParams.get("name") ?? "")
    .toLowerCase()
    .replace(/^@/, "");

  if (!name) {
    const db = getDb();
    const names = db.prepare("SELECT status, COUNT(*) c FROM names GROUP BY status").all() as {
      status: string;
      c: number;
    }[];
    const extCount = (db.prepare("SELECT COUNT(*) c FROM extensions").get() as { c: number }).c;
    const summary: Record<string, number> = { held: 0, granted: 0, released: 0 };
    for (const row of names) summary[row.status] = row.c;
    return NextResponse.json({
      names: summary,
      extensions: extCount,
    });
  }

  const entry = getName(name);
  if (!entry) {
    return NextResponse.json({ available: true, name: `@${name}` }, { status: 404 });
  }
  return NextResponse.json({
    available: false,
    name: `@${entry.name}`,
    status: entry.status,
    publicKey: entry.publicKey,
    extensions: listExtensionsFor(entry.name).map((e) => e.ext),
    createdAt: entry.createdAt,
    grantedAt: entry.grantedAt ?? null,
  });
}
