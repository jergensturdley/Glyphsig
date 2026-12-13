import { NextRequest, NextResponse } from "next/server";
import { sign, SignError, verify } from "@/lib/registry";
import { bad, readBody, str, type Body } from "@/lib/http";

const MAX_CONTENT_BYTES = 10 * 1024 * 1024;

function content(body: Body): Buffer | NextResponse {
  const b64 = body.contentB64;
  const text = body.content;
  if (b64 !== undefined && typeof b64 !== "string") return bad("contentB64 must be a string");
  if (text !== undefined && typeof text !== "string") return bad("content must be a string");
  if (typeof b64 === "string" && !/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) return bad("contentB64 is not valid base64");
  const buf = typeof b64 === "string" ? Buffer.from(b64, "base64") : Buffer.from(text ?? "", "utf8");
  if (buf.length > MAX_CONTENT_BYTES) return bad("content too large; sign locally with the dashboard or CLI", 413);
  return buf;
}

function extension(body: Body): string | undefined | NextResponse {
  const e = body.extension;
  if (e === undefined || e === null || e === "") return undefined;
  if (typeof e !== "string") return bad("extension must be a string");
  return e.toLowerCase().replace(/^\./, "");
}

/**
 * POST /api/sign { name, privateKeyB64, content | contentB64, extension? }
 * Server-side signing for scripts. The key crosses the network; prefer the
 * dashboard or client/glyphsig.js, which sign locally.
 */
export async function POST(req: NextRequest) {
  const body = await readBody(req);
  if (body instanceof NextResponse) return body;
  const name = str(body, "name")?.toLowerCase().replace(/^@/, "");
  const privateKeyB64 = str(body, "privateKeyB64");
  if (!name || !privateKeyB64) return bad("name and privateKeyB64 required");
  const fileContent = content(body);
  if (fileContent instanceof NextResponse) return fileContent;
  const ext = extension(body);
  if (ext instanceof NextResponse) return ext;
  try {
    return NextResponse.json(sign({ name, privateKeyB64, fileContent, extension: ext }));
  } catch (e) {
    if (e instanceof SignError) {
      const status = { invalid: 400, forbidden: 403, not_found: 404, conflict: 409 }[e.code];
      return bad(e.message, status);
    }
    return bad("could not sign with that key", 400);
  }
}

/**
 * PUT /api/sign { signer, content | contentB64, signatureB64, extension? }
 * Verifies against the registry's current public key for @signer.
 * ok=true means the signature is valid; `granted` says whether the name's
 * ownership has been granted (a hold is not ownership).
 */
export async function PUT(req: NextRequest) {
  const body = await readBody(req);
  if (body instanceof NextResponse) return body;
  const signer = str(body, "signer");
  const signatureB64 = str(body, "signatureB64");
  if (!signer || !signatureB64) return bad("signer and signatureB64 required");
  const fileContent = content(body);
  if (fileContent instanceof NextResponse) return fileContent;
  const ext = extension(body);
  if (ext instanceof NextResponse) return ext;
  const result = verify({ signer, fileContent, signatureB64, extension: ext });
  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}
