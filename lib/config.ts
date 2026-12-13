// Instance configuration, read from the environment on every call so tests
// and the admin CLI can change it without a restart.
//
//   SEALPOST_VERIFY        smtp | console | off
//                          How a user proves control of their email.
//                          smtp    - one-time code sent by email (SEALPOST_SMTP_URL)
//                          console - code printed to the server log; the operator
//                                    relays it (private instances without mail)
//                          off     - no proof; name + email is enough. Anyone who
//                                    knows the email can take the account. Only for
//                                    single-user or fully trusted instances.
//                          Default: smtp if SEALPOST_SMTP_URL is set, else console.
//   SEALPOST_SMTP_URL      smtp://user:pass@host:587 or smtps://user:pass@host:465
//   SEALPOST_MAIL_FROM     From address (default "Sealpost <no-reply@localhost>")
//   SEALPOST_REGISTRATION  open | invite | closed  (default open)
//   SEALPOST_AUTO_GRANT    1 = grant the name as soon as the email is verified
//   SEALPOST_ADMIN_TOKEN   enables /api/admin/* (Bearer token); unset = disabled
//   SEALPOST_TRUST_PROXY   1 = take the client IP from X-Forwarded-For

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
  const smtpUrl = env.SEALPOST_SMTP_URL?.trim() || undefined;
  let verify = pick<VerifyMode>(env.SEALPOST_VERIFY, ["smtp", "console", "off"], smtpUrl ? "smtp" : "console");
  // smtp without a server can't deliver anything; fall back so codes are still reachable.
  if (verify === "smtp" && !smtpUrl) verify = "console";
  return {
    verify,
    registration: pick<RegistrationMode>(env.SEALPOST_REGISTRATION, ["open", "invite", "closed"], "open"),
    autoGrant: flag(env.SEALPOST_AUTO_GRANT),
    smtpUrl,
    mailFrom: env.SEALPOST_MAIL_FROM?.trim() || "Sealpost <no-reply@localhost>",
    adminToken: env.SEALPOST_ADMIN_TOKEN?.trim() || undefined,
    trustProxy: flag(env.SEALPOST_TRUST_PROXY),
  };
}

/** The subset that is safe to show to anyone (drives the signup UI). */
export function publicConfig() {
  const c = getConfig();
  return { verify: c.verify, registration: c.registration, autoGrant: c.autoGrant };
}

let warned = false;
export function warnIfInsecure(): void {
  if (warned) return;
  warned = true;
  if (getConfig().verify === "off") {
    console.warn(
      "[sealpost] SEALPOST_VERIFY=off: sign-in needs only name + email. Anyone who " +
        "knows a user's email can take that account. Use only on a trusted, single-user instance.",
    );
  }
}
