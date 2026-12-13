// Glyphsig companion: link checking logic. No chrome.* calls here, so it runs
// (and is tested) in Node as well as in the extension.
//
// Mirrors lib/link-statement.ts (canonicalizeUrl, statementText) and
// lib/link-copy.ts (verdict wording, splitHost). Keep them in step.

export const DEFAULT_INSTANCE = "https://glyphsig.dev";
export const LINK_PROTOCOL = "glyphsig-link/v1";
const MAX_URL = 2048;
const TRACKING = new Set([
  "fbclid", "gclid", "dclid", "gbraid", "wbraid", "msclkid", "yclid", "twclid", "ttclid", "li_fat_id",
  "mc_cid", "mc_eid", "igshid", "_hsenc", "_hsmi", "mkt_tok", "oly_anon_id", "oly_enc_id", "vero_id", "ref_src",
]);

/** Same rules as the server. Returns { url, host, idn } or { error }. */
export function canonicalizeUrl(input) {
  const raw = String(input ?? "").trim();
  if (!raw) return { error: "No link to check." };
  if (raw.length > MAX_URL) return { error: "That link is too long." };
  let u;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return { error: "That isn't a valid link." };
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { error: "Glyphsig checks http and https links.", scheme: true };
  if (u.username || u.password) {
    const host = u.hostname.toLowerCase().replace(/\.$/, "");
    const shownAs = decodeURIComponent(u.username || u.password);
    return { error: "disguised", disguise: true, host, shownAs, idn: host.split(".").some((l) => l.startsWith("xn--")) };
  }
  if (!u.hostname || (!u.hostname.includes(".") && u.hostname !== "localhost")) return { error: "That link has no domain." };
  u.hash = "";
  for (const k of [...u.searchParams.keys()])
    if (k.toLowerCase().startsWith("utm_") || TRACKING.has(k.toLowerCase())) u.searchParams.delete(k);
  let url = u.toString();
  if (!u.search && url.endsWith("?")) url = url.slice(0, -1);
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  return { url, host, idn: host.split(".").some((l) => l.startsWith("xn--")) };
}

export function statementText(s) {
  return (
    [LINK_PROTOCOL, s.signer, s.kind, s.url, s.issuedAt, s.expiresAt ?? "", s.sha256 ?? "", s.note ?? ""].join("\n") +
    "\n"
  );
}

// ---------- punycode (RFC 3492 decode only) ----------

function decodeLabel(label) {
  if (!label.startsWith("xn--")) return label;
  const input = label.slice(4);
  const base = 36, tMin = 1, tMax = 26, skew = 38, damp = 700;
  const out = [];
  let n = 128, i = 0, bias = 72;
  const d = input.lastIndexOf("-");
  if (d > 0) for (const ch of input.slice(0, d)) out.push(ch.codePointAt(0));
  const adapt = (delta, num, first) => {
    delta = first ? Math.floor(delta / damp) : delta >> 1;
    delta += Math.floor(delta / num);
    let k = 0;
    while (delta > ((base - tMin) * tMax) >> 1) {
      delta = Math.floor(delta / (base - tMin));
      k += base;
    }
    return k + Math.floor(((base - tMin + 1) * delta) / (delta + skew));
  };
  for (let p = d > 0 ? d + 1 : 0; p < input.length; ) {
    const oldi = i;
    for (let w = 1, k = base; ; k += base) {
      if (p >= input.length) return label;
      const c = input.charCodeAt(p++);
      const digit = c - 48 < 10 ? c - 22 : c - 65 < 26 ? c - 65 : c - 97 < 26 ? c - 97 : base;
      if (digit >= base) return label;
      i += digit * w;
      const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
      if (digit < t) break;
      w *= base - t;
    }
    bias = adapt(i - oldi, out.length + 1, oldi === 0);
    n += Math.floor(i / (out.length + 1));
    i %= out.length + 1;
    out.splice(i++, 0, n);
  }
  return String.fromCodePoint(...out);
}

export function unicodeHost(host) {
  return host.split(".").map(decodeLabel).join(".");
}

// ---------- local warnings (no network) ----------

const SECOND_LEVEL = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "com.au", "net.au", "org.au", "co.nz", "co.jp", "co.kr",
  "com.br", "com.mx", "co.in", "com.cn", "com.tw", "co.za", "com.tr", "com.sg", "com.hk",
]);

/** "paypal.com.evil.example" -> ["paypal.com.", "evil.example"]: the right part decides who owns it. */
export function splitHost(host) {
  const parts = host.split(".");
  const take = parts.length >= 3 && SECOND_LEVEL.has(parts.slice(-2).join(".")) ? 3 : 2;
  if (parts.length <= take) return ["", host];
  return [parts.slice(0, -take).join(".") + ".", parts.slice(-take).join(".")];
}

function scriptOf(ch) {
  if (/[a-z0-9-]/.test(ch)) return "latin";
  if (/\p{Script=Latin}/u.test(ch)) return "latin";
  if (/\p{Script=Cyrillic}/u.test(ch)) return "cyrillic";
  if (/\p{Script=Greek}/u.test(ch)) return "greek";
  if (/\p{Script=Armenian}/u.test(ch)) return "armenian";
  if (/\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}/u.test(ch)) return "cjk";
  return "other";
}

const BRANDS = ["paypal", "apple", "google", "microsoft", "amazon", "netflix", "facebook", "instagram", "github", "chase", "wellsfargo", "bankofamerica", "coinbase", "binance", "outlook", "office", "dropbox", "docusign", "linkedin", "steam"];

/** Warnings worth showing whatever the registry says. Each { level: "warn"|"info", text }. */
export function warningsFor(c) {
  const w = [];
  if (c.disguise)
    w.push({
      level: "warn",
      text: `This link is dressed up as "${c.shownAs}" but really goes to ${unicodeHost(c.host)}. Browsers ignore everything before the @, a common phishing trick.`,
    });
  if (!c.host) return w;
  const shown = unicodeHost(c.host);
  const [sub, owner] = splitHost(c.host);
  if (c.idn) {
    const mixed = shown.split(".").some((label) => new Set([...label].filter((ch) => ch !== "-" && !/[0-9]/.test(ch)).map(scriptOf)).size > 1);
    w.push({
      level: mixed ? "warn" : "info",
      text: mixed
        ? `This address mixes alphabets (${shown}). That is the classic lookalike trick: letters from another alphabet that look like Latin ones.`
        : `This address uses non-Latin characters: ${shown} (${c.host}).`,
    });
  }
  const subLower = sub.toLowerCase();
  const brand = BRANDS.find((b) => subLower.includes(b) && !owner.startsWith(b + "."));
  if (brand) w.push({ level: "warn", text: `"${brand}" appears in the address, but the site is really ${owner}.` });
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(c.host)) w.push({ level: "info", text: "This link goes to a bare IP address, not a named site." });
  if (c.url?.startsWith("http:")) w.push({ level: "info", text: "Not encrypted (http). Anyone on the network can see or change the page." });
  return w;
}

// ---------- registry lookup + local signature check ----------

function b64(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Re-check a statement in this browser: the text is what the statement says,
 * it is about this exact URL, and the signature matches the key the registry
 * gave. Whether that key belongs to the signer is still the registry's word.
 * Returns true, false, or null when this browser has no Ed25519.
 */
export async function checkLocally(link, canonicalUrl, subtle = globalThis.crypto?.subtle) {
  if (statementText(link.statement) !== link.text) return false;
  if (link.statement.url !== canonicalUrl) return false;
  try {
    const key = await subtle.importKey("raw", b64(link.publicKey), { name: "Ed25519" }, false, ["verify"]);
    return await subtle.verify({ name: "Ed25519" }, key, b64(link.signature), new TextEncoder().encode(link.text));
  } catch {
    return null;
  }
}

export function verdictText(l) {
  const who = l.statement.signer;
  const day = (s) => new Date(s).toLocaleDateString();
  switch (l.verdict) {
    case "valid":
      return l.statement.kind === "snapshot"
        ? `${who} vouches for this link as it was on ${day(l.statement.issuedAt)}.`
        : `${who} vouches for this link.`;
    case "revoked":
      return `${who} withdrew this on ${day(l.revokedAt)}. Treat the link as unvouched.`;
    case "expired":
      return `${who}'s vouch ran out on ${day(l.statement.expiresAt)}.`;
    case "key-revoked":
      return `Signed with a key ${who} reported lost or stolen. Don't trust it.`;
    case "bad-signature":
      return `The signature doesn't match ${who}'s keys.`;
    case "signer-gone":
      return `${who} is no longer in this registry.`;
    default:
      return `${who}: ${l.verdict}`;
  }
}

/**
 * Look a link up on a Glyphsig instance and re-check each statement here.
 * Returns { state: "vouched"|"unvouched"|"none"|"error", ... }.
 */
export async function lookup(instance, canonical, fetchImpl = fetch) {
  let r;
  try {
    r = await fetchImpl(`${instance.replace(/\/+$/, "")}/api/links/lookup?url=${encodeURIComponent(canonical.url)}`, {
      credentials: "omit",
      cache: "no-store",
    });
  } catch {
    return { state: "error", error: `Couldn't reach ${new URL(instance).host}.` };
  }
  const d = await r.json().catch(() => null);
  if (!r.ok || !d) return { state: "error", error: d?.error ?? `${new URL(instance).host} answered ${r.status}.` };
  const statements = [];
  for (const l of d.statements ?? []) {
    const local = await checkLocally(l, d.url);
    // A statement that fails here is shown as not genuine, whatever the server said.
    statements.push({ ...l, local, verdict: local === false ? "bad-signature" : l.verdict });
  }
  const valid = statements.filter((l) => l.verdict === "valid");
  return {
    state: valid.length ? "vouched" : statements.length ? "unvouched" : "none",
    url: d.url,
    statements: [...valid, ...statements.filter((l) => l.verdict !== "valid")],
    sameHost: d.sameHost ?? 0,
  };
}

export function signHref(instance, url) {
  return `${instance.replace(/\/+$/, "")}/?sign=${encodeURIComponent(url)}#sign-link`;
}

export function viewHref(instance, url) {
  return `${instance.replace(/\/+$/, "")}/links?url=${encodeURIComponent(url)}`;
}

export function normalizeInstance(input) {
  try {
    const u = new URL(String(input).trim());
    if (u.protocol !== "https:" && !(u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname))) return null;
    return u.origin;
  } catch {
    return null;
  }
}
