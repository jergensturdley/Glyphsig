// Crypto grants via BTCPay: signatures, invoice creation, prepaid periods and expiry.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "glyphsig-crypto-"));
process.env.GLYPHSIG_DB = path.join(dir, "registry.db");
process.env.GLYPHSIG_VERIFY = "off";
process.env.GLYPHSIG_AUTO_GRANT = "1";

// Fake BTCPay: records requests, answers invoice create/read.
type Seen = { method: string; url: string; headers: http.IncomingHttpHeaders; body: unknown };
const seen: Seen[] = [];
const fake = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    seen.push({ method: req.method!, url: req.url!, headers: req.headers, body: raw ? JSON.parse(raw) : null });
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ id: "inv_1", checkoutLink: "https://pay.test/i/inv_1", status: "New" }));
  });
});
await new Promise<void>((ok) => fake.listen(0, "127.0.0.1", ok));
after(() => fake.close());

process.env.GLYPHSIG_BTCPAY_URL = `http://127.0.0.1:${(fake.address() as AddressInfo).port}/`;
process.env.GLYPHSIG_BTCPAY_STORE_ID = "store_1";
process.env.GLYPHSIG_BTCPAY_API_KEY = "key_1";
process.env.GLYPHSIG_BTCPAY_WEBHOOK_SECRET = "whsec_btc";
process.env.GLYPHSIG_PUBLIC_URL = "https://glyphsig.test";

const r = await import("../lib/registry.ts");
const b = await import("../lib/btcpay.ts");
const { publicConfig } = await import("../lib/config.ts");

const DAY = 86_400_000;

beforeEach(() => {
  r.getDb().exec("DELETE FROM names; DELETE FROM extensions; DELETE FROM billing_events;");
});

const reserve = (name: string) => {
  const res = r.reserve({ name, email: `${name}@example.com`, extensions: [] });
  assert.equal(res.ok, true);
  return res;
};
const setPaidUntil = (name: string, ms: number) =>
  r.getDb().prepare("UPDATE names SET paid_until = ? WHERE name = ?").run(new Date(ms).toISOString(), name);

test("crypto turns auto-grant off and shows its label", () => {
  assert.equal(reserve("alice").status, "held");
  assert.deepEqual(publicConfig().crypto, { priceLabel: "$12/year" });
});

test("BTCPay-Sig: valid, tampered, wrong secret, malformed", () => {
  const body = JSON.stringify({ type: "InvoiceSettled", invoiceId: "inv_1" });
  const h = b.signWebhook(body, "whsec_btc");
  assert.equal(b.verifyWebhook(body, h, "whsec_btc"), true);
  assert.equal(b.verifyWebhook(body + " ", h, "whsec_btc"), false);
  assert.equal(b.verifyWebhook(body, h, "whsec_other"), false);
  assert.equal(b.verifyWebhook(body, null, "whsec_btc"), false);
  assert.equal(b.verifyWebhook(body, "sha256=zz", "whsec_btc"), false);
  assert.equal(b.verifyWebhook(body, h.replace("sha256=", ""), "whsec_btc"), false);
});

test("invoice: token auth, store path, price, name metadata, return URL", async () => {
  seen.length = 0;
  const url = await b.createInvoice({ name: "alice", email: "a@example.com", origin: "https://other.test" });
  assert.equal(url, "https://pay.test/i/inv_1");
  const [req] = seen;
  assert.equal(req.method, "POST");
  assert.equal(req.url, "/api/v1/stores/store_1/invoices");
  assert.equal(req.headers.authorization, "token key_1");
  const body = req.body as { amount: string; currency: string; metadata: Record<string, unknown>; checkout: { redirectURL: string } };
  assert.equal(body.amount, "12.00");
  assert.equal(body.currency, "USD");
  assert.equal(body.metadata.glyphsig, true);
  assert.equal(body.metadata.name, "alice");
  assert.equal(body.checkout.redirectURL, "https://glyphsig.test/?billing=success");
});

test("only settled invoices we created, at full price, count", () => {
  const ok = { id: "i", storeId: "store_1", status: "Settled", amount: "12.00", currency: "USD", metadata: { glyphsig: true, name: "alice" } };
  assert.equal(b.isGrantPayment(ok), true);
  assert.equal(b.isGrantPayment({ ...ok, status: "Processing" }), false);
  assert.equal(b.isGrantPayment({ ...ok, storeId: "store_2" }), false);
  assert.equal(b.isGrantPayment({ ...ok, amount: "1.00" }), false);
  assert.equal(b.isGrantPayment({ ...ok, currency: "EUR" }), false);
  assert.equal(b.isGrantPayment({ ...ok, metadata: { name: "alice" } }), false);
});

test("payment grants for a period; paying again extends from the paid-through date", () => {
  reserve("alice");
  const before = Date.now();
  const first = r.applyCryptoPayment("alice", 365);
  assert.equal(first.ok, true);
  const n = r.getName("alice")!;
  assert.equal(n.status, "granted");
  assert.equal(n.grantSource, "crypto");
  const until1 = Date.parse(n.paidUntil!);
  assert.ok(until1 >= before + 365 * DAY && until1 <= Date.now() + 365 * DAY);
  const grantedAt = n.grantedAt;

  r.applyCryptoPayment("alice", 365);
  const m = r.getName("alice")!;
  assert.equal(Date.parse(m.paidUntil!), until1 + 365 * DAY);
  assert.equal(m.grantedAt, grantedAt);
});

test("a lapsed grant restarts from now, not from the old date", () => {
  reserve("alice");
  r.applyCryptoPayment("alice", 365);
  setPaidUntil("alice", Date.now() - 3 * DAY);
  r.applyCryptoPayment("alice", 30);
  const until = Date.parse(r.getName("alice")!.paidUntil!);
  assert.ok(Math.abs(until - (Date.now() + 30 * DAY)) < 5_000);
});

test("crypto never touches admin or Stripe grants, nor pending signups", () => {
  reserve("bob");
  r.grant("bob");
  const res = r.applyCryptoPayment("bob", 365);
  assert.equal(res.ok, false);
  assert.equal(r.getName("bob")!.grantSource, "admin");

  reserve("carol");
  r.applySubscription("carol", { id: "sub_1", customer: "cus_1", status: "active", currentPeriodEnd: 2_000_000_000 });
  assert.equal(r.applyCryptoPayment("carol", 365).ok, false);
  assert.equal(r.getName("carol")!.grantSource, "billing");
});

test("expiry: within grace stays granted, past grace returns to held", () => {
  reserve("alice");
  reserve("dave");
  r.applyCryptoPayment("alice", 365);
  r.applyCryptoPayment("dave", 365);
  setPaidUntil("alice", Date.now() - 5 * DAY);
  setPaidUntil("dave", Date.now() - 20 * DAY);
  assert.equal(r.expireCryptoGrants(14, true), 1);
  assert.equal(r.getName("alice")!.status, "granted");
  const d = r.getName("dave")!;
  assert.equal(d.status, "held");
  assert.equal(d.grantSource, undefined);

  // An admin grant with an old paid_until is never expired by the crypto sweep.
  reserve("erin");
  r.grant("erin");
  setPaidUntil("erin", Date.now() - 400 * DAY);
  r.expireCryptoGrants(14, true);
  assert.equal(r.getName("erin")!.status, "granted");
});
