// Billing: webhook signatures and subscription -> grant state. Run with `npm test`.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "glyphsig-billing-"));
process.env.GLYPHSIG_DB = path.join(dir, "registry.db");
process.env.GLYPHSIG_VERIFY = "off";
process.env.GLYPHSIG_AUTO_GRANT = "1";
process.env.GLYPHSIG_STRIPE_SECRET_KEY = "sk_test_x";
process.env.GLYPHSIG_STRIPE_WEBHOOK_SECRET = "whsec_test";
process.env.GLYPHSIG_STRIPE_PRICE_ID = "price_x";

// A fake Stripe that records requests and can fail the first N of them.
type Seen = { method: string; url: string; headers: http.IncomingHttpHeaders; body: URLSearchParams };
const seen: Seen[] = [];
let failNext = 0;
// Subscriptions as Stripe currently reports them (GET /v1/subscriptions/:id).
const subs = new Map<string, Record<string, unknown>>();
const fake = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    seen.push({ method: req.method!, url: req.url!, headers: req.headers, body: new URLSearchParams(raw) });
    res.setHeader("Content-Type", "application/json");
    if (failNext > 0) {
      failNext--;
      res.statusCode = 500;
      return res.end(JSON.stringify({ error: { message: "boom" } }));
    }
    const m = /^\/v1\/subscriptions\/([^/?]+)/.exec(req.url!);
    if (req.method === "GET" && m) {
      const sub = subs.get(decodeURIComponent(m[1]));
      if (!sub) {
        res.statusCode = 404;
        return res.end(JSON.stringify({ error: { message: "no such subscription" } }));
      }
      return res.end(JSON.stringify(sub));
    }
    res.end(JSON.stringify({ url: "https://checkout.stripe.test/s" }));
  });
});
await new Promise<void>((ok) => fake.listen(0, "127.0.0.1", ok));
process.env.GLYPHSIG_STRIPE_API_BASE = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
after(() => fake.close());

const r = await import("../lib/registry.ts");
const s = await import("../lib/stripe.ts");
const ev = await import("../lib/billing-events.ts");

const sub = (id: string, status: string, name?: string, price = "price_x") => ({
  id,
  customer: "cus_1",
  status,
  metadata: name ? { name } : {},
  items: { data: [{ current_period_end: 2_000_000_000, price: { id: price } }] },
});
const event = (id: string, type: string, object: Record<string, unknown>) => ({ id, type, data: { object } });

beforeEach(() => {
  r.getDb().exec("DELETE FROM names; DELETE FROM extensions; DELETE FROM billing_events;");
});

const reserve = (name: string) => {
  const res = r.reserve({ name, email: `${name}@example.com`, extensions: [] });
  assert.equal(res.ok, true);
  return res;
};

test("webhook signatures: valid, tampered, wrong secret, stale", () => {
  const body = JSON.stringify({ id: "evt_1" });
  const h = s.signWebhook(body, "whsec_test");
  assert.equal(s.verifyWebhook(body, h, "whsec_test"), true);
  assert.equal(s.verifyWebhook(body + " ", h, "whsec_test"), false);
  assert.equal(s.verifyWebhook(body, h, "whsec_other"), false);
  assert.equal(s.verifyWebhook(body, s.signWebhook(body, "whsec_test", Math.floor(Date.now() / 1000) - 600), "whsec_test"), false);
  assert.equal(s.verifyWebhook(body, null, "whsec_test"), false);
  assert.equal(s.verifyWebhook(body, "t=1,v1=zz", "whsec_test"), false);
});

test("billing turns auto-grant off: new names are held", () => {
  assert.equal(reserve("alice").status, "held");
});

test("active subscription grants; cancel returns a billing grant to held", () => {
  reserve("alice");
  const sub = { id: "sub_1", customer: "cus_1", status: "active", currentPeriodEnd: 2_000_000_000 };
  assert.deepEqual(r.applySubscription("alice", sub), { ok: true, status: "granted" });
  const n = r.getName("alice")!;
  assert.equal(n.grantSource, "billing");
  assert.equal(n.stripeCustomer, "cus_1");
  assert.equal(r.findNameBySubscription("sub_1")?.name, "alice");
  assert.equal(n.paidUntil, new Date(2_000_000_000_000).toISOString());
  assert.deepEqual(r.applySubscription("alice", { ...sub, status: "past_due" }), { ok: true, status: "granted" });
  assert.deepEqual(r.applySubscription("alice", { ...sub, status: "canceled" }), { ok: true, status: "held" });
});

test("billing never revokes an admin grant", () => {
  reserve("bob");
  r.grant("bob");
  const res = r.applySubscription("bob", { id: "sub_2", customer: "cus_2", status: "canceled" });
  assert.deepEqual(res, { ok: true, status: "granted" });
  assert.equal(r.getName("bob")!.grantSource, "admin");
});

test("event ids are recorded once", () => {
  assert.equal(r.billingEventSeen("evt_9"), false);
  r.recordBillingEvent("evt_9", "x");
  r.recordBillingEvent("evt_9", "x");
  assert.equal(r.billingEventSeen("evt_9"), true);
});

test("checkout: Stripe Tax, address, flexible billing, pinned version", async () => {
  seen.length = 0;
  const url = await s.createCheckout({ name: "alice", email: "a@example.com", origin: "https://glyphsig.test" });
  assert.equal(url, "https://checkout.stripe.test/s");
  const [req] = seen;
  assert.equal(req.url, "/v1/checkout/sessions");
  assert.equal(req.headers["stripe-version"], s.STRIPE_API_VERSION);
  assert.match(String(req.headers["idempotency-key"]), /^glyphsig-checkout-\d+-[0-9a-f]{32}$/);
  assert.equal(req.body.get("managed_payments[enabled]"), null);
  assert.equal(req.body.get("automatic_tax[enabled]"), "true");
  assert.equal(req.body.get("billing_address_collection"), "auto");
  assert.equal(req.body.get("subscription_data[billing_mode][type]"), "flexible");
  assert.equal(req.body.get("customer_email"), "a@example.com");
  assert.equal(req.body.get("customer_update[address]"), null);
});

test("checkout for a known customer lets Checkout save the address", async () => {
  seen.length = 0;
  await s.createCheckout({ name: "alice", email: "a@example.com", customer: "cus_1", origin: "https://glyphsig.test" });
  const b = seen[0].body;
  assert.equal(b.get("customer"), "cus_1");
  assert.equal(b.get("customer_email"), null);
  assert.equal(b.get("customer_update[address]"), "auto");
});

test("5xx is retried with the same idempotency key", async () => {
  seen.length = 0;
  failNext = 2;
  await s.createCheckout({ name: "alice", email: "a@example.com", origin: "https://glyphsig.test" });
  assert.equal(seen.length, 3);
  assert.equal(new Set(seen.map((x) => x.headers["idempotency-key"])).size, 1);
});

test("persistent 5xx gives up with a StripeError", async () => {
  seen.length = 0;
  failNext = 5;
  await assert.rejects(s.createCheckout({ name: "alice", email: "a@example.com", origin: "https://glyphsig.test" }), s.StripeError);
  assert.equal(seen.length, 3);
  failNext = 0;
});

test("a repeated checkout request reuses the idempotency key; a different one doesn't", async () => {
  seen.length = 0;
  const o = { name: "alice", email: "a@example.com", origin: "https://glyphsig.test" };
  await s.createCheckout(o);
  await s.createCheckout(o);
  await s.createCheckout({ ...o, name: "bob" });
  const keys = seen.map((x) => x.headers["idempotency-key"]);
  assert.equal(keys[0], keys[1]);
  assert.notEqual(keys[0], keys[2]);
});

test("webhook: checkout completed grants; duplicate is a no-op", async () => {
  reserve("alice");
  subs.set("sub_a", sub("sub_a", "active", "alice"));
  const e = event("evt_c1", "checkout.session.completed", { mode: "subscription", subscription: "sub_a", client_reference_id: "alice" });
  assert.equal((await ev.handleStripeEvent(e)).outcome, "applied");
  assert.equal(r.getName("alice")!.status, "granted");
  assert.equal((await ev.handleStripeEvent(e)).outcome, "duplicate");
});

test("webhook: an older event after a newer one can't undo it (state read from Stripe)", async () => {
  reserve("alice");
  subs.set("sub_a", sub("sub_a", "canceled", "alice"));
  // Newer: deleted. Applied first.
  await ev.handleStripeEvent(event("evt_new", "customer.subscription.deleted", { id: "sub_a", status: "canceled" }));
  // Older "active" snapshot arrives late; Stripe still says canceled.
  await ev.handleStripeEvent(event("evt_old", "customer.subscription.updated", { id: "sub_a", status: "active" }));
  assert.equal(r.getName("alice")!.status, "held");
});

test("webhook: event before the name can be matched is retried, then applies", async () => {
  subs.set("sub_b", sub("sub_b", "active"));
  const e = event("evt_early", "customer.subscription.created", { id: "sub_b" });
  await assert.rejects(ev.handleStripeEvent(e), ev.RetryLater);
  assert.equal(r.billingEventSeen("evt_early"), false);
  // The checkout event (with the name) lands; then Stripe retries the first one.
  reserve("bob");
  await ev.handleStripeEvent(event("evt_co", "checkout.session.completed", { mode: "subscription", subscription: "sub_b", client_reference_id: "bob" }));
  assert.equal((await ev.handleStripeEvent(e)).outcome, "applied");
  assert.equal(r.getName("bob")!.status, "granted");
});

test("webhook: a Stripe outage leaves the event unrecorded for retry", async () => {
  reserve("alice");
  subs.set("sub_a", sub("sub_a", "active", "alice"));
  failNext = 5;
  await assert.rejects(ev.handleStripeEvent(event("evt_x", "customer.subscription.updated", { id: "sub_a" })));
  failNext = 0;
  assert.equal(r.billingEventSeen("evt_x"), false);
  assert.equal(r.getName("alice")!.status, "held");
});

test("webhook: subscriptions for other prices are ignored", async () => {
  reserve("alice");
  subs.set("sub_o", sub("sub_o", "active", "alice", "price_other"));
  const res = await ev.handleStripeEvent(event("evt_o", "customer.subscription.created", { id: "sub_o" }));
  assert.equal(res.outcome, "ignored");
  assert.equal(r.getName("alice")!.status, "held");
});

test("webhook: a second subscription can't hijack a name another live one pays for", async () => {
  reserve("alice");
  subs.set("sub_a", sub("sub_a", "active", "alice"));
  subs.set("sub_z", sub("sub_z", "canceled", "alice"));
  await ev.handleStripeEvent(event("evt_1", "customer.subscription.created", { id: "sub_a" }));
  const res = await ev.handleStripeEvent(event("evt_2", "customer.subscription.deleted", { id: "sub_z" }));
  assert.equal(res.outcome, "ignored");
  assert.equal(r.getName("alice")!.status, "granted");
});

test("webhook: unrelated event types are recorded and ignored", async () => {
  const res = await ev.handleStripeEvent(event("evt_i", "invoice.paid", { id: "in_1" }));
  assert.equal(res.outcome, "ignored");
  assert.equal(r.billingEventSeen("evt_i"), true);
});

test("period end is read from either API shape", () => {
  assert.equal(s.periodEnd({ id: "s", customer: "c", status: "active", current_period_end: 5 }), 5);
  assert.equal(s.periodEnd({ id: "s", customer: "c", status: "active", items: { data: [{ current_period_end: 7 }] } }), 7);
});
