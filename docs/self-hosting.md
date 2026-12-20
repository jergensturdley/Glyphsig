# Self-hosting

All settings are environment variables, read at request time. Payment
settings are in [payments.md](payments.md); server setup is in
[deploy.md](deploy.md).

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

Other variables:

| Variable | Use |
| --- | --- |
| `GLYPHSIG_PUBLIC_URL` | Public base URL, used for payment return links |
| `GLYPHSIG_SNAPSHOT_ALLOW_PRIVATE` | `1` lets link snapshots fetch private addresses (used by the tests) |

Older `SEALPOST_*` names still work: each fills the matching `GLYPHSIG_*` variable when that is unset.

## Account verification modes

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

## Rate limits and cookies

Rate limits are in-memory and per process. `next start` does not expose the
client IP, so without a reverse proxy and `GLYPHSIG_TRUST_PROXY=1` all
visitors share one (larger) bucket; per-name limits still apply. Session
cookies are marked `Secure` when the request arrived over HTTPS, so plain-HTTP
LAN instances work.

## Admin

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
