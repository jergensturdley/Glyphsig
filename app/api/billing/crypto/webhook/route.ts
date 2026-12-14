import { NextRequest, NextResponse } from "next/server";
import { getConfig } from "@/lib/config";
import { applyCryptoPayment, billingEventSeen, recordBillingEvent } from "@/lib/registry";
import { getInvoice, isGrantPayment, verifyWebhook } from "@/lib/btcpay";

type Delivery = { type?: string; invoiceId?: string; storeId?: string };

/**
 * POST /api/billing/crypto/webhook - BTCPay Server events. Subscribe the
 * webhook to "An invoice has been settled" (InvoiceSettled).
 *
 * Each invoice is applied at most once (keyed by invoice id, not delivery id),
 * so redeliveries never extend a grant twice. The invoice is re-read from
 * BTCPay, so the payload itself is never trusted beyond its signature.
 */
export async function POST(req: NextRequest) {
  const c = getConfig().crypto;
  if (!c) return NextResponse.json({ error: "crypto payments disabled" }, { status: 404 });
  const raw = await req.text();
  if (!verifyWebhook(raw, req.headers.get("btcpay-sig"), c.webhookSecret))
    return NextResponse.json({ error: "bad signature" }, { status: 400 });

  let ev: Delivery;
  try {
    ev = JSON.parse(raw) as Delivery;
  } catch {
    return NextResponse.json({ error: "bad payload" }, { status: 400 });
  }
  if (ev.type !== "InvoiceSettled" || !ev.invoiceId) return NextResponse.json({ received: true, ignored: true });

  const key = `btcpay:${ev.invoiceId}`;
  if (billingEventSeen(key)) return NextResponse.json({ received: true, duplicate: true });

  try {
    const inv = await getInvoice(ev.invoiceId);
    if (!isGrantPayment(inv)) {
      console.warn(`[glyphsig] btcpay invoice ${inv.id} is not a settled grant payment (${inv.status}); ignored`);
    } else {
      const name = inv.metadata!.name as string;
      const r = applyCryptoPayment(name, c.periodDays);
      if (!r.ok) console.warn(`[glyphsig] crypto payment for @${name} (invoice ${inv.id}): ${r.error}`);
      else console.log(`[glyphsig] crypto: @${name} granted through ${r.paidUntil} (invoice ${inv.id})`);
    }
  } catch (e) {
    // Not recorded, so BTCPay's retry gets another chance.
    console.error(`[glyphsig] btcpay webhook for ${ev.invoiceId} failed:`, e);
    return NextResponse.json({ error: "processing failed" }, { status: 500 });
  }
  recordBillingEvent(key, "InvoiceSettled");
  return NextResponse.json({ received: true });
}
