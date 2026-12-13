import { NextRequest, NextResponse } from "next/server";
import { getName, isAvailable, NAME_RE, RESERVED_NAMES } from "@/lib/registry";
import { ipLimited, tooMany } from "@/lib/http";

export async function GET(req: NextRequest) {
  if (ipLimited(req, "check", 120, 60_000)) return tooMany();
  const name = (req.nextUrl.searchParams.get("name") ?? "").toLowerCase().replace(/^@/, "");
  if (!NAME_RE.test(name)) return NextResponse.json({ valid: false, available: false });
  if (RESERVED_NAMES.has(name)) return NextResponse.json({ valid: true, available: false, reserved: true });
  const available = isAvailable(name);
  const entry = available ? undefined : getName(name);
  return NextResponse.json({
    valid: true,
    available,
    ...(entry ? { status: entry.status } : {}),
  });
}
