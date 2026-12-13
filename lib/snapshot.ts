// Fetch a public URL and hash its bytes, for snapshot link statements.
// Guards against SSRF: http(s) only, every hop's address is checked at
// connect time (no DNS-rebinding window), private and loopback ranges are
// refused, 5 redirects, 10 MB, 15 s.
import "./env.ts";
import crypto from "node:crypto";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { canonicalizeUrl } from "./link-statement.ts";

export const SNAPSHOT_MAX_BYTES = 10 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

export class SnapshotError extends Error {}

export interface Snapshot {
  /** Canonical final URL after redirects. */
  url: string;
  sha256: string;
  bytes: number;
  contentType: string;
  redirected: boolean;
}

function v4ToInt(a: string): number {
  return a.split(".").reduce((n, o) => (n << 8) + Number(o), 0) >>> 0;
}
const V4_BLOCKED: [string, number][] = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
];

/** True for loopback, private, link-local, CGNAT, multicast and other non-public addresses. */
export function isPrivateAddress(addr: string): boolean {
  if (net.isIPv4(addr)) {
    const n = v4ToInt(addr);
    return V4_BLOCKED.some(([base, bits]) => (n >>> (32 - bits)) === (v4ToInt(base) >>> (32 - bits)));
  }
  if (net.isIPv6(addr)) {
    const a = addr.toLowerCase();
    const mapped = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    return (
      a === "::" || a === "::1" || /^f[cd]/.test(a) || /^fe[89ab]/.test(a) || a.startsWith("ff") ||
      a.startsWith("64:ff9b:") || a.startsWith("2001:db8") || a.startsWith("2001:0db8")
    );
  }
  return true;
}

function allowPrivate(): boolean {
  return process.env.GLYPHSIG_SNAPSHOT_ALLOW_PRIVATE === "1";
}

/** dns.lookup replacement that refuses non-public addresses, used per connection. */
const guardedLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return (callback as (e: Error) => void)(err);
    const list = addresses as dns.LookupAddress[];
    const bad = list.find((a) => isPrivateAddress(a.address));
    if (!list.length || (bad && !allowPrivate()))
      return (callback as (e: Error) => void)(new SnapshotError("That address points at a private network."));
    if ((options as dns.LookupOptions).all) return (callback as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    (callback as (e: null, a: string, f: number) => void)(null, list[0].address, list[0].family);
  });
};

function getOnce(url: URL): Promise<{ status: number; location?: string; type: string; body?: Buffer }> {
  // IP literals never reach the lookup hook, so check them here.
  const literal = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(literal) && isPrivateAddress(literal) && !allowPrivate())
    return Promise.reject(new SnapshotError("That address points at a private network."));
  return new Promise((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.get(
      url,
      {
        lookup: guardedLookup,
        timeout: TIMEOUT_MS,
        headers: { "User-Agent": "Glyphsig-Snapshot/1 (+link signing)", Accept: "*/*", "Accept-Encoding": "identity" },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const type = String(res.headers["content-type"] ?? "").split(";")[0].trim();
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          return resolve({ status, location: res.headers.location, type });
        }
        if (status < 200 || status >= 300) {
          res.resume();
          return reject(new SnapshotError(`The site answered ${status}.`));
        }
        const declared = Number(res.headers["content-length"] ?? 0);
        if (declared > SNAPSHOT_MAX_BYTES) {
          res.destroy();
          return reject(new SnapshotError("That file is larger than 10 MB. Sign it as a file instead."));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > SNAPSHOT_MAX_BYTES) {
            res.destroy();
            reject(new SnapshotError("That file is larger than 10 MB. Sign it as a file instead."));
          } else chunks.push(c);
        });
        res.on("end", () => resolve({ status, type, body: Buffer.concat(chunks) }));
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new SnapshotError("The site took too long to answer.")));
    req.on("error", (e) =>
      reject(e instanceof SnapshotError ? e : new SnapshotError(`Could not reach the site (${(e as NodeJS.ErrnoException).code ?? e.message}).`)),
    );
  });
}

export async function takeSnapshot(input: string): Promise<Snapshot> {
  let url = new URL(canonicalizeUrl(input).url);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const r = await getOnce(url);
    if (r.location) {
      const next = new URL(r.location, url);
      if (next.protocol !== "https:" && next.protocol !== "http:") throw new SnapshotError("The link redirects somewhere that isn't a web page.");
      url = next;
      continue;
    }
    const body = r.body!;
    return {
      url: canonicalizeUrl(url.toString()).url,
      sha256: crypto.createHash("sha256").update(body).digest("hex"),
      bytes: body.length,
      contentType: r.type,
      redirected: hop > 0,
    };
  }
  throw new SnapshotError("Too many redirects.");
}
