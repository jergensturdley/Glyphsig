import { NextRequest, NextResponse } from "next/server";
import { getConfig } from "@/lib/config";
import { createInvoice, BtcpayError } from "@/lib/btcpay";
import { bad } from "@/lib/http";
import { crossOrigin, currentSession, notSignedIn } from "@/lib/session";

/**
 * POST /api/billing/crypto/checkout (signed in) -> { url } of a BTCPay invoice.
 * Held names buy a period; crypto-granted names extend theirs.
 */
export async function POST(req: NextRequest) {
  if (!getConfig().crypto) return bad("crypto payments are not enabled on this instance", 404);
  if (crossOrigin(req)) return bad("cross-origin request", 403);
  const s = currentSession(req);
  if (!s) return notSignedIn();
  if (s.reg.status === "pending") return bad("confirm your email first", 409);
  if (s.reg.status === "granted" && s.reg.grantSource !== "crypto")
    return bad(`@${s.reg.name} is already granted`, 409);
  try {
    const url = await createInvoice({ name: s.reg.name, email: s.reg.email, origin: req.nextUrl.origin });
    return NextResponse.json({ url });
  } catch (e) {
    console.error("[glyphsig] crypto checkout failed:", e);
    return bad(e instanceof BtcpayError ? "Crypto payments are unavailable right now." : "Checkout failed.", 502);
  }
}
