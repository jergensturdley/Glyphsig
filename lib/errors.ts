import { NextResponse } from "next/server";
import type { Fail } from "./registry.ts";

const STATUS: Record<Fail["code"], number> = { invalid: 400, forbidden: 403, not_found: 404, conflict: 409 };

export function failResponse(f: Fail): NextResponse {
  return NextResponse.json({ error: f.error }, { status: STATUS[f.code] });
}
