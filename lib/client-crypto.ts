// Client-side Sealpost signing/verification.
// Runs entirely in the browser — the private key never leaves the page.
// Canonical payload format matches lib/registry.ts (server) exactly:
//   header = "sealpost/v1\n<signer>\n[.<extension>]\n<sha256-of-file-hex>\n"
//   payload = header + file bytes, signed with Ed25519.

export interface SignatureRecord {
  signature: string; // base64 Ed25519 signature
  publicKey: string; // base64 raw Ed25519 public key (32 bytes)
  signer: string; // @name
  extension?: string;
  payloadSha256: string; // hex sha256 of the file
  createdAt: string;
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Wrap raw 32-byte Ed25519 key into PKCS8 DER for WebCrypto. */
function pkcs8Der(raw32: Uint8Array): Uint8Array {
  // PKCS8 v1 Ed25519 header: 302e020100300506032b657004220420
  const h = new Uint8Array([
    0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70,
    0x04, 0x22, 0x04, 0x20,
  ]);
  const out = new Uint8Array(h.length + raw32.length);
  out.set(h, 0);
  out.set(raw32, h.length);
  return out;
}

function spkiDer(raw32: Uint8Array): Uint8Array {
  // SPKI header for Ed25519: 302a300506032b6570032100
  const h = new Uint8Array([
    0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
  ]);
  const out = new Uint8Array(h.length + raw32.length);
  out.set(h, 0);
  out.set(raw32, h.length);
  return out;
}

/** Derive the raw 32-byte public key from a base64 private key. */
export async function publicKeyFromPrivate(
  privateKeyB64: string,
): Promise<string> {
  const raw = b64ToBytes(privateKeyB64);
  if (raw.length !== 32) throw new Error("private key must be 32 raw bytes");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8Der(raw) as BufferSource,
    { name: "Ed25519", namedCurve: "Ed25519" },
    true,
    ["sign"],
  );
  const spki = await crypto.subtle.exportKey("spki", key);
  const der = new Uint8Array(spki);
  return bytesToB64(der.subarray(der.length - 32));
}

/** Build the canonical payload (header + file bytes). */
export async function buildPayload(
  signer: string,
  fileBytes: Uint8Array,
  extension?: string,
): Promise<Uint8Array> {
  const digest = await sha256Hex(fileBytes);
  const header = `sealpost/v1\n${signer}\n${
    extension ? `.${extension}` : ""
  }\n${digest}\n`;
  const headerBytes = new TextEncoder().encode(header);
  const out = new Uint8Array(headerBytes.length + fileBytes.length);
  out.set(headerBytes, 0);
  out.set(fileBytes, headerBytes.length);
  return out;
}

/** Sign file bytes with a base64 Ed25519 private key. Returns the record. */
export async function signFile(
  signer: string,
  privateKeyB64: string,
  fileBytes: Uint8Array,
  extension?: string,
): Promise<SignatureRecord> {
  const name = signer.replace(/^@/, "").toLowerCase();
  const raw = b64ToBytes(privateKeyB64);
  if (raw.length !== 32) throw new Error("private key must be 32 raw bytes");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8Der(raw) as BufferSource,
    { name: "Ed25519", namedCurve: "Ed25519" },
    false,
    ["sign"],
  );
  const payload = await buildPayload(`@${name}`, fileBytes, extension);
  const sig = await crypto.subtle.sign(
    "Ed25519",
    key,
    payload as BufferSource,
  );
  // Derive public key for the record.
  const pubKey = await publicKeyFromPrivate(privateKeyB64);
  return {
    signature: bytesToB64(new Uint8Array(sig)),
    publicKey: pubKey,
    signer: `@${name}`,
    extension: extension || undefined,
    payloadSha256: await sha256Hex(fileBytes),
    createdAt: new Date().toISOString(),
  };
}

/** Verify a signature against a base64 public key. Offline, no server. */
export async function verifyFile(
  signer: string,
  publicKeyB64: string,
  fileBytes: Uint8Array,
  signatureB64: string,
  extension?: string,
): Promise<{ ok: boolean; reason?: string }> {
  const name = signer.replace(/^@/, "").toLowerCase();
  let pubRaw: Uint8Array;
  try {
    pubRaw = b64ToBytes(publicKeyB64);
  } catch {
    return { ok: false, reason: "invalid public key encoding" };
  }
  if (pubRaw.length !== 32) return { ok: false, reason: "bad registry key" };
  try {
    const key = await crypto.subtle.importKey(
      "spki",
      spkiDer(pubRaw) as BufferSource,
      { name: "Ed25519", namedCurve: "Ed25519" },
      false,
      ["verify"],
    );
    const payload = await buildPayload(`@${name}`, fileBytes, extension);
    const ok = await crypto.subtle.verify(
      "Ed25519",
      key,
      b64ToBytes(signatureB64) as BufferSource,
      payload as BufferSource,
    );
    return ok ? { ok: true } : { ok: false, reason: "signature mismatch" };
  } catch (e) {
    return { ok: false, reason: `verify error: ${(e as Error).message}` };
  }
}

/** Read a File into bytes. */
export async function fileToBytes(file: File): Promise<Uint8Array> {
  const buf = await file.arrayBuffer();
  return new Uint8Array(buf);
}

/** Build the .seal sidecar text for a record. */
export function sidecarText(record: SignatureRecord): string {
  return JSON.stringify(record, null, 2) + "\n";
}