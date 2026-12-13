// Storage and verification of signed link statements.
import crypto from "node:crypto";
import { getDb, getName, keyStateOf, verifyRaw, type HoldStatus, type KeyState } from "./registry.ts";
import { canonicalizeUrl, checkStatement, statementText, type LinkKind, type LinkStatement } from "./link-statement.ts";

type Fail = { ok: false; error: string; code: "invalid" | "conflict" | "forbidden" | "not_found" };
const fail = (code: Fail["code"], error: string): Fail => ({ ok: false, code, error });

/** How far a statement's issuedAt may be from the server clock when submitted. */
const CLOCK_SKEW_MS = 10 * 60 * 1000;
export const MAX_LINKS_PER_NAME = 500;

export interface StoredLink extends LinkStatement {
  id: string;
  name: string;
  host: string;
  publicKey: string;
  signature: string;
  revokedAt?: string;
  lastCheckAt?: string;
  lastCheck?: "same" | "changed" | "error";
}

export type LinkVerdict =
  | "valid" // signature good, key current or routinely retired, not revoked, not expired
  | "revoked" // the signer withdrew it
  | "expired"
  | "key-revoked" // signed with a key reported compromised
  | "bad-signature"
  | "signer-gone"; // name released or never existed

export interface VerifiedLink {
  statement: StoredLink;
  verdict: LinkVerdict;
  key?: KeyState;
  signerStatus?: HoldStatus;
  granted: boolean;
}

function newId(): string {
  // 12 chars of Crockford-ish base32: short enough to share, ~60 bits.
  const alphabet = "0123456789abcdefghjkmnpqrstvwxyz";
  return [...crypto.randomBytes(12)].map((b) => alphabet[b & 31]).join("");
}

function rowToLink(r: Record<string, string | null>): StoredLink {
  return {
    id: r.id!,
    name: r.name!,
    signer: `@${r.name}`,
    kind: r.kind as LinkKind,
    url: r.url!,
    host: r.host!,
    issuedAt: r.issued_at!,
    expiresAt: r.expires_at ?? undefined,
    sha256: r.sha256 ?? undefined,
    note: r.note ?? undefined,
    publicKey: r.public_key!,
    signature: r.signature!,
    revokedAt: r.revoked_at ?? undefined,
    lastCheckAt: r.last_check_at ?? undefined,
    lastCheck: (r.last_check ?? undefined) as StoredLink["lastCheck"],
  };
}

/** Accept a statement signed in the browser by `name`'s current key. */
export function createLink(name: string, s: LinkStatement, signatureB64: string): { ok: true; id: string } | Fail {
  const n = getName(name);
  if (!n || n.status === "pending") return fail("not_found", "no active registration");
  if (s.signer !== `@${n.name}`) return fail("forbidden", "the statement names a different signer");
  const problem = checkStatement(s);
  if (problem) return fail("invalid", problem);
  if (Math.abs(Date.parse(s.issuedAt) - Date.now()) > CLOCK_SKEW_MS)
    return fail("invalid", "issuedAt is too far from now; check this device's clock");
  if (!verifyRaw(n.publicKey, Buffer.from(statementText(s)), signatureB64))
    return fail("forbidden", "signature does not match your current key");
  const d = getDb();
  const count = (d.prepare("SELECT COUNT(*) c FROM link_statements WHERE name = ? AND revoked_at IS NULL").get(n.name) as { c: number }).c;
  if (count >= MAX_LINKS_PER_NAME) return fail("conflict", `limit of ${MAX_LINKS_PER_NAME} active signed links reached`);
  const id = newId();
  d.prepare(
    `INSERT INTO link_statements (id, name, kind, url, host, issued_at, expires_at, sha256, note, public_key, signature)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, n.name, s.kind, s.url, canonicalizeUrl(s.url).host, s.issuedAt, s.expiresAt ?? null, s.sha256 ?? null,
    s.note ?? null, n.publicKey, signatureB64);
  return { ok: true, id };
}

export function getLink(id: string): StoredLink | undefined {
  if (!/^[0-9a-z]{12}$/.test(id)) return undefined;
  const r = getDb().prepare("SELECT * FROM link_statements WHERE id = ?").get(id) as Record<string, string | null> | undefined;
  return r ? rowToLink(r) : undefined;
}

export function listLinks(name: string): StoredLink[] {
  return (getDb().prepare("SELECT * FROM link_statements WHERE name = ? ORDER BY issued_at DESC").all(name) as Record<string, string | null>[]).map(rowToLink);
}

export function revokeLink(id: string, name: string): { ok: true } | Fail {
  const l = getLink(id);
  if (!l || l.name !== name) return fail("not_found", "no such signed link");
  if (l.revokedAt) return { ok: true };
  getDb().prepare("UPDATE link_statements SET revoked_at = ? WHERE id = ?").run(new Date().toISOString(), id);
  return { ok: true };
}

export function recordCheck(id: string, outcome: "same" | "changed" | "error"): void {
  getDb().prepare("UPDATE link_statements SET last_check_at = ?, last_check = ? WHERE id = ?").run(new Date().toISOString(), outcome, id);
}

/** Re-verify a stored statement from scratch against the registry's keys. */
export function verifyLink(l: StoredLink, now = Date.now()): VerifiedLink {
  const n = getName(l.name);
  if (!n || n.status === "pending") return { statement: l, verdict: "signer-gone", granted: false };
  const base = { statement: l, signerStatus: n.status, granted: n.status === "granted" };
  const key = keyStateOf(n, l.publicKey);
  if (!key || !verifyRaw(l.publicKey, Buffer.from(statementText(l)), l.signature)) return { ...base, verdict: "bad-signature" };
  if (key.state === "revoked") return { ...base, verdict: "key-revoked", key: key.state };
  if (l.revokedAt) return { ...base, verdict: "revoked", key: key.state };
  if (l.expiresAt && Date.parse(l.expiresAt) <= now) return { ...base, verdict: "expired", key: key.state };
  return { ...base, verdict: "valid", key: key.state };
}

/** Everything said about a URL (exact canonical match) and, separately, its host. */
export function linksFor(url: string): { exact: VerifiedLink[]; sameHost: number } {
  const c = canonicalizeUrl(url);
  const d = getDb();
  const exact = (d.prepare("SELECT * FROM link_statements WHERE url = ? ORDER BY issued_at DESC LIMIT 50").all(c.url) as Record<string, string | null>[])
    .map(rowToLink)
    .map((l) => verifyLink(l));
  const sameHost = (d.prepare("SELECT COUNT(*) c FROM link_statements WHERE host = ? AND url != ? AND revoked_at IS NULL").get(c.host, c.url) as { c: number }).c;
  return { exact, sameHost };
}

/** Public JSON shape: everything needed to verify offline, nothing private. */
export function publicLink(v: VerifiedLink) {
  const l = v.statement;
  return {
    id: l.id,
    statement: {
      signer: l.signer,
      kind: l.kind,
      url: l.url,
      issuedAt: l.issuedAt,
      expiresAt: l.expiresAt ?? null,
      sha256: l.sha256 ?? null,
      note: l.note ?? null,
    },
    text: statementText(l),
    /** sha256 of the statement text: seeds the star field. */
    plate: crypto.createHash("sha256").update(statementText(l)).digest("hex"),
    publicKey: l.publicKey,
    signature: l.signature,
    verdict: v.verdict,
    key: v.key ?? null,
    signerStatus: v.signerStatus ?? null,
    granted: v.granted,
    revokedAt: l.revokedAt ?? null,
    lastCheck: l.lastCheck ? { at: l.lastCheckAt, outcome: l.lastCheck } : null,
  };
}
