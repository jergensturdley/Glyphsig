// Client-side Glyphsig signing/verification.
// Runs entirely in the browser — the private key never leaves the page.
// Canonical payload format matches lib/registry.ts (server) exactly:
//   header = "glyphsig/v1\n<signer>\n[.<extension>]\n<sha256-of-file-hex>\n"
//   payload = header + file bytes, signed with Ed25519.

export interface SignatureRecord {
  signature: string; // base64 Ed25519 signature
  publicKey: string; // base64 raw Ed25519 public key (32 bytes)
  signer: string; // @name
  extension?: string;
  payloadSha256: string; // hex sha256 of the file
  createdAt: string;
}

/** Raised when the signing key can't be used — always actionable text. */
export class SigningKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SigningKeyError";
  }
}

/**
 * Import a base64 Ed25519 signing key for WebCrypto, validating its shape so a
 * bad key yields a clear message instead of a raw engine DataError such as
 * "The key is not of the expected type" (WebKit) or "Invalid keyData" (V8).
 * The registry stores a raw 32-byte seed; WebCrypto needs the PKCS#8 wrapper.
 */
export async function importSigningKey(privateKeyB64: string): Promise<CryptoKey> {
  if (!privateKeyB64 || typeof privateKeyB64 !== "string") {
    throw new SigningKeyError("No signing key was provided.");
  }
  let raw: Uint8Array;
  try {
    raw = b64ToBytes(privateKeyB64.trim());
  } catch {
    throw new SigningKeyError(
      "The signing key is not valid base64. Paste the base64 key issued at signup.",
    );
  }
  if (raw.length !== 32) {
    throw new SigningKeyError(
      `The signing key is ${raw.length} bytes, but an Ed25519 seed must be 32 bytes. ` +
        "It may be from an older version or a different key — check the key you pasted.",
    );
  }
  try {
    return await crypto.subtle.importKey(
      "pkcs8",
      pkcs8Der(raw) as BufferSource,
      { name: "Ed25519", namedCurve: "Ed25519" },
      false,
      ["sign"],
    );
  } catch {
    throw new SigningKeyError(
      "The browser rejected this key as an Ed25519 private key. It must be the " +
        "32-byte base64 seed issued at signup — not a public key, not a full " +
        "DER/PEM export, and not a hex string.",
    );
  }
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

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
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
  // Validate the key shape first (throws SigningKeyError with clear text).
  await importSigningKey(privateKeyB64);
  const raw = b64ToBytes(privateKeyB64.trim());
  // Re-import as extractable and read the public half from the JWK "x"
  // member. (Exporting "spki" from a private key is an InvalidAccessError in
  // spec-compliant WebCrypto implementations.)
  const extractableKey = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8Der(raw) as BufferSource,
    { name: "Ed25519", namedCurve: "Ed25519" },
    true,
    ["sign"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", extractableKey);
  if (!jwk.x) throw new SigningKeyError("Could not derive the public key from this signing key.");
  const b64 = jwk.x.replace(/-/g, "+").replace(/_/g, "/");
  return b64 + "=".repeat((4 - (b64.length % 4)) % 4);
}

/** Build the canonical payload (header + file bytes). */
export async function buildPayload(
  signer: string,
  fileBytes: Uint8Array,
  extension?: string,
): Promise<Uint8Array> {
  const digest = await sha256Hex(fileBytes);
  const header = `glyphsig/v1\n${signer}\n${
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
  const key = await importSigningKey(privateKeyB64);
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

/** Sign UTF-8 text (a link statement) with a base64 Ed25519 private key. */
export async function signText(privateKeyB64: string, text: string): Promise<string> {
  const key = await importSigningKey(privateKeyB64);
  const sig = await crypto.subtle.sign("Ed25519", key, new TextEncoder().encode(text) as BufferSource);
  return bytesToB64(new Uint8Array(sig));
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

/**
 * Generate an Ed25519 keypair in the browser. Returns raw base64 keys in the
 * same format the registry and CLI use (32-byte seed, 32-byte public key).
 */
export async function generateKeypair(): Promise<{ privateKeyB64: string; publicKeyB64: string }> {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return {
    privateKeyB64: bytesToB64(pkcs8.subarray(pkcs8.length - 32)),
    publicKeyB64: bytesToB64(raw),
  };
}

// ---- passphrase-encrypted key backup ----
// PBKDF2-SHA256 (600k iterations) -> AES-256-GCM. The server stores the JSON
// blob and cannot decrypt it. Its strength is the passphrase's strength.

const KDF_ITERATIONS = 600_000;
export const MIN_PASSPHRASE = 10;

async function backupKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase) as BufferSource,
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptKeyBackup(privateKeyB64: string, passphrase: string): Promise<string> {
  if (passphrase.length < MIN_PASSPHRASE)
    throw new Error(`Passphrase must be at least ${MIN_PASSPHRASE} characters.`);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await backupKey(passphrase, salt, KDF_ITERATIONS);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    b64ToBytes(privateKeyB64) as BufferSource,
  );
  return JSON.stringify({
    v: 1,
    kdf: "pbkdf2-sha256",
    iter: KDF_ITERATIONS,
    salt: bytesToB64(salt),
    iv: bytesToB64(iv),
    ct: bytesToB64(new Uint8Array(ct)),
  });
}

export async function decryptKeyBackup(blob: string, passphrase: string): Promise<string> {
  const o = JSON.parse(blob) as { v: number; iter?: number; salt: string; iv: string; ct: string };
  if (o.v !== 1) throw new Error("Unsupported key backup version.");
  // Clamp so a tampered blob can neither weaken the KDF nor hang the tab.
  const iter = Math.min(Math.max(o.iter ?? KDF_ITERATIONS, 100_000), 5_000_000);
  const key = await backupKey(passphrase, b64ToBytes(o.salt), iter);
  try {
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64ToBytes(o.iv) as BufferSource },
      key,
      b64ToBytes(o.ct) as BufferSource,
    );
    return bytesToB64(new Uint8Array(pt));
  } catch {
    throw new Error("Wrong passphrase.");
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