import { connection, NextResponse } from "next/server";
import { publicConfig } from "@/lib/config";

/** Instance settings the UI needs: verification mode and registration policy. */
export async function GET() {
  await connection(); // read env per request, not at build time
  return NextResponse.json(publicConfig());
}
