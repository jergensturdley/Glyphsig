// Stripe webhook handling, kept out of the route so it can be tested.
//
// Rules: act on the subscription as Stripe reports it now (never the event
// snapshot), so late or duplicate events can't leave stale state; only the
// configured grant price counts; the grant change and the "event processed"
// mark are written in one transaction; and when the record can't be matched
// yet, throw so Stripe retries.
import { getDb, applySubscription, findNameBySubscription, getName, recordBillingEvent, billingEventSeen } from "./registry.ts";
import { getSubscription, isGrantSubscription, periodEnd, type Subscription } from "./stripe.ts";

export type StripeEvent = { id: string; type: string; data: { object: Record<string, unknown> } };
export type HandleResult = { outcome: "duplicate" | "ignored" | "applied"; detail?: string };

export class RetryLater extends Error {}

function subscriptionIdOf(event: StripeEvent): string | undefined {
  const obj = event.data.object;
  switch (event.type) {
    case "checkout.session.completed":
      return obj.mode === "subscription" && typeof obj.subscription === "string" ? obj.subscription : undefined;
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return typeof obj.id === "string" ? obj.id : undefined;
  }
  return undefined;
}

function targetName(event: StripeEvent, sub: Subscription): string | undefined {
  const ref = event.data.object.client_reference_id;
  return (typeof ref === "string" ? ref : undefined) ?? sub.metadata?.name ?? findNameBySubscription(sub.id)?.name;
}

export async function handleStripeEvent(event: StripeEvent): Promise<HandleResult> {
  if (billingEventSeen(event.id)) return { outcome: "duplicate" };
  const subId = subscriptionIdOf(event);
  if (!subId) {
    recordBillingEvent(event.id, event.type);
    return { outcome: "ignored", detail: "not a grant event" };
  }

  // Network call outside the transaction; Stripe's current state wins.
  const sub = await getSubscription(subId);
  if (!isGrantSubscription(sub)) {
    recordBillingEvent(event.id, event.type);
    return { outcome: "ignored", detail: `subscription ${sub.id} is not for the grant price` };
  }
  const name = targetName(event, sub);
  if (!name) throw new RetryLater(`subscription ${sub.id} has no matching name yet`);
  if (!getName(name)) {
    // The name was released (or never existed): nothing to grant or revoke.
    recordBillingEvent(event.id, event.type);
    return { outcome: "ignored", detail: `@${name} no longer exists` };
  }
  // A known name bound to a different subscription must not be overwritten.
  const bound = getName(name)!.stripeSubscription;
  if (bound && bound !== sub.id) {
    const current = await getSubscription(bound).catch(() => undefined);
    if (current && ["active", "trialing", "past_due"].includes(current.status)) {
      recordBillingEvent(event.id, event.type);
      return { outcome: "ignored", detail: `@${name} is paid by ${bound}; ${sub.id} not applied` };
    }
  }

  return getDb().transaction(() => {
    if (billingEventSeen(event.id)) return { outcome: "duplicate" as const };
    const r = applySubscription(name, {
      id: sub.id,
      customer: sub.customer,
      status: sub.status,
      currentPeriodEnd: periodEnd(sub),
    });
    if (!r.ok) throw new RetryLater(`@${name}: ${r.error}`);
    recordBillingEvent(event.id, event.type);
    return { outcome: "applied" as const, detail: `@${name} is ${r.status} (subscription ${sub.status})` };
  })();
}
