// Minimal BTCPay Server (Greenfield API) client: create and read invoices and
// check webhook signatures. Crypto grants are prepaid for a fixed period and
// renewed by paying again; wallets can't be charged automatically.
import crypto from "node:crypto";
import { getConfig } from "./config.ts";

export class BtcpayError extends Error {}

function cfg() {
  const c = getConfig().crypto;
  if (!c) throw new BtcpayError("crypto payments are not configured");
  return c;
}

async function btcpay<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const c = cfg();
  let res: Response;
  try {
    res = await fetch(`${c.url}/api/v1/stores/${encodeURIComponent(c.storeId)}${path}`, {
      method,
      headers: {
        Authorization: `token ${c.apiKey}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new BtcpayError(`BTCPay unreachable: ${(e as Error).message}`);
  }
  const data = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) throw new BtcpayError(data.message ?? `BTCPay ${res.status}`);
  return data;
}

export interface Invoice {
  id: string;
  storeId: string;
  status: "New" | "Processing" | "Expired" | "Invalid" | "Settled" | string;
  amount: string;
  currency: string;
  checkoutLink?: string;
  metadata?: Record<string, unknown>;
}

/** Hosted BTCPay checkout for one period of one granted name. */
export async function createInvoice(opts: { name: string; email: string; origin: string }): Promise<string> {
  const c = cfg();
  const base = getConfig().publicUrl ?? opts.origin;
  const inv = await btcpay<Invoice>("POST", "/invoices", {
    amount: c.amount,
    currency: c.currency,
    metadata: {
      glyphsig: true,
      name: opts.name,
      orderId: `grant-${opts.name}`,
      buyerEmail: opts.email,
      itemDesc: `Granted name @${opts.name}, ${c.periodDays} days`,
    },
    checkout: { redirectURL: `${base}/?billing=success`, redirectAutomatically: true },
  });
  if (!inv.checkoutLink) throw new BtcpayError("BTCPay returned no checkout link");
  return inv.checkoutLink;
}

export async function getInvoice(id: string): Promise<Invoice> {
  return btcpay<Invoice>("GET", `/invoices/${encodeURIComponent(id)}`);
}

/** BTCPay-Sig: sha256=<hex HMAC-SHA256 of the raw body with the webhook secret>. */
export function verifyWebhook(raw: string, header: string | null, secret: string): boolean {
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header?.trim() ?? "");
  if (!m) return false;
  const want = crypto.createHmac("sha256", secret).update(raw).digest();
  const got = Buffer.from(m[1], "hex");
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

export function signWebhook(raw: string, secret: string): string {
  return `sha256=${crypto.createHmac("sha256", secret).update(raw).digest("hex")}`;
}

/** An invoice we created, fully paid, for the configured price. */
export function isGrantPayment(inv: Invoice): boolean {
  const c = cfg();
  return (
    inv.status === "Settled" &&
    inv.storeId === c.storeId &&
    inv.metadata?.glyphsig === true &&
    typeof inv.metadata?.name === "string" &&
    inv.currency.toUpperCase() === c.currency.toUpperCase() &&
    Number(inv.amount) >= Number(c.amount)
  );
}
