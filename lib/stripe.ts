// Minimal Stripe client: Checkout, Billing Portal, subscription lookup and
// webhook signature checks over plain fetch. No SDK dependency.
import crypto from "node:crypto";
import { getConfig } from "./config.ts";

type Params = Record<string, string | number | undefined>;

export class StripeError extends Error {}

function billing() {
  const b = getConfig().billing;
  if (!b) throw new StripeError("billing is not configured");
  return b;
}

/**
 * Pinned so response shapes don't change when the account's default version
 * is upgraded. Bump deliberately, after checking the changelog.
 */
export const STRIPE_API_VERSION = "2026-11-18.endive";

/**
 * Managed Payments (Stripe as merchant of record: tax, fraud, buyer support)
 * needs a preview API version on the Checkout call. Only that call uses it;
 * everything else stays on the pinned GA version.
 */
export const MANAGED_PAYMENTS_API_VERSION = "2026-09-30.preview";

const RETRIES = 2;

type CallOptions = { idempotencyKey?: string; version?: string };

async function stripe<T>(
  method: "GET" | "POST",
  path: string,
  params: Params = {},
  opts: CallOptions = {},
): Promise<T> {
  const b = billing();
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) body.append(k, String(v));
  const url = method === "GET" && body.size ? `${b.apiBase}${path}?${body}` : `${b.apiBase}${path}`;
  // One key per business operation, reused across retries (in-process and
  // by the caller), so a POST that reached Stripe is never performed twice.
  const idempotencyKey = method === "POST" ? (opts.idempotencyKey ?? crypto.randomUUID()) : undefined;
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${b.secretKey}`,
          "Stripe-Version": opts.version ?? STRIPE_API_VERSION,
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
          ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        },
        body: method === "POST" ? body : undefined,
      });
    } catch (e) {
      if (attempt < RETRIES) continue;
      throw new StripeError(`Stripe unreachable: ${(e as Error).message}`);
    }
    if ((res.status === 429 || res.status >= 500) && attempt < RETRIES) {
      await new Promise((r) => setTimeout(r, 250 * 2 ** attempt));
      continue;
    }
    const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
    if (!res.ok) throw new StripeError(data.error?.message ?? `Stripe ${res.status}`);
    return data;
  }
}

function baseUrl(fallbackOrigin: string): string {
  return getConfig().publicUrl ?? fallbackOrigin;
}

/** Hosted Checkout for one granted name, as a recurring subscription. */
export async function createCheckout(opts: {
  name: string;
  email: string;
  customer?: string;
  origin: string;
}): Promise<string> {
  const b = billing();
  const base = baseUrl(opts.origin);
  const params: Params = {
    mode: "subscription",
    "line_items[0][price]": b.priceId,
    "line_items[0][quantity]": 1,
    client_reference_id: opts.name,
    "metadata[name]": opts.name,
    "subscription_data[metadata][name]": opts.name,
    "subscription_data[description]": `Granted name @${opts.name}`,
    "subscription_data[billing_mode][type]": "flexible",
    // The price is tax-inclusive: the buyer pays the list price and tax is
    // carved out of it. With Managed Payments Stripe is the merchant of record
    // and handles tax itself; otherwise Stripe Tax calculates it. "auto" asks
    // only for what tax needs (country, plus ZIP where required).
    ...(b.managedPayments ? { "managed_payments[enabled]": "true" } : { "automatic_tax[enabled]": "true" }),
    billing_address_collection: "auto",
    ...(opts.customer
      ? { customer: opts.customer, "customer_update[address]": "auto", "customer_update[name]": "auto" }
      : { customer_email: opts.email }),
    success_url: `${base}/?billing=success`,
    cancel_url: `${base}/?billing=cancel`,
  };
  // Stable per operation: a double click or a retried request within the
  // window gets the same session back instead of a second one. Hashing the
  // params means a changed request can never reuse a key with other params.
  const bucket = Math.floor(Date.now() / 600_000);
  const digest = crypto.createHash("sha256").update(JSON.stringify(params)).digest("hex").slice(0, 32);
  const s = await stripe<{ url: string }>("POST", "/v1/checkout/sessions", params, {
    idempotencyKey: `glyphsig-checkout-${bucket}-${digest}`,
    version: b.managedPayments ? MANAGED_PAYMENTS_API_VERSION : undefined,
  });
  return s.url;
}

/** Stripe-hosted page to update the card, see invoices, or cancel. */
export async function createPortal(customer: string, origin: string): Promise<string> {
  const s = await stripe<{ url: string }>("POST", "/v1/billing_portal/sessions", {
    customer,
    return_url: `${baseUrl(origin)}/`,
  });
  return s.url;
}

export interface Subscription {
  id: string;
  customer: string;
  status: string;
  current_period_end?: number;
  items?: { data?: { current_period_end?: number; price?: { id: string } }[] };
  metadata?: Record<string, string>;
}

export async function getSubscription(id: string): Promise<Subscription> {
  return stripe<Subscription>("GET", `/v1/subscriptions/${encodeURIComponent(id)}`);
}

/** True when the subscription is for the configured grant price. */
export function isGrantSubscription(sub: Subscription): boolean {
  const priceId = billing().priceId;
  return !!sub.items?.data?.some((i) => i.price?.id === priceId);
}

/** Period end moved onto subscription items in newer API versions; read either. */
export function periodEnd(sub: Subscription): number | undefined {
  return sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
}

/**
 * Verify a Stripe-Signature header (t=...,v1=...) over the raw body.
 * Rejects signatures older than `toleranceSec`.
 */
export function verifyWebhook(raw: string, header: string | null, secret: string, toleranceSec = 300): boolean {
  if (!header) return false;
  const parts = header.split(",").map((p) => p.trim().split("=") as [string, string]);
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!Number.isFinite(t) || !sigs.length) return false;
  if (Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const want = crypto.createHmac("sha256", secret).update(`${t}.${raw}`).digest();
  return sigs.some((s) => {
    const got = Buffer.from(s, "hex");
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  });
}

/** Build a header the way Stripe does (tests and local tooling). */
export function signWebhook(raw: string, secret: string, t = Math.floor(Date.now() / 1000)): string {
  const v1 = crypto.createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  return `t=${t},v1=${v1}`;
}
