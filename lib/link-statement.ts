// Signed statements about URLs. Shared by the browser (signing) and the
// server (storage, verification). No Node or DOM-only APIs.
//
// Canonical text, signed with Ed25519 as UTF-8:
//
//   sealpost-link/v1
//   @<name>
//   <kind>                 endorse | snapshot
//   <canonical url>
//   <issued ISO 8601>
//   <expires ISO 8601 or empty>
//   <sha256 hex of the fetched content, or empty>
//   <note or empty>
//
// Each line ends with "\n". The distinct first line keeps a link signature
// from ever being accepted as a file signature, and the reverse.

export const LINK_PROTOCOL = "sealpost-link/v1";
export const LINK_KINDS = ["endorse", "snapshot"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];
export const MAX_NOTE = 140;
export const MAX_URL = 2048;

export interface LinkStatement {
  signer: string; // "@name"
  kind: LinkKind;
  url: string; // canonical
  issuedAt: string;
  expiresAt?: string;
  sha256?: string;
  note?: string;
}

/** Query parameters that only track clicks; dropped so equal links compare equal. */
const TRACKING = new Set([
  "fbclid", "gclid", "dclid", "gbraid", "wbraid", "msclkid", "yclid", "twclid", "ttclid", "li_fat_id",
  "mc_cid", "mc_eid", "igshid", "_hsenc", "_hsmi", "mkt_tok", "oly_anon_id", "oly_enc_id", "vero_id", "ref_src",
]);

export class LinkError extends Error {}

export interface CanonicalUrl {
  url: string;
  host: string;
  /** Host uses internationalised (punycode) labels: worth a lookalike warning. */
  idn: boolean;
}

/**
 * Normalise a URL so the same link always signs and looks up the same way:
 * http(s) only, no user:pass@ (a classic phishing disguise), lowercase host,
 * no default port, no #fragment, tracking parameters removed.
 */
export function canonicalizeUrl(input: string): CanonicalUrl {
  const raw = input.trim();
  if (!raw) throw new LinkError("Enter a link.");
  if (raw.length > MAX_URL) throw new LinkError("That link is too long.");
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new LinkError("That isn't a valid link.");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new LinkError("Only http and https links can be signed.");
  if (u.username || u.password)
    throw new LinkError("Links with a user name before the @ are a common disguise and can't be signed.");
  if (!u.hostname || (!u.hostname.includes(".") && u.hostname !== "localhost")) throw new LinkError("That link has no domain.");
  u.hash = "";
  for (const k of [...u.searchParams.keys()])
    if (k.toLowerCase().startsWith("utm_") || TRACKING.has(k.toLowerCase())) u.searchParams.delete(k);
  let url = u.toString();
  if (!u.search && url.endsWith("?")) url = url.slice(0, -1);
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  return { url, host, idn: host.split(".").some((l) => l.startsWith("xn--")) };
}

export function cleanNote(note: string | undefined): string | undefined {
  const n = (note ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
  if (n.length > MAX_NOTE) throw new LinkError(`Keep the note under ${MAX_NOTE} characters.`);
  return n || undefined;
}

export function statementText(s: LinkStatement): string {
  return (
    [LINK_PROTOCOL, s.signer, s.kind, s.url, s.issuedAt, s.expiresAt ?? "", s.sha256 ?? "", s.note ?? ""].join("\n") +
    "\n"
  );
}

/** Structural checks shared by client and server. Returns an error message or null. */
export function checkStatement(s: LinkStatement): string | null {
  if (!/^@[a-z0-9-]{3,30}$/.test(s.signer)) return "bad signer";
  if (!LINK_KINDS.includes(s.kind)) return "kind must be endorse or snapshot";
  let canon: CanonicalUrl;
  try {
    canon = canonicalizeUrl(s.url);
  } catch (e) {
    return (e as Error).message;
  }
  if (canon.url !== s.url) return "url is not in canonical form";
  if (Number.isNaN(Date.parse(s.issuedAt))) return "issuedAt must be an ISO date";
  if (s.expiresAt !== undefined && !(Date.parse(s.expiresAt) > Date.parse(s.issuedAt)))
    return "expiresAt must be after issuedAt";
  if (s.kind === "snapshot" && !/^[0-9a-f]{64}$/.test(s.sha256 ?? "")) return "a snapshot needs the content's sha256";
  if (s.kind === "endorse" && s.sha256) return "an endorsement carries no content hash";
  try {
    if (cleanNote(s.note) !== s.note) return "note is not normalised";
  } catch (e) {
    return (e as Error).message;
  }
  return null;
}
