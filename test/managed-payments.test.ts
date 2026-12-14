// Checkout with GLYPHSIG_STRIPE_MANAGED_PAYMENTS=1: Stripe is merchant of record.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "glyphsig-mp-"));
process.env.GLYPHSIG_DB = path.join(dir, "registry.db");
process.env.GLYPHSIG_STRIPE_SECRET_KEY = "sk_test_x";
process.env.GLYPHSIG_STRIPE_WEBHOOK_SECRET = "whsec_test";
process.env.GLYPHSIG_STRIPE_PRICE_ID = "price_x";
process.env.GLYPHSIG_STRIPE_MANAGED_PAYMENTS = "1";

type Seen = { url: string; headers: http.IncomingHttpHeaders; body: URLSearchParams };
const seen: Seen[] = [];
const fake = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    seen.push({ url: req.url!, headers: req.headers, body: new URLSearchParams(raw) });
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ url: "https://checkout.stripe.test/s", items: { data: [] } }));
  });
});
await new Promise<void>((ok) => fake.listen(0, "127.0.0.1", ok));
process.env.GLYPHSIG_STRIPE_API_BASE = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
after(() => fake.close());

const s = await import("../lib/stripe.ts");

test("managed payments: flag on, Stripe Tax off, preview version only on Checkout", async () => {
  seen.length = 0;
  await s.createCheckout({ name: "alice", email: "a@example.com", origin: "https://glyphsig.test" });
  const [req] = seen;
  assert.equal(req.body.get("managed_payments[enabled]"), "true");
  assert.equal(req.body.get("automatic_tax[enabled]"), null);
  assert.equal(req.headers["stripe-version"], s.MANAGED_PAYMENTS_API_VERSION);

  await s.getSubscription("sub_1");
  assert.equal(seen[1].headers["stripe-version"], s.STRIPE_API_VERSION);
});
