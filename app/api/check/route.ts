import { NextRequest, NextResponse } from "next/server";
import { getName, isAvailable, NAME_RE } from "@/lib/registry";

export async function GET(req: NextRequest) {
  const name = (req.nextUrl.searchParams.get("name") ?? "").toLowerCase();
  if (!NAME_RE.test(name)) {
    return NextResponse.json({ valid: false, available: false });
  }
  const entry = getName(name);
  const available = isAvailable(name);
  return NextResponse.json({
    valid: true,
    available,
    ...(entry
      ? { heldBy: entry.klass, status: entry.status }
      : {}),
  });
}
