import { NextRequest, NextResponse } from "next/server";
import { getConfig } from "@/lib/config";
import { createPortal } from "@/lib/stripe";
import { bad } from "@/lib/http";
import { crossOrigin, currentSession, notSignedIn } from "@/lib/session";

/** POST /api/billing/portal (signed in) -> { url } of the Stripe billing portal. */
export async function POST(req: NextRequest) {
  if (!getConfig().billing) return bad("billing is not enabled on this instance", 404);
  if (crossOrigin(req)) return bad("cross-origin request", 403);
  const s = currentSession(req);
  if (!s) return notSignedIn();
  if (!s.reg.stripeCustomer) return bad("no billing account for this name", 404);
  try {
    return NextResponse.json({ url: await createPortal(s.reg.stripeCustomer, req.nextUrl.origin) });
  } catch (e) {
    console.error("[glyphsig] portal failed:", e);
    return bad("Billing is unavailable right now.", 502);
  }
}
