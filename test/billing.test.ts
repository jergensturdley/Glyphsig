// Billing: webhook signatures and subscription -> grant state. Run with `npm test`.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "glyphsig-billing-"));
process.env.GLYPHSIG_DB = path.join(dir, "registry.db");
process.env.GLYPHSIG_VERIFY = "off";
process.env.GLYPHSIG_AUTO_GRANT = "1";
process.env.GLYPHSIG_STRIPE_SECRET_KEY = "sk_test_x";
process.env.GLYPHSIG_STRIPE_WEBHOOK_SECRET = "whsec_test";
process.env.GLYPHSIG_STRIPE_PRICE_ID = "price_x";

const r = await import("../lib/registry.ts");
const s = await import("../lib/stripe.ts");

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

test("period end is read from either API shape", () => {
  assert.equal(s.periodEnd({ id: "s", customer: "c", status: "active", current_period_end: 5 }), 5);
  assert.equal(s.periodEnd({ id: "s", customer: "c", status: "active", items: { data: [{ current_period_end: 7 }] } }), 7);
});
