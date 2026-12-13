import { NextRequest, NextResponse } from "next/server";
import { getConfig } from "@/lib/config";
import { createCheckout, StripeError } from "@/lib/stripe";
import { bad } from "@/lib/http";
import { crossOrigin, currentSession, notSignedIn } from "@/lib/session";

/** POST /api/billing/checkout (signed in) -> { url } of a Stripe Checkout page. */
export async function POST(req: NextRequest) {
  if (!getConfig().billing) return bad("billing is not enabled on this instance", 404);
  if (crossOrigin(req)) return bad("cross-origin request", 403);
  const s = currentSession(req);
  if (!s) return notSignedIn();
  if (s.reg.status === "granted") return bad(`@${s.reg.name} is already granted`, 409);
  if (s.reg.status === "pending") return bad("confirm your email first", 409);
  try {
    const url = await createCheckout({
      name: s.reg.name,
      email: s.reg.email,
      customer: s.reg.stripeCustomer,
      origin: req.nextUrl.origin,
    });
    return NextResponse.json({ url });
  } catch (e) {
    console.error("[glyphsig] checkout failed:", e);
    return bad(e instanceof StripeError ? "Payments are unavailable right now." : "Checkout failed.", 502);
  }
}
