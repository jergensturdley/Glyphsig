// Instance configuration, read from the environment on every call so tests
// and the admin CLI can change it without a restart.
//
//   GLYPHSIG_VERIFY        smtp | console | off
//                          How a user proves control of their email.
//                          smtp    - one-time code sent by email (GLYPHSIG_SMTP_URL)
//                          console - code printed to the server log; the operator
//                                    relays it (private instances without mail)
//                          off     - no proof; name + email is enough. Anyone who
//                                    knows the email can take the account. Only for
//                                    single-user or fully trusted instances.
//                          Default: smtp if GLYPHSIG_SMTP_URL is set, else console.
//   GLYPHSIG_SMTP_URL      smtp://user:pass@host:587 or smtps://user:pass@host:465
//   GLYPHSIG_MAIL_FROM     From address (default "Glyphsig <no-reply@localhost>")
//   GLYPHSIG_REGISTRATION  open | invite | closed  (default open)
//   GLYPHSIG_AUTO_GRANT    1 = grant the name as soon as the email is verified
//   GLYPHSIG_ADMIN_TOKEN   enables /api/admin/* (Bearer token); unset = disabled
//   GLYPHSIG_TRUST_PROXY   1 = take the client IP from X-Forwarded-For
//   GLYPHSIG_PUBLIC_URL    https://glyphsig.example.com (Stripe return URLs)
//
// Paid grants (all three Stripe settings enable billing):
//   GLYPHSIG_STRIPE_SECRET_KEY      sk_live_... / sk_test_... (or a restricted key)
//   GLYPHSIG_STRIPE_WEBHOOK_SECRET  whsec_... for /api/billing/webhook
//   GLYPHSIG_STRIPE_PRICE_ID        price_... recurring price for one granted name
//   GLYPHSIG_PRICE_LABEL            shown in the UI, e.g. "$12/year"
//   GLYPHSIG_STRIPE_MANAGED_PAYMENTS 1 = Stripe is merchant of record (tax, fraud, buyer support)
//
// Crypto grants via BTCPay Server (all four enable it; prepaid, renewed by paying again):
//   GLYPHSIG_BTCPAY_URL             https://pay.example.com
//   GLYPHSIG_BTCPAY_STORE_ID        store id from BTCPay
//   GLYPHSIG_BTCPAY_API_KEY         Greenfield key with btcpay.store.cancreateinvoice + canviewinvoices
//   GLYPHSIG_BTCPAY_WEBHOOK_SECRET  secret of the webhook to /api/billing/crypto/webhook
//   GLYPHSIG_CRYPTO_PRICE           amount per period, default 12.00
//   GLYPHSIG_CRYPTO_CURRENCY        default USD
//   GLYPHSIG_CRYPTO_PERIOD_DAYS     days granted per payment, default 365
//   GLYPHSIG_CRYPTO_GRACE_DAYS      days a lapsed crypto grant stays granted, default 14
//   GLYPHSIG_CRYPTO_PRICE_LABEL     shown in the UI, default "$<price>/year"

import "./env.ts";
export type VerifyMode = "smtp" | "console" | "off";
export type RegistrationMode = "open" | "invite" | "closed";

export interface InstanceConfig {
  verify: VerifyMode;
  registration: RegistrationMode;
  autoGrant: boolean;
  smtpUrl?: string;
  mailFrom: string;
  adminToken?: string;
  trustProxy: boolean;
  publicUrl?: string;
  billing?: {
    secretKey: string;
    webhookSecret: string;
    priceId: string;
    priceLabel: string;
    apiBase: string;
    managedPayments: boolean;
  };
  crypto?: {
    url: string;
    storeId: string;
    apiKey: string;
    webhookSecret: string;
    amount: string;
    currency: string;
    periodDays: number;
    graceDays: number;
    priceLabel: string;
  };
}

function int(raw: string | undefined, fallback: number): number {
  const n = Number.parseInt((raw ?? "").trim(), 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function pick<T extends string>(raw: string | undefined, allowed: readonly T[], fallback: T): T {
  const v = (raw ?? "").trim().toLowerCase();
  return (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

function flag(raw: string | undefined): boolean {
  return /^(1|true|yes|on)$/i.test((raw ?? "").trim());
}

export function getConfig(): InstanceConfig {
  const env = process.env;
  const smtpUrl = env.GLYPHSIG_SMTP_URL?.trim() || undefined;
  let verify = pick<VerifyMode>(env.GLYPHSIG_VERIFY, ["smtp", "console", "off"], smtpUrl ? "smtp" : "console");
  // smtp without a server can't deliver anything; fall back so codes are still reachable.
  if (verify === "smtp" && !smtpUrl) verify = "console";
  return {
    verify,
    registration: pick<RegistrationMode>(env.GLYPHSIG_REGISTRATION, ["open", "invite", "closed"], "open"),
    autoGrant: flag(env.GLYPHSIG_AUTO_GRANT),
    smtpUrl,
    mailFrom: env.GLYPHSIG_MAIL_FROM?.trim() || "Glyphsig <no-reply@localhost>",
    adminToken: env.GLYPHSIG_ADMIN_TOKEN?.trim() || undefined,
    trustProxy: flag(env.GLYPHSIG_TRUST_PROXY),
    publicUrl: env.GLYPHSIG_PUBLIC_URL?.trim().replace(/\/+$/, "") || undefined,
    billing:
      env.GLYPHSIG_STRIPE_SECRET_KEY && env.GLYPHSIG_STRIPE_WEBHOOK_SECRET && env.GLYPHSIG_STRIPE_PRICE_ID
        ? {
            secretKey: env.GLYPHSIG_STRIPE_SECRET_KEY.trim(),
            webhookSecret: env.GLYPHSIG_STRIPE_WEBHOOK_SECRET.trim(),
            priceId: env.GLYPHSIG_STRIPE_PRICE_ID.trim(),
            priceLabel: env.GLYPHSIG_PRICE_LABEL?.trim() || "",
            // Overridable only so tests can point at a local fake.
            apiBase: env.GLYPHSIG_STRIPE_API_BASE?.trim() || "https://api.stripe.com",
            managedPayments: flag(env.GLYPHSIG_STRIPE_MANAGED_PAYMENTS),
          }
        : undefined,
    crypto:
      env.GLYPHSIG_BTCPAY_URL && env.GLYPHSIG_BTCPAY_STORE_ID && env.GLYPHSIG_BTCPAY_API_KEY && env.GLYPHSIG_BTCPAY_WEBHOOK_SECRET
        ? (() => {
            const amount = env.GLYPHSIG_CRYPTO_PRICE?.trim() || "12.00";
            return {
              url: env.GLYPHSIG_BTCPAY_URL.trim().replace(/\/+$/, ""),
              storeId: env.GLYPHSIG_BTCPAY_STORE_ID.trim(),
              apiKey: env.GLYPHSIG_BTCPAY_API_KEY.trim(),
              webhookSecret: env.GLYPHSIG_BTCPAY_WEBHOOK_SECRET.trim(),
              amount,
              currency: env.GLYPHSIG_CRYPTO_CURRENCY?.trim().toUpperCase() || "USD",
              periodDays: int(env.GLYPHSIG_CRYPTO_PERIOD_DAYS, 365) || 365,
              graceDays: int(env.GLYPHSIG_CRYPTO_GRACE_DAYS, 14),
              priceLabel: env.GLYPHSIG_CRYPTO_PRICE_LABEL?.trim() || `$${Number(amount)}/year`,
            };
          })()
        : undefined,
  };
}

/** The subset that is safe to show to anyone (drives the signup UI). */
export function publicConfig() {
  const c = getConfig();
  return {
    verify: c.verify,
    registration: c.registration,
    autoGrant: c.autoGrant && !c.billing && !c.crypto,
    billing: c.billing ? { priceLabel: c.billing.priceLabel } : null,
    crypto: c.crypto ? { priceLabel: c.crypto.priceLabel } : null,
  };
}

let warned = false;
export function warnIfInsecure(): void {
  if (warned) return;
  warned = true;
  const c = getConfig();
  if ((c.billing || c.crypto) && c.autoGrant) {
    console.warn("[glyphsig] GLYPHSIG_AUTO_GRANT is ignored while payments are on: names are granted by payment.");
  }
  if ((c.billing || c.crypto) && !c.publicUrl) {
    console.warn("[glyphsig] Set GLYPHSIG_PUBLIC_URL so payment pages can send buyers back to this instance.");
  }
  if (c.verify === "off") {
    console.warn(
      "[glyphsig] GLYPHSIG_VERIFY=off: sign-in needs only name + email. Anyone who " +
        "knows a user's email can take that account. Use only on a trusted, single-user instance.",
    );
  }
}
