import { NextRequest, NextResponse } from "next/server";
import { getConfig } from "@/lib/config";
import { verifyWebhook } from "@/lib/stripe";
import { handleStripeEvent, type StripeEvent } from "@/lib/billing-events";

/**
 * POST /api/billing/webhook - Stripe events. Subscribe the endpoint to:
 * checkout.session.completed, customer.subscription.created,
 * customer.subscription.updated, customer.subscription.deleted.
 */
export async function POST(req: NextRequest) {
  const b = getConfig().billing;
  if (!b) return NextResponse.json({ error: "billing disabled" }, { status: 404 });
  const raw = await req.text();
  if (!verifyWebhook(raw, req.headers.get("stripe-signature"), b.webhookSecret))
    return NextResponse.json({ error: "bad signature" }, { status: 400 });

  let event: StripeEvent;
  try {
    event = JSON.parse(raw) as StripeEvent;
  } catch {
    return NextResponse.json({ error: "bad payload" }, { status: 400 });
  }

  try {
    const r = await handleStripeEvent(event);
    if (r.outcome === "applied") console.log(`[glyphsig] billing: ${r.detail}`);
    else if (r.detail) console.warn(`[glyphsig] billing ${event.type} ${event.id}: ${r.detail}`);
    return NextResponse.json({ received: true, ...(r.outcome === "duplicate" ? { duplicate: true } : {}) });
  } catch (e) {
    // Not recorded, so Stripe's retry gets another chance.
    console.error(`[glyphsig] webhook ${event.type} ${event.id} failed:`, (e as Error).message);
    return NextResponse.json({ error: "processing failed" }, { status: 500 });
  }
}
