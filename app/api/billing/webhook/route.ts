import { NextRequest, NextResponse } from "next/server";
import { getConfig } from "@/lib/config";
import {
  applySubscription,
  billingEventSeen,
  findNameBySubscription,
  recordBillingEvent,
} from "@/lib/registry";
import { getSubscription, periodEnd, verifyWebhook, type Subscription } from "@/lib/stripe";

type Event = { id: string; type: string; data: { object: Record<string, unknown> } };

function applySub(name: string | undefined, sub: Subscription) {
  const target = name ?? sub.metadata?.name ?? findNameBySubscription(sub.id)?.name;
  if (!target) return console.warn(`[glyphsig] subscription ${sub.id} has no matching name`);
  const r = applySubscription(target, {
    id: sub.id,
    customer: sub.customer,
    status: sub.status,
    currentPeriodEnd: periodEnd(sub),
  });
  if (!r.ok) console.warn(`[glyphsig] billing for @${target}: ${r.error}`);
  else console.log(`[glyphsig] billing: @${target} is ${r.status} (subscription ${sub.status})`);
}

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

  const event = JSON.parse(raw) as Event;
  if (billingEventSeen(event.id)) return NextResponse.json({ received: true, duplicate: true });

  try {
    const obj = event.data.object;
    switch (event.type) {
      case "checkout.session.completed": {
        if (obj.mode !== "subscription" || typeof obj.subscription !== "string") break;
        const name = typeof obj.client_reference_id === "string" ? obj.client_reference_id : undefined;
        applySub(name, await getSubscription(obj.subscription));
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        // Events can arrive out of order; act on Stripe's current state,
        // not on the snapshot inside this (possibly stale) event.
        applySub(undefined, await getSubscription((obj as unknown as Subscription).id));
        break;
    }
  } catch (e) {
    // Not recorded, so Stripe's retry gets another chance.
    console.error(`[glyphsig] webhook ${event.type} failed:`, e);
    return NextResponse.json({ error: "processing failed" }, { status: 500 });
  }
  recordBillingEvent(event.id, event.type);
  return NextResponse.json({ received: true });
}
