// Persistent registry backend for Sealpost.
// SQLite-backed: names (holds/grants), custom extensions (unique ownership),
// and Ed25519 keypairs per name for file signatures.
import Database from "better-sqlite3";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])?$/;
export const EXT_RE = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const MAX_EXTENSIONS = 10;

export type NameClass = "individual" | "business" | "institution";
export type HoldStatus = "held" | "granted" | "released";

export interface RegistryName {
  name: string;
  klass: NameClass;
  status: HoldStatus;
  email: string;
  companySize?: string;
  holdId: string;
  createdAt: string;
  grantedAt?: string;
  publicKey: string; // base64 raw Ed25519 public key (32 bytes)
}

export interface RegistryExtension {
  ext: string;
  owner: string; // @name that owns it
  price: number;
  createdAt: string;
}

const DB_PATH =
  process.env.SEALPOST_DB ?? path.join(process.cwd(), "data", "registry.db");

let db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (db) return db;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS names (
      name        TEXT PRIMARY KEY,
      klass       TEXT NOT NULL,
      status      TEXT NOT NULL DEFAULT 'held',
      email       TEXT NOT NULL,
      company_size TEXT,
      hold_id     TEXT NOT NULL,
      created_at  TEXT NOT NULL,
      granted_at  TEXT,
      public_key  TEXT NOT NULL,
      private_key_seed TEXT
    );
    CREATE TABLE IF NOT EXISTS extensions (
      ext        TEXT PRIMARY KEY,
      owner      TEXT NOT NULL REFERENCES names(name),
      price      INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ext_owner ON extensions(owner);
    CREATE TABLE IF NOT EXISTS sessions (
      token      TEXT PRIMARY KEY,
      name       TEXT NOT NULL REFERENCES names(name),
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_name ON sessions(name);
  `);
  // Migrate: add private_key_seed to existing names tables (idempotent).
  const cols = db
    .prepare("PRAGMA table_info(names)")
    .all() as { name: string }[];
  if (!cols.some((c) => c.name === "private_key_seed")) {
    db.exec("ALTER TABLE names ADD COLUMN private_key_seed TEXT");
  }
  return db;
}

export function mintHoldId(): string {
  return `SP-${Date.now().toString(36).toUpperCase()}-${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;
}

export function generateKeypair(): { publicKey: string; privateKey: string; seed: string } {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "der" },
    privateKeyEncoding: { type: "pkcs8", format: "der" },
  });
  // Store/return raw 32-byte keys base64 for compactness.
  const rawPub = publicKey.subarray(publicKey.length - 32);
  // The Ed25519 PKCS8 DER is 48 bytes: a 16-byte header followed by the
  // 32-byte seed. That seed IS the signing key clients use; the public half
  // is re-derived on import.
  const seed = privateKey.subarray(privateKey.length - 32);
  return {
    publicKey: Buffer.from(rawPub).toString("base64"),
    privateKey: Buffer.from(seed).toString("base64"),
    seed: Buffer.from(seed).toString("base64"),
  };
}

export function getName(name: string): RegistryName | undefined {
  const row = getDb()
    .prepare("SELECT * FROM names WHERE name = ?")
    .get(name) as Record<string, string> | undefined;
  if (!row) return undefined;
  return {
    name: row.name,
    klass: row.klass as NameClass,
    status: row.status as HoldStatus,
    email: row.email,
    companySize: row.company_size || undefined,
    holdId: row.hold_id,
    createdAt: row.created_at,
    grantedAt: row.granted_at || undefined,
    publicKey: row.public_key,
  };
}

export function isAvailable(name: string): boolean {
  return getName(name) === undefined;
}

export function listExtensionsFor(owner: string): RegistryExtension[] {
  return getDb()
    .prepare("SELECT * FROM extensions WHERE owner = ? ORDER BY created_at")
    .all(owner) as RegistryExtension[];
}

export function getExtension(ext: string): RegistryExtension | undefined {
  return getDb()
    .prepare("SELECT * FROM extensions WHERE ext = ?")
    .get(ext) as RegistryExtension | undefined;
}

export interface ReserveInput {
  name: string;
  klass: NameClass;
  email: string;
  extensions: string[];
  companySize?: string;
}

export interface ReserveResult {
  ok: boolean;
  error?: string;
  holdId?: string;
  name?: string;
  grantedExtensions?: string[];
  /** Shown exactly once at hold time; store it — it signs your files. */
  privateKeyB64?: string;
}

/**
 * Reserve a name (hold) plus any custom extensions in one transaction.
 * Rules mirrored from the site: one name per class slot, extensions are
 * globally unique ($100 each, max 10), business names cost $100.
 */
export function reserve(input: ReserveInput): ReserveResult {
  const d = getDb();
  const name = input.name.toLowerCase();
  if (!NAME_RE.test(name)) return { ok: false, error: "invalid name" };
  if (!EMAIL_RE.test(input.email)) return { ok: false, error: "invalid email" };
  if (!["individual", "business", "institution"].includes(input.klass))
    return { ok: false, error: "invalid class" };
  if (input.klass === "institution" && !/\.(gov|mil)$/i.test(input.email))
    return { ok: false, error: "institution requires .gov or .mil email" };
  if (input.klass === "business" && !input.companySize?.trim())
    return { ok: false, error: "business requires company size" };

  const exts = input.extensions.map((e) => e.toLowerCase());
  if (exts.length > MAX_EXTENSIONS)
    return { ok: false, error: `max ${MAX_EXTENSIONS} extensions` };
  if (new Set(exts).size !== exts.length)
    return { ok: false, error: "duplicate extensions" };
  for (const e of exts) {
    if (!EXT_RE.test(e)) return { ok: false, error: `invalid extension: ${e}` };
    if (getExtension(e)) return { ok: false, error: `.${e} is already owned` };
  }

  const tx = d.transaction((): ReserveResult => {
    if (getName(name)) return { ok: false, error: "name already held" };
    const { publicKey, privateKey, seed } = generateKeypair();
    const holdId = mintHoldId();
    const now = new Date().toISOString();
    d.prepare(
      `INSERT INTO names (name, klass, status, email, company_size, hold_id, created_at, public_key, private_key_seed)
       VALUES (?, ?, 'held', ?, ?, ?, ?, ?, ?)`,
    ).run(name, input.klass, input.email, input.companySize ?? null, holdId, now, publicKey, seed);

    const insExt = d.prepare(
      "INSERT INTO extensions (ext, owner, price, created_at) VALUES (?, ?, 0, ?)",
    );
    for (const e of exts) insExt.run(e, name, now);

    return {
      ok: true,
      holdId,
      name,
      grantedExtensions: exts,
      privateKeyB64: privateKey,
    };
  });
  return tx();
}

/** Grant ownership after verification/payment (hold -> granted). */
export function grant(name: string): { ok: boolean; error?: string } {
  const n = getName(name);
  if (!n) return { ok: false, error: "no hold for that name" };
  if (n.status === "granted") return { ok: false, error: "already granted" };
  getDb()
    .prepare("UPDATE names SET status = 'granted', granted_at = ? WHERE name = ?")
    .run(new Date().toISOString(), name);
  return { ok: true };
}

/** Release a hold (name becomes available again; extensions freed). */
export function release(name: string): { ok: boolean; error?: string } {
  const n = getName(name);
  if (!n) return { ok: false, error: "no hold for that name" };
  const tx = getDb().transaction(() => {
    getDb().prepare("DELETE FROM extensions WHERE owner = ?").run(name);
    getDb().prepare("DELETE FROM names WHERE name = ?").run(name);
  });
  tx();
  return { ok: true };
}

// ---------- signing ----------

export interface SignInput {
  name: string;
  /** hex or base64 Ed25519 private key (raw 32 bytes) */
  privateKeyB64: string;
  fileContent: Buffer | string;
  extension?: string; // e.g. "report" -> signs as report.@name
}

export interface SignatureRecord {
  signature: string; // base64 Ed25519 signature over the canonical payload
  publicKey: string;
  signer: string; // @name
  extension?: string;
  payloadSha256: string;
  createdAt: string;
}

/**
 * Canonical payload: header line + file bytes.
 * header = "sealpost/v1\n<signer>\n[.<extension>]\n<sha256-of-file-hex>\n"
 */
export function buildPayload(
  signer: string,
  fileBytes: Buffer,
  extension?: string,
): Buffer {
  const digest = crypto.createHash("sha256").update(fileBytes).digest("hex");
  const header = `sealpost/v1\n${signer}\n${extension ? `.${extension}` : ""}\n${digest}\n`;
  return Buffer.concat([Buffer.from(header), fileBytes]);
}

export function sign(input: SignInput): SignatureRecord {
  const n = getName(input.name);
  if (!n) throw new Error(`no registry entry for @${input.name}`);
  if (input.extension) {
    const ext = getExtension(input.extension);
    if (!ext || ext.owner !== n.name)
      throw new Error(`.${input.extension} is not owned by @${input.name}`);
  }
  const fileBytes =
    typeof input.fileContent === "string"
      ? Buffer.from(input.fileContent, "utf8")
      : input.fileContent;
  const payload = buildPayload(`@${n.name}`, fileBytes, input.extension);
  const privBuf = Buffer.from(input.privateKeyB64, "base64");
  if (privBuf.length !== 32) throw new Error("private key must be 32 raw bytes");
  // Enforce that the caller actually holds the registry key for @name.
  const privDerCheck = wrapEd25519Pkcs8(privBuf);
  const checkKey = crypto.createPrivateKey({
    key: privDerCheck,
    format: "der",
    type: "pkcs8",
  });
  const derivedPub = crypto
    .createPublicKey(checkKey)
    .export({ type: "spki", format: "der" })
    .subarray(-32)
    .toString("base64");
  if (derivedPub !== n.publicKey)
    throw new Error("private key does not match registry key for this name");
  const privDer = privDerCheck;
  const privateKey = crypto.createPrivateKey({
    key: privDer,
    format: "der",
    type: "pkcs8",
  });
  const signature = crypto.sign(null, payload, privateKey);
  return {
    signature: signature.toString("base64"),
    publicKey: n.publicKey,
    signer: `@${n.name}`,
    extension: input.extension,
    payloadSha256: crypto.createHash("sha256").update(fileBytes).digest("hex"),
    createdAt: new Date().toISOString(),
  };
}

export interface VerifyInput {
  signer: string; // "@name" or "name"
  fileContent: Buffer | string;
  signatureB64: string;
  extension?: string;
}

export function verify(input: VerifyInput): { ok: boolean; reason?: string } {
  const name = input.signer.replace(/^@/, "").toLowerCase();
  const n = getName(name);
  if (!n) return { ok: false, reason: "signer not in registry" };
  if (n.status !== "granted")
    return { ok: false, reason: `@${name} hold is not granted` };
  if (input.extension) {
    const ext = getExtension(input.extension);
    if (!ext || ext.owner !== name)
      return { ok: false, reason: `.${input.extension} not owned by @${name}` };
  }
  const fileBytes =
    typeof input.fileContent === "string"
      ? Buffer.from(input.fileContent, "utf8")
      : input.fileContent;
  const payload = buildPayload(`@${n.name}`, fileBytes, input.extension);
  const pubBuf = Buffer.from(n.publicKey, "base64");
  if (pubBuf.length !== 32) return { ok: false, reason: "bad registry key" };
  try {
    const publicKey = crypto.createPublicKey({
      key: wrapEd25519Spki(pubBuf),
      format: "der",
      type: "spki",
    });
    const ok = crypto.verify(null, payload, publicKey, Buffer.from(input.signatureB64, "base64"));
    return ok ? { ok: true } : { ok: false, reason: "signature mismatch" };
  } catch (e) {
    return { ok: false, reason: `verify error: ${(e as Error).message}` };
  }
}

function wrapEd25519Pkcs8(raw32: Buffer): Buffer {
  // PKCS8 v1 header for Ed25519: 302e020100300506032b657004220420 + key
  const header = Buffer.from("302e020100300506032b657004220420", "hex");
  return Buffer.concat([header, raw32]);
}

function wrapEd25519Spki(raw32: Buffer): Buffer {
  // SPKI header for Ed25519: 302a300506032b6570032100 + key
  const header = Buffer.from("302a300506032b6570032100", "hex");
  return Buffer.concat([header, raw32]);
}

// ---------- sessions / sign-in ----------

export const SESSION_COOKIE = "sealpost_session";
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export interface SessionInfo {
  token: string;
  name: string;
  expiresAt: string;
}

/**
 * Verify a registration by @name + email and mint a session token.
 * The email must match the registry entry exactly (case-insensitive).
 */
export function signIn(name: string, email: string): SessionInfo | { error: string } {
  const n = getName(name.toLowerCase());
  if (!n) return { error: "no registration for that name" };
  if (n.email.toLowerCase() !== email.trim().toLowerCase())
    return { error: "email does not match this registration" };
  const token = crypto.randomBytes(32).toString("hex");
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_MS);
  getDb()
    .prepare(
      "INSERT INTO sessions (token, name, created_at, expires_at) VALUES (?, ?, ?, ?)",
    )
    .run(token, n.name, now.toISOString(), expires.toISOString());
  return { token, name: n.name, expiresAt: expires.toISOString() };
}

/** Resolve a session token to its registration name, or undefined. */
export function getSession(name: string): RegistryName | undefined {
  const row = getDb()
    .prepare(
      "SELECT name FROM sessions WHERE token = ? AND expires_at > ?",
    )
    .get(name, new Date().toISOString()) as { name: string } | undefined;
  if (!row) return undefined;
  return getName(row.name);
}

export function getSessionByToken(token: string): RegistryName | undefined {
  const row = getDb()
    .prepare(
      "SELECT name FROM sessions WHERE token = ? AND expires_at > ?",
    )
    .get(token, new Date().toISOString()) as { name: string } | undefined;
  if (!row) return undefined;
  return getName(row.name);
}

export function signOut(token: string): void {
  getDb().prepare("DELETE FROM sessions WHERE token = ?").run(token);
}

/**
 * Rotate the signing key for a registration: generate a fresh keypair,
 * store the new public key + seed, and return the new private key.
 * Requires a valid session (the user proved control of name + email).
 * Old signatures made with the previous key stop verifying; the registry
 * always serves the current public key, so verifiers pick up the new one.
 */
export function rotateKey(name: string): { privateKey: string } | { error: string } {
  const n = getName(name);
  if (!n) return { error: "no registration for that name" };
  const { publicKey, privateKey, seed } = generateKeypair();
  getDb()
    .prepare(
      "UPDATE names SET public_key = ?, private_key_seed = ? WHERE name = ?",
    )
    .run(publicKey, seed, name);
  return { privateKey };
}

/**
 * Recover the signing key for a registration. The registry stores the
 * 32-byte Ed25519 seed (private_key_seed) alongside the public key, so the
 * signing key can be recovered for any registration created after the seed
 * column was added. Legacy rows (no seed) return undefined.
 * Returns the raw 32-byte seed base64 — the same format reserve() hands out.
 */
export function recoverPrivateKey(name: string): string | undefined {
  const n = getName(name);
  if (!n) return undefined;
  const row = getDb()
    .prepare("SELECT private_key_seed FROM names WHERE name = ?")
    .get(name) as { private_key_seed?: string } | undefined;
  if (!row?.private_key_seed) return undefined;
  const seedBuf = Buffer.from(row.private_key_seed, "base64");
  if (seedBuf.length !== 32) return undefined;
  return seedBuf.toString("base64");
}
