// Persistent registry backend for Glyphsig.
// SQLite-backed: names (pending/held/granted), custom extensions (unique
// ownership), Ed25519 public keys, email verification codes, invites and
// sessions. Private keys are never stored in plaintext: keys are generated
// client-side, and the only key material the server may hold is an optional
// passphrase-encrypted backup it cannot read.
import "./env.ts";
import Database from "better-sqlite3";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getConfig } from "./config.ts";

// 3-30 chars, starts and ends alphanumeric, no consecutive hyphens.
export const NAME_RE = /^(?!.*--)[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;
export const EXT_RE = /^(?!.*--)[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const MAX_EXTENSIONS = 10;

/** Names nobody can register: operator, infrastructure and impersonation bait. */
export const RESERVED_NAMES = new Set([
  "admin", "administrator", "root", "system", "glyphsig", "registry", "support",
  "security", "abuse", "postmaster", "hostmaster", "webmaster", "noreply",
  "no-reply", "help", "api", "www", "mail", "official", "staff", "moderator",
]);

export const CODE_TTL_MS = 10 * 60 * 1000;
export const CODE_MAX_ATTEMPTS = 5;
export const PENDING_TTL_MS = 30 * 60 * 1000;
export const SESSION_COOKIE = "glyphsig_session";
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export type NameClass = "individual" | "business" | "institution";
/** pending = email not verified yet; held = verified, not granted; granted = owned. */
export type HoldStatus = "pending" | "held" | "granted";
export type CodePurpose = "signup" | "signin";

export interface RegistryName {
  name: string;
  klass: NameClass;
  status: HoldStatus;
  email: string;
  companySize?: string;
  holdId: string;
  createdAt: string;
  grantedAt?: string;
  emailVerifiedAt?: string;
  publicKey: string; // base64 raw Ed25519 public key (32 bytes)
  keyAddedAt: string;
  grantSource?: "admin" | "auto" | "billing" | "crypto";
  stripeCustomer?: string;
  stripeSubscription?: string;
  paidUntil?: string;
}

export interface RegistryExtension {
  ext: string;
  owner: string;
  price: number;
  createdAt: string;
}

/** Result shape for operations that can fail with a user-facing reason. */
export type Fail = { ok: false; error: string; code: "invalid" | "conflict" | "forbidden" | "not_found" };
const fail = (code: Fail["code"], error: string): Fail => ({ ok: false, code, error });

// ---------- database ----------

let db: Database.Database | null = null;

export function dbPath(): string {
  return process.env.GLYPHSIG_DB ?? path.join(process.cwd(), "data", "registry.db");
}

export function getDb(): Database.Database {
  if (db) return db;
  const p = dbPath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  db = new Database(p);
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
    CREATE TABLE IF NOT EXISTS auth_codes (
      name       TEXT NOT NULL,
      purpose    TEXT NOT NULL,
      code_hash  TEXT NOT NULL,
      attempts   INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      PRIMARY KEY (name, purpose)
    );
    CREATE TABLE IF NOT EXISTS invites (
      code       TEXT PRIMARY KEY,
      note       TEXT,
      created_at TEXT NOT NULL,
      used_by    TEXT,
      used_at    TEXT
    );
  `);
  const cols = new Set(
    (db.prepare("PRAGMA table_info(names)").all() as { name: string }[]).map((c) => c.name),
  );
  if (!cols.has("private_key_seed")) db.exec("ALTER TABLE names ADD COLUMN private_key_seed TEXT");
  if (!cols.has("email_verified_at")) db.exec("ALTER TABLE names ADD COLUMN email_verified_at TEXT");
  if (!cols.has("key_backup")) db.exec("ALTER TABLE names ADD COLUMN key_backup TEXT");
  // grant_source: admin | auto | billing | crypto. Only billing (Stripe) and crypto
  // (prepaid, expires) grants are ever revoked automatically.
  for (const c of ["grant_source", "stripe_customer", "stripe_subscription", "paid_until"])
    if (!cols.has(c)) db.exec(`ALTER TABLE names ADD COLUMN ${c} TEXT`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS billing_events (
      id          TEXT PRIMARY KEY,
      type        TEXT NOT NULL,
      received_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_names_sub ON names(stripe_subscription);
    -- Retired signing keys. Routine rotations keep verifying old signatures;
    -- revoked (compromised) keys never verify again.
    CREATE TABLE IF NOT EXISTS key_history (
      name       TEXT NOT NULL,
      public_key TEXT NOT NULL,
      added_at   TEXT NOT NULL,
      retired_at TEXT NOT NULL,
      revoked    INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (name, public_key)
    );
    -- Signed statements about URLs (see lib/link-statement.ts).
    CREATE TABLE IF NOT EXISTS link_statements (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      kind        TEXT NOT NULL,
      url         TEXT NOT NULL,
      host        TEXT NOT NULL,
      issued_at   TEXT NOT NULL,
      expires_at  TEXT,
      sha256      TEXT,
      note        TEXT,
      public_key  TEXT NOT NULL,
      signature   TEXT NOT NULL,
      revoked_at  TEXT,
      last_check_at TEXT,
      last_check  TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_links_url ON link_statements(url);
    CREATE INDEX IF NOT EXISTS idx_links_host ON link_statements(host);
    CREATE INDEX IF NOT EXISTS idx_links_name ON link_statements(name);
  `);
  if (!cols.has("key_added_at")) db.exec("ALTER TABLE names ADD COLUMN key_added_at TEXT");
  return db;
}

/** Close the handle (tests and the admin CLI). */
export function closeDb(): void {
  db?.close();
  db = null;
}

// ---------- helpers ----------

export function mintHoldId(): string {
  return `GS-${Date.now().toString(36).toUpperCase()}-${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;
}

/** Server-side keypair, used only by API clients that don't send a public key. */
export function generateKeypair(): { publicKey: string; privateKey: string } {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "der" },
    privateKeyEncoding: { type: "pkcs8", format: "der" },
  });
  // Ed25519 PKCS8 DER is a 16-byte header followed by the 32-byte seed.
  return {
    publicKey: Buffer.from(publicKey.subarray(-32)).toString("base64"),
    privateKey: Buffer.from(privateKey.subarray(-32)).toString("base64"),
  };
}

export function isValidPublicKey(b64: string): boolean {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(b64)) return false;
  try {
    crypto.createPublicKey({ key: wrapEd25519Spki(Buffer.from(b64, "base64")), format: "der", type: "spki" });
    return true;
  } catch {
    return false;
  }
}

/** Encrypted key backups are opaque to the server; only shape and size are checked. */
export function isValidKeyBackup(v: unknown): v is string {
  if (typeof v !== "string" || v.length > 2048) return false;
  try {
    const o = JSON.parse(v);
    return !!o && o.v === 1 && typeof o.salt === "string" && typeof o.iv === "string" && typeof o.ct === "string";
  } catch {
    return false;
  }
}

function rowToName(row: Record<string, string> | undefined): RegistryName | undefined {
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
    emailVerifiedAt: row.email_verified_at || undefined,
    publicKey: row.public_key,
    keyAddedAt: row.key_added_at || row.created_at,
    grantSource: (row.grant_source || undefined) as RegistryName["grantSource"],
    stripeCustomer: row.stripe_customer || undefined,
    stripeSubscription: row.stripe_subscription || undefined,
    paidUntil: row.paid_until || undefined,
  };
}

/** Drop unverified signups older than PENDING_TTL_MS so their names free up. */
export function purgeExpiredPending(): number {
  const d = getDb();
  const cutoff = new Date(Date.now() - PENDING_TTL_MS).toISOString();
  return d.transaction(() => {
    const stale = d
      .prepare("SELECT name FROM names WHERE status = 'pending' AND created_at < ?")
      .all(cutoff) as { name: string }[];
    for (const { name } of stale) deleteName(name);
    const now = new Date().toISOString();
    d.prepare("DELETE FROM auth_codes WHERE expires_at < ?").run(now);
    d.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
    return stale.length;
  })();
}

function deleteName(name: string): void {
  const d = getDb();
  d.prepare("DELETE FROM sessions WHERE name = ?").run(name);
  d.prepare("DELETE FROM auth_codes WHERE name = ?").run(name);
  d.prepare("DELETE FROM extensions WHERE owner = ?").run(name);
  // A released name must not carry its old owner's keys or statements to a new owner.
  d.prepare("DELETE FROM key_history WHERE name = ?").run(name);
  d.prepare("DELETE FROM link_statements WHERE name = ?").run(name);
  d.prepare("DELETE FROM names WHERE name = ?").run(name);
}

export function getName(name: string): RegistryName | undefined {
  expireCryptoGrants();
  return rowToName(
    getDb().prepare("SELECT * FROM names WHERE name = ?").get(name) as Record<string, string> | undefined,
  );
}

export function isAvailable(name: string): boolean {
  purgeExpiredPending();
  return !RESERVED_NAMES.has(name) && getName(name) === undefined;
}

export function listNames(status?: HoldStatus): RegistryName[] {
  const rows = (status
    ? getDb().prepare("SELECT * FROM names WHERE status = ? ORDER BY created_at").all(status)
    : getDb().prepare("SELECT * FROM names ORDER BY created_at").all()) as Record<string, string>[];
  return rows.map((r) => rowToName(r)!);
}

type ExtRow = { ext: string; owner: string; price: number; created_at: string };
const toExt = (r: ExtRow): RegistryExtension => ({ ext: r.ext, owner: r.owner, price: r.price, createdAt: r.created_at });

export function listExtensionsFor(owner: string): RegistryExtension[] {
  return (
    getDb().prepare("SELECT * FROM extensions WHERE owner = ? ORDER BY created_at").all(owner) as ExtRow[]
  ).map(toExt);
}

export function getExtension(ext: string): RegistryExtension | undefined {
  const r = getDb().prepare("SELECT * FROM extensions WHERE ext = ?").get(ext) as ExtRow | undefined;
  return r && toExt(r);
}

/** Claim another extension for an existing (verified) name. */
export function addExtension(owner: string, ext: string): { ok: true; extensions: string[] } | Fail {
  const n = getName(owner);
  if (!n || n.status === "pending") return fail("not_found", "no active registration");
  const e = ext.toLowerCase().replace(/^\./, "");
  if (!EXT_RE.test(e)) return fail("invalid", "use 1-30 lowercase letters, digits or single hyphens");
  const d = getDb();
  return d.transaction(() => {
    const owned = listExtensionsFor(owner);
    if (owned.some((x) => x.ext === e)) return { ok: true as const, extensions: owned.map((x) => x.ext) };
    if (owned.length >= MAX_EXTENSIONS) return fail("conflict", `you already have the maximum of ${MAX_EXTENSIONS}`);
    const taken = getExtension(e);
    if (taken) return fail("conflict", `${e}. is already owned by @${taken.owner}`);
    d.prepare("INSERT INTO extensions (ext, owner, price, created_at) VALUES (?, ?, 0, ?)").run(e, owner, new Date().toISOString());
    return { ok: true as const, extensions: listExtensionsFor(owner).map((x) => x.ext) };
  })();
}

/** Give an extension up. Seals made with it stop verifying, and anyone can claim it. */
export function removeExtension(owner: string, ext: string): { ok: true; extensions: string[] } | Fail {
  const e = ext.toLowerCase().replace(/^\./, "");
  const taken = getExtension(e);
  if (!taken || taken.owner !== owner) return fail("not_found", `you don't own ${e}.`);
  getDb().prepare("DELETE FROM extensions WHERE ext = ? AND owner = ?").run(e, owner);
  return { ok: true, extensions: listExtensionsFor(owner).map((x) => x.ext) };
}

// ---------- one-time codes ----------

function hashCode(name: string, purpose: CodePurpose, code: string): string {
  return crypto.createHash("sha256").update(`${name}\n${purpose}\n${code}`).digest("hex");
}

/** Mint a 6-digit code (replacing any outstanding one) and return it in plaintext. */
export function issueCode(name: string, purpose: CodePurpose): string {
  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
  const now = Date.now();
  getDb()
    .prepare(
      `INSERT INTO auth_codes (name, purpose, code_hash, attempts, created_at, expires_at)
       VALUES (?, ?, ?, 0, ?, ?)
       ON CONFLICT(name, purpose) DO UPDATE SET code_hash = excluded.code_hash,
         attempts = 0, created_at = excluded.created_at, expires_at = excluded.expires_at`,
    )
    .run(name, purpose, hashCode(name, purpose, code), new Date(now).toISOString(), new Date(now + CODE_TTL_MS).toISOString());
  return code;
}

/** Check and consume a code. Wrong guesses count; the code dies after CODE_MAX_ATTEMPTS. */
export function consumeCode(name: string, purpose: CodePurpose, code: string): boolean {
  const d = getDb();
  return d.transaction(() => {
    const row = d
      .prepare("SELECT code_hash, attempts, expires_at FROM auth_codes WHERE name = ? AND purpose = ?")
      .get(name, purpose) as { code_hash: string; attempts: number; expires_at: string } | undefined;
    if (!row) return false;
    if (row.expires_at < new Date().toISOString() || row.attempts >= CODE_MAX_ATTEMPTS) {
      d.prepare("DELETE FROM auth_codes WHERE name = ? AND purpose = ?").run(name, purpose);
      return false;
    }
    const want = Buffer.from(row.code_hash, "hex");
    const got = Buffer.from(hashCode(name, purpose, code.trim()), "hex");
    if (!crypto.timingSafeEqual(want, got)) {
      d.prepare("UPDATE auth_codes SET attempts = attempts + 1 WHERE name = ? AND purpose = ?").run(name, purpose);
      return false;
    }
    d.prepare("DELETE FROM auth_codes WHERE name = ? AND purpose = ?").run(name, purpose);
    return true;
  })();
}

// ---------- invites ----------

export function createInvite(note?: string): string {
  const code = `inv-${crypto.randomBytes(9).toString("base64url")}`;
  getDb()
    .prepare("INSERT INTO invites (code, note, created_at) VALUES (?, ?, ?)")
    .run(code, note ?? null, new Date().toISOString());
  return code;
}

export interface Invite {
  code: string;
  note: string | null;
  createdAt: string;
  usedBy: string | null;
  usedAt: string | null;
}

export function listInvites(): Invite[] {
  return (
    getDb().prepare("SELECT * FROM invites ORDER BY created_at").all() as {
      code: string; note: string | null; created_at: string; used_by: string | null; used_at: string | null;
    }[]
  ).map((r) => ({ code: r.code, note: r.note, createdAt: r.created_at, usedBy: r.used_by, usedAt: r.used_at }));
}

export function revokeInvite(code: string): boolean {
  return getDb().prepare("DELETE FROM invites WHERE code = ? AND used_by IS NULL").run(code).changes > 0;
}

// ---------- reserve / verify / grant ----------

export interface ReserveInput {
  name: string;
  klass?: NameClass;
  email: string;
  extensions: string[];
  companySize?: string;
  /** base64 raw Ed25519 public key generated by the client. */
  publicKey?: string;
  /** Optional passphrase-encrypted private key (opaque JSON string). */
  keyBackup?: string;
  invite?: string;
}

export interface ReserveOk {
  ok: true;
  holdId: string;
  name: string;
  status: HoldStatus;
  grantedExtensions: string[];
  /** Only when the server generated the keypair (no publicKey sent). Never stored. */
  privateKeyB64?: string;
  /** A signup code must be confirmed before the hold takes effect. */
  needsVerification: boolean;
  /** Plaintext signup code for the caller to deliver; never return it to the client. */
  verificationCode?: string;
}

/** Status a name gets once verified. Billing turns auto-grant off: payment grants. */
function activeStatus(): HoldStatus {
  const c = getConfig();
  return c.autoGrant && !c.billing && !c.crypto ? "granted" : "held";
}

export function reserve(input: ReserveInput): ReserveOk | Fail {
  const cfg = getConfig();
  if (cfg.registration === "closed") return fail("forbidden", "registration is closed on this instance");
  const d = getDb();
  const name = input.name.toLowerCase();
  const email = input.email.trim();
  const klass = input.klass ?? "individual";
  if (!NAME_RE.test(name)) return fail("invalid", "invalid name");
  if (RESERVED_NAMES.has(name)) return fail("conflict", "that name is reserved");
  if (!EMAIL_RE.test(email) || email.length > 254) return fail("invalid", "invalid email");
  if (!["individual", "business", "institution"].includes(klass)) return fail("invalid", "invalid class");
  if (klass === "institution" && !/\.(gov|mil)$/i.test(email))
    return fail("invalid", "institution requires .gov or .mil email");
  if (klass === "business" && !input.companySize?.trim())
    return fail("invalid", "business requires company size");
  if (input.publicKey !== undefined && !isValidPublicKey(input.publicKey))
    return fail("invalid", "publicKey must be a base64 32-byte Ed25519 public key");
  if (input.keyBackup !== undefined && !isValidKeyBackup(input.keyBackup))
    return fail("invalid", "malformed keyBackup");

  const exts = input.extensions.map((e) => e.toLowerCase());
  if (exts.length > MAX_EXTENSIONS) return fail("invalid", `max ${MAX_EXTENSIONS} extensions`);
  if (new Set(exts).size !== exts.length) return fail("invalid", "duplicate extensions");
  for (const e of exts) if (!EXT_RE.test(e)) return fail("invalid", `invalid extension: ${e}`);
  if (cfg.registration === "invite" && !input.invite) return fail("forbidden", "an invite code is required");

  purgeExpiredPending();
  const needsVerification = cfg.verify !== "off";
  const status: HoldStatus = needsVerification ? "pending" : activeStatus();

  // State-dependent checks run inside the transaction so concurrent signups
  // cannot claim the same name, extension or invite.
  const tx = d.transaction((): ReserveOk | Fail => {
    if (getName(name)) return fail("conflict", "name already held");
    for (const e of exts) if (getExtension(e)) return fail("conflict", `.${e} is already owned`);
    if (cfg.registration === "invite") {
      const used = d
        .prepare("UPDATE invites SET used_by = ?, used_at = ? WHERE code = ? AND used_by IS NULL")
        .run(name, new Date().toISOString(), input.invite);
      if (used.changes !== 1) return fail("forbidden", "invite code is invalid or already used");
    }
    let publicKey = input.publicKey;
    let privateKeyB64: string | undefined;
    if (!publicKey) ({ publicKey, privateKey: privateKeyB64 } = generateKeypair());
    const holdId = mintHoldId();
    const now = new Date().toISOString();
    d.prepare(
      `INSERT INTO names (name, klass, status, email, company_size, hold_id, created_at,
         granted_at, email_verified_at, public_key, key_backup, grant_source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
    ).run(name, klass, status, email, input.companySize ?? null, holdId, now,
      status === "granted" ? now : null, publicKey, input.keyBackup ?? null,
      status === "granted" ? "auto" : null);
    const insExt = d.prepare("INSERT INTO extensions (ext, owner, price, created_at) VALUES (?, ?, 0, ?)");
    for (const e of exts) insExt.run(e, name, now);
    return {
      ok: true,
      holdId,
      name,
      status,
      grantedExtensions: exts,
      privateKeyB64,
      needsVerification,
      verificationCode: needsVerification ? issueCode(name, "signup") : undefined,
    };
  });
  return tx();
}

function activate(name: string): HoldStatus {
  const now = new Date().toISOString();
  const status = activeStatus();
  getDb()
    .prepare(
      `UPDATE names SET status = ?, email_verified_at = ?,
         granted_at = CASE WHEN ? = 'granted' THEN ? ELSE granted_at END,
         grant_source = CASE WHEN ? = 'granted' THEN 'auto' ELSE grant_source END
       WHERE name = ?`,
    )
    .run(status, now, status, now, status, name);
  return status;
}

/** Confirm a pending signup with its emailed code; returns a session on success. */
export function confirmSignup(name: string, code: string): ({ ok: true; status: HoldStatus } & SessionInfo) | Fail {
  const n = getName(name);
  if (!n || n.status !== "pending" || !consumeCode(name, "signup", code))
    return fail("forbidden", "invalid or expired code");
  const status = activate(name);
  return { ok: true, status, ...createSession(name) };
}

/** Re-issue the signup code for a pending name (lost or expired email). */
export function resendSignupCode(name: string): { email: string; code: string } | undefined {
  const n = getName(name);
  if (!n || n.status !== "pending") return undefined;
  return { email: n.email, code: issueCode(name, "signup") };
}

/** Operator override: mark a pending signup verified without a code. */
export function adminVerify(name: string): { ok: true; status: HoldStatus } | Fail {
  const n = getName(name);
  if (!n) return fail("not_found", "no such name");
  if (n.status !== "pending") return fail("conflict", `@${name} is already ${n.status}`);
  const status = activate(name);
  getDb().prepare("DELETE FROM auth_codes WHERE name = ? AND purpose = 'signup'").run(name);
  return { ok: true, status };
}

/** Grant ownership (held -> granted). Pending names must be verified first. */
export function grant(name: string): { ok: true } | Fail {
  const n = getName(name);
  if (!n) return fail("not_found", "no hold for that name");
  if (n.status === "granted") return fail("conflict", "already granted");
  if (n.status === "pending") return fail("conflict", "email not verified yet");
  getDb()
    .prepare("UPDATE names SET status = 'granted', granted_at = ?, grant_source = 'admin' WHERE name = ?")
    .run(new Date().toISOString(), name);
  return { ok: true };
}

/** Admin: take a grant back (granted -> held). */
export function revokeGrant(name: string): { ok: true } | Fail {
  const n = getName(name);
  if (!n) return fail("not_found", "no hold for that name");
  if (n.status !== "granted") return fail("conflict", "not granted");
  getDb()
    .prepare("UPDATE names SET status = 'held', granted_at = NULL, grant_source = NULL WHERE name = ?")
    .run(name);
  return { ok: true };
}

// ---------- billing ----------

/** Subscription states that keep a paid name granted (past_due = Stripe is retrying). */
const PAID_STATES = new Set(["active", "trialing", "past_due"]);

export function billingEventSeen(id: string): boolean {
  return !!getDb().prepare("SELECT 1 FROM billing_events WHERE id = ?").get(id);
}

/** Record a processed Stripe event id (after handling, so failures get retried). */
export function recordBillingEvent(id: string, type: string): void {
  getDb()
    .prepare("INSERT OR IGNORE INTO billing_events (id, type, received_at) VALUES (?, ?, ?)")
    .run(id, type, new Date().toISOString());
}

export function findNameBySubscription(subscriptionId: string): RegistryName | undefined {
  return rowToName(
    getDb().prepare("SELECT * FROM names WHERE stripe_subscription = ?").get(subscriptionId) as
      | Record<string, string>
      | undefined,
  );
}

/**
 * Apply a subscription's state to its name. Paid states grant; anything else
 * (canceled, unpaid, incomplete_expired) returns a billing grant to held.
 * Admin grants are never revoked here.
 */
export function applySubscription(
  name: string,
  sub: { id: string; customer: string; status: string; currentPeriodEnd?: number },
): { ok: true; status: HoldStatus } | Fail {
  const n = getName(name);
  if (!n) return fail("not_found", "no such name");
  if (n.status === "pending") return fail("conflict", "email not verified yet");
  const paid = PAID_STATES.has(sub.status);
  const until = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd * 1000).toISOString() : null;
  const now = new Date().toISOString();
  const d = getDb();
  d.prepare("UPDATE names SET stripe_customer = ?, stripe_subscription = ?, paid_until = ? WHERE name = ?").run(
    sub.customer,
    sub.id,
    until,
    name,
  );
  if (paid && n.status !== "granted") {
    d.prepare("UPDATE names SET status = 'granted', granted_at = ?, grant_source = 'billing' WHERE name = ?").run(now, name);
    return { ok: true, status: "granted" };
  }
  if (!paid && n.status === "granted" && n.grantSource === "billing") {
    d.prepare("UPDATE names SET status = 'held', granted_at = NULL, grant_source = NULL WHERE name = ?").run(name);
    return { ok: true, status: "held" };
  }
  return { ok: true, status: getName(name)!.status };
}

// ---------- crypto (prepaid) ----------

const DAY_MS = 86_400_000;
let lastCryptoSweep = 0;

/**
 * Return crypto grants that lapsed more than `graceDays` ago to held.
 * Runs at most once a minute unless forced (cheap no-op UPDATE otherwise).
 */
export function expireCryptoGrants(graceDays = getConfig().crypto?.graceDays ?? 14, force = false): number {
  const now = Date.now();
  if (!force && now - lastCryptoSweep < 60_000) return 0;
  lastCryptoSweep = now;
  const cutoff = new Date(now - graceDays * DAY_MS).toISOString();
  return getDb()
    .prepare(
      `UPDATE names SET status = 'held', granted_at = NULL, grant_source = NULL
       WHERE status = 'granted' AND grant_source = 'crypto' AND paid_until IS NOT NULL AND paid_until < ?`,
    )
    .run(cutoff).changes;
}

/**
 * A settled crypto invoice: grant the name (or extend it) by `periodDays`,
 * counted from the later of now and the current paid-through date.
 * Names granted another way (admin, auto, Stripe) are left untouched.
 */
export function applyCryptoPayment(
  name: string,
  periodDays: number,
): { ok: true; status: HoldStatus; paidUntil?: string } | Fail {
  const d = getDb();
  return d.transaction(() => {
    const n = getName(name);
    if (!n) return fail("not_found", "no such name");
    if (n.status === "pending") return fail("conflict", "email not verified yet");
    if (n.status === "granted" && n.grantSource !== "crypto")
      return fail("conflict", `@${name} is already granted (${n.grantSource ?? "unknown"}); refund this payment`);
    const now = Date.now();
    const from = n.grantSource === "crypto" && n.paidUntil ? Math.max(now, Date.parse(n.paidUntil)) : now;
    const until = new Date(from + periodDays * DAY_MS).toISOString();
    d.prepare(
      `UPDATE names SET status = 'granted', grant_source = 'crypto', paid_until = ?,
         granted_at = COALESCE(CASE WHEN status = 'granted' THEN granted_at END, ?) WHERE name = ?`,
    ).run(until, new Date(now).toISOString(), name);
    return { ok: true as const, status: "granted" as HoldStatus, paidUntil: until };
  })();
}

/** Release a name: it becomes available again and its extensions are freed. */
export function release(name: string): { ok: true } | Fail {
  if (!getName(name)) return fail("not_found", "no hold for that name");
  getDb().transaction(() => deleteName(name))();
  return { ok: true };
}

/** Undo a signup whose verification email could not be sent: frees the name and its invite. */
export function abandonSignup(name: string): void {
  const d = getDb();
  d.transaction(() => {
    if (getName(name)?.status !== "pending") return;
    deleteName(name);
    d.prepare("UPDATE invites SET used_by = NULL, used_at = NULL WHERE used_by = ?").run(name);
  })();
}

// ---------- signing ----------

export interface SignInput {
  name: string;
  /** base64 Ed25519 private key (raw 32-byte seed) */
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
 * header = "glyphsig/v1\n<signer>\n[.<extension>]\n<sha256-of-file-hex>\n"
 */
export function buildPayload(signer: string, fileBytes: Buffer, extension?: string): Buffer {
  const digest = crypto.createHash("sha256").update(fileBytes).digest("hex");
  const header = `glyphsig/v1\n${signer}\n${extension ? `.${extension}` : ""}\n${digest}\n`;
  return Buffer.concat([Buffer.from(header), fileBytes]);
}

export class SignError extends Error {
  readonly code: Fail["code"];
  constructor(message: string, code: Fail["code"]) {
    super(message);
    this.code = code;
  }
}

export function sign(input: SignInput): SignatureRecord {
  const n = getName(input.name);
  if (!n || n.status === "pending") throw new SignError(`no registry entry for @${input.name}`, "not_found");
  if (input.extension) {
    const ext = getExtension(input.extension);
    if (!ext || ext.owner !== n.name)
      throw new SignError(`.${input.extension} is not owned by @${input.name}`, "forbidden");
  }
  const fileBytes =
    typeof input.fileContent === "string" ? Buffer.from(input.fileContent, "utf8") : input.fileContent;
  const privBuf = Buffer.from(input.privateKeyB64, "base64");
  if (privBuf.length !== 32) throw new SignError("private key must be 32 raw bytes", "invalid");
  const privateKey = crypto.createPrivateKey({ key: wrapEd25519Pkcs8(privBuf), format: "der", type: "pkcs8" });
  const derivedPub = crypto
    .createPublicKey(privateKey)
    .export({ type: "spki", format: "der" })
    .subarray(-32)
    .toString("base64");
  if (derivedPub !== n.publicKey)
    throw new SignError("private key does not match registry key for this name", "forbidden");
  const payload = buildPayload(`@${n.name}`, fileBytes, input.extension);
  return {
    signature: crypto.sign(null, payload, privateKey).toString("base64"),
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

export interface VerifyResult {
  ok: boolean;
  reason?: string;
  /** Which key matched: the current one, an earlier (routinely retired) one, or a revoked one. */
  key?: KeyMatch;
  /** Registry status of the signer; "held" = valid key, ownership not granted yet. */
  status?: HoldStatus;
  granted?: boolean;
  /**
   * For extension signatures: whether the signer still holds the extension.
   * The signature stays valid after an extension is given up (the signer's key
   * made it), but the label is no longer current.
   */
  extensionHeld?: boolean;
}

export function verify(input: VerifyInput): VerifyResult {
  const name = input.signer.replace(/^@/, "").toLowerCase();
  const n = getName(name);
  if (!n || n.status === "pending") return { ok: false, reason: "signer not in registry" };
  const extensionHeld = input.extension ? getExtension(input.extension)?.owner === name : undefined;
  const fileBytes =
    typeof input.fileContent === "string" ? Buffer.from(input.fileContent, "utf8") : input.fileContent;
  const payload = buildPayload(`@${n.name}`, fileBytes, input.extension);
  const key = matchKey(n, payload, input.signatureB64);
  if (!key) return { ok: false, reason: "signature mismatch", status: n.status };
  if (key.state === "revoked")
    return { ok: false, reason: `signed with a key @${n.name} revoked on ${key.retiredAt}`, status: n.status, key };
  return { ok: true, status: n.status, granted: n.status === "granted", key, ...(input.extension ? { extensionHeld } : {}) };
}

export type KeyState = "current" | "earlier" | "revoked";
export interface KeyMatch {
  state: KeyState;
  publicKey: string;
  addedAt: string;
  retiredAt?: string;
}

export interface HistoricKey {
  publicKey: string;
  addedAt: string;
  retiredAt: string;
  revoked: boolean;
}

export function keyHistory(name: string): HistoricKey[] {
  return (
    getDb()
      .prepare("SELECT public_key, added_at, retired_at, revoked FROM key_history WHERE name = ? ORDER BY retired_at DESC")
      .all(name) as { public_key: string; added_at: string; retired_at: string; revoked: number }[]
  ).map((r) => ({ publicKey: r.public_key, addedAt: r.added_at, retiredAt: r.retired_at, revoked: !!r.revoked }));
}

/** Verify a raw Ed25519 signature against a base64 public key. */
export function verifyRaw(publicKeyB64: string, payload: Buffer, signatureB64: string): boolean {
  const pubBuf = Buffer.from(publicKeyB64, "base64");
  if (pubBuf.length !== 32) return false;
  try {
    const publicKey = crypto.createPublicKey({ key: wrapEd25519Spki(pubBuf), format: "der", type: "spki" });
    return crypto.verify(null, payload, publicKey, Buffer.from(signatureB64, "base64"));
  } catch {
    return false;
  }
}

/** Which of a name's keys (current first, then retired) made this signature, if any. */
export function matchKey(n: RegistryName, payload: Buffer, signatureB64: string): KeyMatch | undefined {
  if (verifyRaw(n.publicKey, payload, signatureB64))
    return { state: "current", publicKey: n.publicKey, addedAt: n.keyAddedAt };
  for (const h of keyHistory(n.name))
    if (verifyRaw(h.publicKey, payload, signatureB64))
      return { state: h.revoked ? "revoked" : "earlier", publicKey: h.publicKey, addedAt: h.addedAt, retiredAt: h.retiredAt };
  return undefined;
}

/** State of a specific public key for a name (used when the key is known up front). */
export function keyStateOf(n: RegistryName, publicKey: string): KeyMatch | undefined {
  if (publicKey === n.publicKey) return { state: "current", publicKey, addedAt: n.keyAddedAt };
  const h = keyHistory(n.name).find((k) => k.publicKey === publicKey);
  return h ? { state: h.revoked ? "revoked" : "earlier", publicKey, addedAt: h.addedAt, retiredAt: h.retiredAt } : undefined;
}

function wrapEd25519Pkcs8(raw32: Buffer): Buffer {
  return Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), raw32]);
}

function wrapEd25519Spki(raw32: Buffer): Buffer {
  return Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw32]);
}

// ---------- sessions / sign-in ----------

export interface SessionInfo {
  token: string;
  name: string;
  expiresAt: string;
}

function createSession(name: string): SessionInfo {
  const token = crypto.randomBytes(32).toString("hex");
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_MS);
  getDb()
    .prepare("INSERT INTO sessions (token, name, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .run(token, name, now.toISOString(), expires.toISOString());
  return { token, name, expiresAt: expires.toISOString() };
}

function emailMatches(n: RegistryName, email: string): boolean {
  const a = crypto.createHash("sha256").update(n.email.trim().toLowerCase()).digest();
  const b = crypto.createHash("sha256").update(email.trim().toLowerCase()).digest();
  return crypto.timingSafeEqual(a, b);
}

export type SignInStep =
  | { kind: "code"; deliver?: { name: string; email: string; code: string } }
  | { kind: "session"; session: SessionInfo };

/**
 * Step 1 of sign-in. With verification on, a code is issued only when name and
 * email match an active registration, and the caller always gets the same
 * answer, so this does not reveal which names or emails exist.
 * With GLYPHSIG_VERIFY=off a match signs in directly.
 */
export function requestSignIn(name: string, email: string): SignInStep | Fail {
  const n = getName(name.toLowerCase());
  const match = !!n && n.status !== "pending" && emailMatches(n, email);
  if (getConfig().verify === "off") {
    if (!match) return fail("forbidden", "name and email do not match a registration");
    return { kind: "session", session: createSession(n!.name) };
  }
  if (!match) return { kind: "code" };
  return { kind: "code", deliver: { name: n!.name, email: n!.email, code: issueCode(n!.name, "signin") } };
}

/** Step 2 of sign-in: exchange the emailed code for a session. */
export function confirmSignIn(name: string, code: string): SessionInfo | Fail {
  const n = getName(name.toLowerCase());
  if (!n || !consumeCode(n.name, "signin", code)) return fail("forbidden", "invalid or expired code");
  if (!n.emailVerifiedAt)
    getDb().prepare("UPDATE names SET email_verified_at = ? WHERE name = ?").run(new Date().toISOString(), n.name);
  return createSession(n.name);
}

export function getSessionByToken(token: string): RegistryName | undefined {
  const row = getDb()
    .prepare("SELECT name FROM sessions WHERE token = ? AND expires_at > ?")
    .get(token, new Date().toISOString()) as { name: string } | undefined;
  return row ? getName(row.name) : undefined;
}

export function signOut(token: string): void {
  getDb().prepare("DELETE FROM sessions WHERE token = ?").run(token);
}

/**
 * Replace the signing key with a client-generated one. Clears any legacy
 * plaintext seed, stores the new encrypted backup (if any), and signs out
 * every other session. The old key moves to key_history: a routine rotation
 * keeps old signatures valid ("earlier key"); `compromised` revokes them.
 */
export function rotateKey(
  name: string,
  publicKey: string,
  keyBackup: string | undefined,
  keepToken: string,
  compromised = false,
): { ok: true } | Fail {
  const n = getName(name);
  if (!n) return fail("not_found", "no registration for that name");
  if (!isValidPublicKey(publicKey)) return fail("invalid", "publicKey must be a base64 32-byte Ed25519 public key");
  if (keyBackup !== undefined && !isValidKeyBackup(keyBackup)) return fail("invalid", "malformed keyBackup");
  if (publicKey === n.publicKey || keyHistory(name).some((k) => k.publicKey === publicKey))
    return fail("conflict", "that key has already been used for this name");
  const d = getDb();
  const now = new Date().toISOString();
  d.transaction(() => {
    d.prepare(
      "INSERT INTO key_history (name, public_key, added_at, retired_at, revoked) VALUES (?, ?, ?, ?, ?)",
    ).run(name, n.publicKey, n.keyAddedAt, now, compromised ? 1 : 0);
    d.prepare("UPDATE names SET public_key = ?, key_backup = ?, private_key_seed = NULL, key_added_at = ? WHERE name = ?")
      .run(publicKey, keyBackup ?? null, now, name);
    d.prepare("DELETE FROM sessions WHERE name = ? AND token != ?").run(name, keepToken);
  })();
  return { ok: true };
}

/** Store (or clear, with null) the encrypted key backup; always drops any legacy plaintext seed. */
export function setKeyBackup(name: string, keyBackup: string | null): { ok: true } | Fail {
  if (keyBackup !== null && !isValidKeyBackup(keyBackup)) return fail("invalid", "malformed keyBackup");
  getDb().prepare("UPDATE names SET key_backup = ?, private_key_seed = NULL WHERE name = ?").run(keyBackup, name);
  return { ok: true };
}

/**
 * Key material on record for a signed-in user: the encrypted backup, or, for
 * registrations made before keys moved client-side, the legacy plaintext seed
 * (the dashboard asks the user to replace it with an encrypted backup).
 */
export function getKeyMaterial(name: string): { keyBackup?: string; legacySeed?: string } {
  const row = getDb()
    .prepare("SELECT key_backup, private_key_seed FROM names WHERE name = ?")
    .get(name) as { key_backup: string | null; private_key_seed: string | null } | undefined;
  if (!row) return {};
  const seed =
    row.private_key_seed && Buffer.from(row.private_key_seed, "base64").length === 32
      ? row.private_key_seed
      : undefined;
  return { keyBackup: row.key_backup ?? undefined, legacySeed: seed };
}

/** Admin: drop every legacy plaintext seed. Returns how many rows changed. */
export function purgePlaintextSeeds(): number {
  return getDb()
    .prepare("UPDATE names SET private_key_seed = NULL WHERE private_key_seed IS NOT NULL")
    .run().changes;
}
