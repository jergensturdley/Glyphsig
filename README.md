# Glyphsig

Name registry and Ed25519 file signing. Apache-2.0.

Signing up claims a @name (letters, numbers and single hyphens, 3-30 chars)
and records optional custom file extensions you can sign files with. One owner
per extension. The signing keypair is generated in your browser; the registry
stores only the public key, plus an optional copy of the private key encrypted
with a passphrase it never sees.

## Stack

- Next.js 16 (App Router), React 19, TypeScript, Tailwind v4
- SQLite via better-sqlite3 (`data/registry.db`, gitignored; relocate with `GLYPHSIG_DB`)
- Ed25519 from node crypto and WebCrypto. No third-party services, no analytics, no tracking
- nodemailer, only loaded when SMTP verification is on

## Run

```bash
npm install
npm run dev     # http://localhost:3000
npm run build && npm start
npm test        # registry, auth and crypto tests
```

## Self-hosting

All settings are environment variables, read at request time.

| Variable | Values | Default |
| --- | --- | --- |
| `GLYPHSIG_VERIFY` | `smtp`, `console`, `off` | `smtp` if `GLYPHSIG_SMTP_URL` is set, else `console` |
| `GLYPHSIG_SMTP_URL` | `smtp://user:pass@host:587`, `smtps://user:pass@host:465` | unset |
| `GLYPHSIG_MAIL_FROM` | From address | `Glyphsig <no-reply@localhost>` |
| `GLYPHSIG_REGISTRATION` | `open`, `invite`, `closed` | `open` |
| `GLYPHSIG_AUTO_GRANT` | `1` grants a name as soon as its email is verified | off |
| `GLYPHSIG_ADMIN_TOKEN` | enables `/api/admin/*` with `Authorization: Bearer <token>` | unset (admin API off) |
| `GLYPHSIG_TRUST_PROXY` | `1` reads client IP and scheme from `X-Forwarded-*` | off |
| `GLYPHSIG_DB` | SQLite path | `data/registry.db` |

### Account verification modes

Every signup and sign-in proves control of the email with a 6-digit code
(10 minute expiry, 5 attempts) unless verification is off. Unverified signups
stay `pending`, can't sign, and are dropped after 30 minutes.

- **`smtp`** (public instances): codes are emailed. If the mail server
  rejects a signup code, the signup is rolled back.
- **`console`** (private instances without mail): codes are printed to the
  server log. The operator passes them on, or skips the code with
  `npm run admin -- verify <name>`.
- **`off`** (single user or fully trusted LAN): name and email are enough to
  sign in. Anyone who knows a user's email can take that account, and the
  server logs a warning at startup.

Typical setups:

```bash
# Public registry
GLYPHSIG_SMTP_URL=smtps://glyphsig:secret@mail.example.com:465 \
GLYPHSIG_MAIL_FROM="Glyphsig <registry@example.com>" \
GLYPHSIG_TRUST_PROXY=1 npm start

# Private team instance, no mail server, invite-only, names granted on verify
GLYPHSIG_VERIFY=console GLYPHSIG_REGISTRATION=invite GLYPHSIG_AUTO_GRANT=1 npm start
npm run admin -- invite 5 "team"

# Just me, on my own machine
GLYPHSIG_VERIFY=off GLYPHSIG_AUTO_GRANT=1 npm start
```

### Signed links

A name can also vouch for URLs. Statements are signed in the browser with the
same key, stored by the registry, and shown at `/v/<id>`. Anyone can check a
link at `/links` without an account.

- **Endorse**: "@name vouches for this address" (your site, a real login or
  download page).
- **Snapshot**: the server fetches the link once (following redirects, refusing
  private addresses, 10 MB cap) and the signer signs its SHA-256. Anyone can
  re-fetch later and see "unchanged" or "changed".
- URLs are canonicalised first: lowercase host, no fragment, tracking
  parameters (`utm_*`, `fbclid`, `gclid`, ...) removed, and `user@host`
  addresses refused. Punycode (lookalike) hosts get a warning.
- Statements can expire and can be withdrawn. Rotating a key keeps everything
  signed with the old key valid ("earlier key"); rotating with "my old key was
  lost or stolen" revokes it, and every file and link it signed shows as
  untrusted.

Signed text (one field per line, each ending in `\n`):

```
glyphsig-link/v1
@name
endorse | snapshot
https://example.com/download
2026-12-13T14:30:00.000Z
<expires or empty>
<sha256 or empty>
<note or empty>
```

For mail filters and browser extensions, `GET /api/links/lookup?url=...` is
public and CORS-open: it returns every statement about that exact link with a
fresh verdict (`valid`, `revoked`, `expired`, `key-revoked`, `bad-signature`,
`signer-gone`), whether it is `vouched`, and how many other signed links exist
on the same host.

### Paid grants (Stripe)

Set `GLYPHSIG_STRIPE_SECRET_KEY`, `GLYPHSIG_STRIPE_WEBHOOK_SECRET` and
`GLYPHSIG_STRIPE_PRICE_ID` (a recurring price, e.g. $12/year) to charge for
grants. Claiming a name and signing stay free; a held name gets a
**Get granted** button that opens Stripe Checkout.

- In Stripe, create the product and yearly price, then a webhook endpoint at
  `https://<your-domain>/api/billing/webhook` for
  `checkout.session.completed`, `customer.subscription.created`,
  `customer.subscription.updated` and `customer.subscription.deleted`. Turn on
  the customer portal so people can update cards and cancel.
- Checkout turns on Stripe Tax (`automatic_tax`) and asks only for the address
  parts tax needs (country, plus ZIP/postal code where required), so set up
  Stripe Tax (head office, registrations, product tax code) before going live.
  Make the price tax-inclusive or tax-exclusive in Stripe.
- Or set `GLYPHSIG_STRIPE_MANAGED_PAYMENTS=1` to use Stripe Managed Payments:
  Stripe becomes the merchant of record and handles sales tax/VAT, fraud and
  buyer support, so you need no tax registrations. The product needs an eligible
  digital tax code. Checkout then uses a preview API version; other calls don't.

### Paid grants (crypto, BTCPay Server)

Set `GLYPHSIG_BTCPAY_URL`, `GLYPHSIG_BTCPAY_STORE_ID`, `GLYPHSIG_BTCPAY_API_KEY`
and `GLYPHSIG_BTCPAY_WEBHOOK_SECRET` to add a **Pay with crypto** button
(Bitcoin, Lightning, Monero, or whatever your BTCPay store accepts). It works
alongside Stripe or on its own.

- Crypto grants are prepaid: each settled invoice grants the name for
  `GLYPHSIG_CRYPTO_PERIOD_DAYS` (365). Paying again adds a period on top of the
  paid-through date. Wallets can't be charged automatically, so there is no
  subscription; the holder clicks **Add a year** to renew.
- A lapsed crypto grant stays granted for `GLYPHSIG_CRYPTO_GRACE_DAYS` (14),
  then returns to `held`.
- In BTCPay: create a store, enable the wallets you want (the Monero plugin for
  XMR), create a Greenfield API key with `btcpay.store.cancreateinvoice` and
  `btcpay.store.canviewinvoices`, and add a webhook to
  `https://<your-domain>/api/billing/crypto/webhook` for **An invoice has been
  settled**. Its secret is `GLYPHSIG_BTCPAY_WEBHOOK_SECRET`.
- Webhooks are signature-checked (`BTCPay-Sig`), the invoice is re-read from
  BTCPay before granting, and each invoice is applied once.
- Price defaults to `GLYPHSIG_CRYPTO_PRICE` 12.00 `GLYPHSIG_CRYPTO_CURRENCY` USD;
  BTCPay converts it to the coin at checkout. No tax is calculated on crypto
  payments; account for it yourself if you're registered.
- Payment grants the name. A canceled or unpaid subscription returns it to
  `held`; `past_due` keeps the grant while Stripe retries the card.
- Grants made by `npm run admin -- grant` are free and never touched by billing.
  `revoke` takes any grant back.
- Billing overrides `GLYPHSIG_AUTO_GRANT`. Set `GLYPHSIG_PUBLIC_URL` so Stripe
  returns buyers to the right host. `GLYPHSIG_PRICE_LABEL` is the text on the button.
- Webhooks are signature-checked, deduplicated by event id, and retried by
  Stripe if processing fails.

### Deploy to a VPS

`deploy/` targets a fresh Ubuntu 24.04 or Debian 12 server (2 GB RAM or more,
since it builds on the box): Node 24, Caddy for HTTPS, systemd, nightly
SQLite backups.

```bash
# once: installs everything and writes /etc/glyphsig.env with a random admin token
deploy/deploy.sh setup root@203.0.113.7 glyphsig.example.com you@example.com
# point DNS at the server, edit /etc/glyphsig.env (SMTP, Stripe), then ship HEAD:
deploy/deploy.sh root@203.0.113.7
```

Each deploy builds into a new release directory, switches `current`,
restarts, health-checks `/api/config`, and rolls back automatically if the
check fails. The last three releases are kept.

On the server:

- `glyphsig-admin list` (or any admin command) runs with the service's settings
- `journalctl -u glyphsig -f` shows logs, and the codes in `console` mode
- backups: `/var/lib/glyphsig/backups`, 14 kept, integrity-checked. Copy them
  off the box too.

Rate limits are in-memory and per process. `next start` does not expose the
client IP, so without a reverse proxy and `GLYPHSIG_TRUST_PROXY=1` all
visitors share one (larger) bucket; per-name limits still apply. Session
cookies are marked `Secure` when the request arrived over HTTPS, so plain-HTTP
LAN instances work.

### Admin

The CLI works directly on the database: no token, no running server.

```
npm run admin -- list [pending|held|granted]
npm run admin -- verify <name>        # approve a pending signup without its code
npm run admin -- grant <name>         # held -> granted (free)
npm run admin -- revoke <name>        # granted -> held
npm run admin -- release <name>       # delete it and free its extensions
npm run admin -- invite [count] [note]
npm run admin -- invites
npm run admin -- revoke-invite <code>
npm run admin -- purge-pending
npm run admin -- purge-plaintext-keys # erase pre-0.2 server-stored keys
npm run admin -- config
```

With `GLYPHSIG_ADMIN_TOKEN` set, the same actions are available over HTTP:

- `GET /api/admin/names[?status=]`
- `POST /api/admin/names` with `{ action: "verify" | "grant" | "revoke" | "release", name }`
- `GET /api/admin/invites`, `POST /api/admin/invites` with `{ count?, note? }`, `DELETE /api/admin/invites` with `{ code }`

## API

- `GET /api/config`: verification mode, registration policy, auto-grant
- `GET /api/check?name=<name>`: availability
- `POST /api/reserve`: `{ name, email, extensions[]?, publicKey?, keyBackup?, invite? }`. Without `publicKey` the server generates a keypair and returns `privateKeyB64` once; it is not stored
- `POST /api/reserve/confirm`: `{ name, code }`, activates a pending signup and sets a session cookie
- `POST /api/reserve/resend`: `{ name }`, new signup code
- `POST /api/auth`: `{ name, email }`, sends a sign-in code (same answer whether or not they match). With verification off, signs in directly
- `POST /api/auth/confirm`: `{ name, code }`, sets a session cookie
- `GET /api/auth/session`: current session; `POST` signs out
- `GET /api/auth/recover-key`: signed in, returns the encrypted `keyBackup`
- `PUT /api/auth/key-backup`: signed in, `{ keyBackup | null }`
- `POST /api/auth/rotate-key`: signed in, `{ publicKey, keyBackup? }`. Signs out other sessions
- `GET /api/registry` / `GET /api/registry?name=<name>`: counts / single entry with public key and extensions
- `GET /api/extensions?ext=<ext>`: extension ownership; POST checks claimability
- `POST /api/sign`: `{ name, privateKeyB64, content | contentB64, extension? }`, server-side signing for scripts (10 MB cap)
- `POST /api/billing/checkout`, `POST /api/billing/portal`: signed in, return a Stripe URL
- `POST /api/billing/webhook`: Stripe events (signature required)
- `POST /api/billing/crypto/checkout`: signed in, returns a BTCPay invoice URL
- `POST /api/billing/crypto/webhook`: BTCPay events (signature required)
- `GET /api/links/lookup?url=`: public, CORS-open; statements about a link
- `GET /api/links/:id`: public; one statement, its signature and a fresh verdict
- `POST /api/links/:id/check`: public; re-fetch a snapshot and compare
- `GET|POST /api/links`, `DELETE /api/links/:id`, `POST /api/links/snapshot`: signed in
- `GET /api/registry?name=` now includes `previousKeys` (retired keys, `revoked` flag)
- `PUT /api/sign`: verify `{ signer, content | contentB64, signatureB64, extension? }` → `{ ok, status, granted }`

## Keys

- The browser generates the keypair at signup and shows the private key once.
- An optional passphrase encrypts a backup (PBKDF2-SHA256, 600k iterations,
  AES-256-GCM) before it leaves the browser. After signing in, the dashboard
  fetches the backup and unlocks it with the passphrase.
- Lost key and no backup: rotate on the desk. Files and links signed with the
  old key keep verifying as signed with an earlier key. If the old key may be in
  someone else's hands, tick "lost or stolen" when rotating: everything it
  signed then shows as untrusted.
- Registrations from before 0.2 had their private key stored server-side in
  plaintext. The dashboard prompts those users to encrypt it or remove the
  server copy. `npm run admin -- purge-plaintext-keys` erases all of them at once.

## Signature format

Canonical payload, then Ed25519 sign:

```
glyphsig/v1
<name>
[.<extension>]
<sha256-of-file-hex>
<file bytes>
```

Verification needs only the signer's public key from the registry. The
signature binds the name, the extension (if any), and the exact file bytes;
any change invalidates it.

## Storage

SQLite, single file. Tables: `names` (status, email, public key, encrypted key
backup), `extensions` (unique owner per extension), `sessions`, `auth_codes`
(hashed one-time codes), `invites`. Statuses: `pending` (email not verified),
`held` (verified, not granted), `granted`. A hold is not a grant of ownership.

## License

Apache-2.0. See LICENSE.
