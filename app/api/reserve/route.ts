import { NextRequest, NextResponse } from "next/server";
import { reserve, type NameClass } from "@/lib/registry";

type ReserveBody = {
  name?: string;
  klass?: string;
  extensions?: string[];
  companySize?: string;
  email?: string;
};

export async function POST(req: NextRequest) {
  let body: ReserveBody;
  try {
    body = (await req.json()) as ReserveBody;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const result = reserve({
    name: (body.name ?? "").toLowerCase(),
    klass: (body.klass ?? "") as NameClass,
    email: body.email ?? "",
    extensions: body.extensions ?? [],
    companySize: body.companySize,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 409 });
  }

  return NextResponse.json({
    holdId: result.holdId,
    status: "held",
    name: result.name,
    grantedExtensions: result.grantedExtensions,
    total: result.total,
    privateKeyB64: result.privateKeyB64,
    note: "Store privateKeyB64 now — it is shown once and signs your files.",
  });
}
