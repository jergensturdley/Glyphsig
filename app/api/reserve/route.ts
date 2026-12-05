import { NextRequest, NextResponse } from "next/server";

const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])?$/;
const EXT_RE = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

type ReserveBody = {
  name?: string;
  klass?: string;
  extensions?: string[];
  companySize?: string;
  email?: string;
  total?: number;
};

export async function POST(req: NextRequest) {
  let body: ReserveBody;
  try {
    body = (await req.json()) as ReserveBody;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const name = (body.name ?? "").toLowerCase();
  if (!NAME_RE.test(name)) {
    return NextResponse.json({ error: "invalid name" }, { status: 400 });
  }
  if (!body.email || !EMAIL_RE.test(body.email)) {
    return NextResponse.json({ error: "invalid email" }, { status: 400 });
  }
  if (!["individual", "business", "institution"].includes(body.klass ?? "")) {
    return NextResponse.json({ error: "invalid class" }, { status: 400 });
  }
  const extensions = body.extensions ?? [];
  if (extensions.length > 10 || !extensions.every((e) => EXT_RE.test(e))) {
    return NextResponse.json({ error: "invalid extensions" }, { status: 400 });
  }

  // No database yet: mint a hold id and log the reservation.
  const holdId = `SF02-${Date.now().toString(36).toUpperCase()}`;
  console.log(
    JSON.stringify({
      event: "reservation_hold",
      holdId,
      name,
      klass: body.klass,
      extensions,
      companySize: body.companySize,
      email: body.email,
      total: body.total ?? 0,
      at: new Date().toISOString(),
    }),
  );

  return NextResponse.json({
    holdId,
    status: "held",
    note: "A hold is not a grant of ownership.",
  });
}
