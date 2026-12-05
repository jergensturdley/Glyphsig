import { NextRequest, NextResponse } from "next/server";
import { sign, verify, type VerifyInput } from "@/lib/registry";

/**
 * POST /api/sign
 * { name, privateKeyB64, content (text) | contentB64, extension? }
 * Signs file content with the registry key for @name.
 * Returns the SignatureRecord (signature, signer, extension, sha256).
 */
export async function POST(req: NextRequest) {
  let body: {
    name?: string;
    privateKeyB64?: string;
    content?: string;
    contentB64?: string;
    extension?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const name = (body.name ?? "").toLowerCase().replace(/^@/, "");
  if (!name || !body.privateKeyB64) {
    return NextResponse.json(
      { error: "name and privateKeyB64 required" },
      { status: 400 },
    );
  }
  let fileContent: Buffer;
  try {
    fileContent = body.contentB64
      ? Buffer.from(body.contentB64, "base64")
      : Buffer.from(body.content ?? "", "utf8");
  } catch {
    return NextResponse.json({ error: "invalid content" }, { status: 400 });
  }
  try {
    const record = sign({
      name,
      privateKeyB64: body.privateKeyB64,
      fileContent,
      extension: body.extension?.toLowerCase(),
    });
    return NextResponse.json(record);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 409 });
  }
}

/**
 * POST /api/verify
 * { signer, content | contentB64, signatureB64, extension? }
 * Verifies against the registry public key for @signer.
 */
export async function PUT(req: NextRequest) {
  return handleVerify(req);
}

export async function GET(req: NextRequest) {
  return handleVerify(req);
}

async function handleVerify(req: NextRequest) {
  let body: VerifyInput & { contentB64?: string; content?: string };
  try {
    body = (await req.json()) as VerifyInput & { contentB64?: string; content?: string };
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  if (!body.signer || !body.signatureB64) {
    return NextResponse.json(
      { error: "signer and signatureB64 required" },
      { status: 400 },
    );
  }
  let fileContent: Buffer;
  try {
    fileContent = body.contentB64
      ? Buffer.from(body.contentB64, "base64")
      : Buffer.from(body.content ?? "", "utf8");
  } catch {
    return NextResponse.json({ error: "invalid content" }, { status: 400 });
  }
  const result = verify({
    signer: body.signer,
    fileContent,
    signatureB64: body.signatureB64,
    extension: body.extension?.toLowerCase(),
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}
