#!/usr/bin/env node
// Glyphsig operator CLI. Works directly on the SQLite file, so it needs no
// admin token and no running server. Run from the project root:
//   npm run admin -- <command> [args]
// Honors GLYPHSIG_DB like the server does.
import {
  adminVerify,
  closeDb,
  createInvite,
  dbPath,
  getKeyMaterial,
  getName,
  grant,
  listExtensionsFor,
  listInvites,
  listNames,
  purgeExpiredPending,
  purgePlaintextSeeds,
  release,
  revokeGrant,
  revokeInvite,
  type HoldStatus,
} from "../lib/registry.ts";
import { getConfig } from "../lib/config.ts";

const HELP = `glyphsig admin

  list [pending|held|granted]   registrations (with email and verification)
  verify <name>                 approve a pending signup without its code
  grant <name>                  held -> granted (free, never revoked by billing)
  revoke <name>                 granted -> held
  release <name>                delete a registration and free its extensions
  invite [count] [note...]      mint single-use invite codes
  invites                       list invite codes
  revoke-invite <code>          delete an unused invite
  purge-pending                 drop expired unverified signups now
  purge-plaintext-keys          erase legacy server-stored private keys
  config                        show the effective instance settings
`;

function out(v: unknown) {
  console.log(typeof v === "string" ? v : JSON.stringify(v, null, 2));
}

function result(r: { ok: boolean; error?: string }, msg: string) {
  if (!r.ok) {
    console.error(`error: ${r.error}`);
    process.exitCode = 1;
  } else out(msg);
}

const [cmd, ...rest] = process.argv.slice(2);
const arg = (rest[0] ?? "").replace(/^@/, "").toLowerCase();

switch (cmd) {
  case "list": {
    const status = rest[0] as HoldStatus | undefined;
    const rows = listNames(status).map((n) => ({
      name: n.name,
      status: n.status,
      email: n.email,
      verified: n.emailVerifiedAt ? "yes" : "no",
      created: n.createdAt.slice(0, 19).replace("T", " "),
      exts: listExtensionsFor(n.name).map((e) => e.ext).join(","),
      grant: n.grantSource ?? "",
      paidUntil: n.paidUntil?.slice(0, 10) ?? "",
      legacyKey: getKeyMaterial(n.name).legacySeed ? "PLAINTEXT" : "",
    }));
    if (rows.length) console.table(rows);
    else out("no registrations");
    break;
  }
  case "verify":
    result(adminVerify(arg), `@${arg} verified`);
    break;
  case "grant":
    result(grant(arg), `@${arg} granted`);
    break;
  case "revoke":
    result(revokeGrant(arg), `@${arg} back to held`);
    break;
  case "release": {
    const n = getName(arg);
    if (n?.stripeSubscription && n.paidUntil && n.paidUntil > new Date().toISOString())
      console.error(`warning: @${arg} has a paid Stripe subscription (${n.stripeSubscription}); cancel it in Stripe.`);
    result(release(arg), `@${arg} released`);
    break;
  }
  case "invite": {
    const n = Number(rest[0]);
    const count = Number.isInteger(n) && n > 0 ? Math.min(n, 100) : 1;
    const note = (Number.isInteger(n) ? rest.slice(1) : rest).join(" ") || undefined;
    for (let i = 0; i < count; i++) out(createInvite(note));
    break;
  }
  case "invites": {
    const rows = listInvites();
    if (rows.length) console.table(rows);
    else out("no invites");
    break;
  }
  case "revoke-invite":
    result({ ok: revokeInvite(rest[0] ?? ""), error: "no unused invite with that code" }, "revoked");
    break;
  case "purge-pending":
    out(`removed ${purgeExpiredPending()} expired pending signups`);
    break;
  case "purge-plaintext-keys":
    out(`erased ${purgePlaintextSeeds()} plaintext keys`);
    break;
  case "config":
    out({
      db: dbPath(),
      ...getConfig(),
      adminToken: getConfig().adminToken ? "(set)" : "(unset)",
      smtpUrl: getConfig().smtpUrl ? "(set)" : "(unset)",
      billing: getConfig().billing
        ? { priceId: getConfig().billing!.priceId, priceLabel: getConfig().billing!.priceLabel, keys: "(set)" }
        : "(off)",
    });
    break;
  default:
    out(HELP);
    if (cmd && cmd !== "help") process.exitCode = 1;
}
closeDb();
