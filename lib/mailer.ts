// Delivers one-time verification codes according to SEALPOST_VERIFY.
import { getConfig } from "./config.ts";

export type CodePurpose = "signup" | "signin";

export async function deliverCode(
  name: string,
  email: string,
  code: string,
  purpose: CodePurpose,
): Promise<void> {
  const cfg = getConfig();
  const subject =
    purpose === "signup" ? `Confirm @${name} on Sealpost` : `Your Sealpost sign-in code for @${name}`;
  const text =
    `Your code is ${code}\n\n` +
    `It expires in 10 minutes. If you didn't request it, ignore this email; ` +
    `nothing changes without the code.\n`;

  if (cfg.verify === "off") return;
  if (cfg.verify === "console") {
    console.log(`[sealpost] ${purpose} code for @${name} <${email}>: ${code} (expires in 10 min)`);
    return;
  }
  const nodemailer = await import("nodemailer");
  const transport = nodemailer.createTransport(cfg.smtpUrl!);
  await transport.sendMail({ from: cfg.mailFrom, to: email, subject, text });
}
