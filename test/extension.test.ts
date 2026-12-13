// The extension's link logic must agree with the server's.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import * as ext from "../extension/lib.js";
import { canonicalizeUrl, statementText } from "../lib/link-statement.ts";

const URLS = [
  "https://example.com/download?utm_source=x&id=3#top",
  "example.com",
  "http://Sub.Example.co.uk./a?fbclid=1",
  "https://xn--pypal-4ve.com/login",
  "https://exa.mple.com/?",
];

test("canonical URLs match the server", () => {
  for (const u of URLS) {
    const a = ext.canonicalizeUrl(u);
    const b = canonicalizeUrl(u);
    assert.deepEqual({ url: a.url, host: a.host, idn: a.idn }, b, u);
  }
  const d = ext.canonicalizeUrl("https://paypal.com@evil.example/");
  assert.deepEqual([d.disguise, d.host, d.shownAs], [true, "evil.example", "paypal.com"]);
  assert.match(ext.warningsFor(d)[0].text, /really goes to evil\.example/);
  assert.equal(ext.canonicalizeUrl("chrome://settings").scheme, true);
});

test("statement text matches the server", () => {
  const s = { signer: "@alice", kind: "endorse" as const, url: "https://example.com/", issuedAt: "2026-12-13T00:00:00.000Z", note: "hi" };
  assert.equal(ext.statementText({ ...s, expiresAt: null, sha256: null }), statementText(s));
});

test("punycode and lookalike warnings", () => {
  assert.equal(ext.unicodeHost("xn--pypal-4ve.com"), "pаypal.com");
  assert.equal(ext.unicodeHost("xn--mnchen-3ya.de"), "münchen.de");
  assert.equal(ext.unicodeHost("example.com"), "example.com");
  const mixed = ext.warningsFor(ext.canonicalizeUrl("https://xn--pypal-4ve.com/"));
  assert.equal(mixed[0].level, "warn");
  assert.match(mixed[0].text, /mixes alphabets/);
  assert.equal(ext.warningsFor(ext.canonicalizeUrl("https://xn--mnchen-3ya.de/"))[0].level, "info"); // ü is Latin: one script
  const brand = ext.warningsFor(ext.canonicalizeUrl("https://paypal.com.secure-login.example/"));
  assert.match(brand.map((w) => w.text).join(" "), /really secure-login\.example/);
  assert.equal(ext.warningsFor(ext.canonicalizeUrl("https://www.paypal.com/")).length, 0);
  assert.deepEqual(ext.splitHost("a.b.example.co.uk"), ["a.b.", "example.co.uk"]);
});

test("lookup re-checks signatures locally and overrides a lying server", async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
  const statement = { signer: "@alice", kind: "endorse", url: "https://example.com/", issuedAt: "2026-12-13T00:00:00.000Z", expiresAt: null, sha256: null, note: null };
  const text = ext.statementText(statement);
  const good = { statement, text, publicKey: raw, signature: crypto.sign(null, Buffer.from(text), privateKey).toString("base64"), verdict: "valid", key: "current", signerStatus: "granted", granted: true, revokedAt: null };
  const forged = { ...good, statement: { ...statement, note: "edited" }, text: ext.statementText({ ...statement, note: "edited" }) };
  const fake = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as typeof fetch;
  const c = ext.canonicalizeUrl("https://example.com/");

  const ok = await ext.lookup("https://glyphsig.test", c, fake({ url: c.url, statements: [good], sameHost: 0 }));
  assert.equal(ok.state, "vouched");
  assert.equal(ok.statements![0].local, true);

  const bad = await ext.lookup("https://glyphsig.test", c, fake({ url: c.url, statements: [forged], sameHost: 0 }));
  assert.equal(bad.state, "unvouched");
  assert.equal(bad.statements![0].verdict, "bad-signature");

  const other = await ext.lookup("https://glyphsig.test", c, fake({ url: c.url, statements: [{ ...good, statement: { ...statement, url: "https://evil.example/" }, text: ext.statementText({ ...statement, url: "https://evil.example/" }) }], sameHost: 0 }));
  assert.equal(other.state, "unvouched", "a statement about a different URL never vouches");

  const none = await ext.lookup("https://glyphsig.test", c, fake({ url: c.url, statements: [], sameHost: 2 }));
  assert.deepEqual([none.state, none.sameHost], ["none", 2]);

  const down = await ext.lookup("https://glyphsig.test", c, (async () => { throw new Error("offline"); }) as typeof fetch);
  assert.equal(down.state, "error");
});

test("instance setting accepts https only (http for localhost)", () => {
  assert.equal(ext.normalizeInstance("https://glyphsig.dev/path"), "https://glyphsig.dev");
  assert.equal(ext.normalizeInstance("http://localhost:3799"), "http://localhost:3799");
  assert.equal(ext.normalizeInstance("http://evil.example"), null);
  assert.equal(ext.normalizeInstance("nope"), null);
});
