import { NextRequest, NextResponse } from "next/server";

const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])?$/;

// Deterministic pseudo-registry: names ending in common words are "taken"
// so the availability check is demonstrable without a database.
const TAKEN_SUFFIXES = ["admin", "root", "superfile", "test", "joe", "office", "info", "support"];

function isTaken(name: string): boolean {
  if (TAKEN_SUFFIXES.includes(name)) return true;
  // deterministic hash: sum of char codes, evens are taken (~50%)
  let sum = 0;
  for (const ch of name) sum += ch.charCodeAt(0);
  return sum % 2 === 0;
}

export async function GET(req: NextRequest) {
  const name = (req.nextUrl.searchParams.get("name") ?? "").toLowerCase();
  if (!NAME_RE.test(name)) {
    return NextResponse.json({ valid: false, available: false });
  }
  return NextResponse.json({ valid: true, available: !isTaken(name) });
}
