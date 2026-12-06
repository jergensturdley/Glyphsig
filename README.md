# Sealpost

Name registry and Ed25519 file signing. Apache-2.0.

Sign up places a hold on a @name (letters, numbers, hyphens, 3–30 chars),
mints an Ed25519 keypair whose private key is shown once, and records
optional custom file extensions you can sign files with. One owner per
extension.

## Stack

- Next.js 16 (App Router), React 19, TypeScript, Tailwind v4
- SQLite via better-sqlite3 (`data/registry.db`, gitignored; relocate with `SEALPOST_DB`)
- Ed25519 from node crypto — no third-party services, no analytics, no tracking

## Run

```bash
npm install
npm run dev     # http://localhost:3000
npm run build && npm start
```

## API

- `GET /api/check?name=<name>` — availability
- `POST /api/reserve` — `{ name, email, extensions[] }` → `{ holdId, privateKeyB64 }` (key shown once)
- `POST /api/auth` — sign in: `{ name, email }` → session cookie
- `GET /api/auth/session` — current session; `POST` signs out
- `GET /api/auth/recover-key` — hands the stored private key back to a signed-in session
- `POST /api/auth/rotate-key` — mints a fresh keypair for the signed-in registration (for lost/legacy keys)
- `GET /api/registry` / `GET /api/registry?name=<name>` — summary stats / single entry with public key and owned extensions
- `GET /api/extensions?ext=<ext>` — extension ownership; POST checks claimability
- `POST /api/sign` — `{ name, privateKeyB64, content | contentB64, extension? }` → signature record
- `PUT /api/sign` — verify: `{ signer, content | contentB64, signatureB64, extension? }`

## Sign-in & key recovery

Registered before? Sign in at the bottom of the home page with your name +
email. You land on the dashboard and your signing key loads automatically —
stored in page memory only, never on disk.

- Registrations created after the seed column shipped recover their key
  straight from the registry (the seed is stored server-side).
- Legacy registrations show a rotate panel: one click mints a fresh
  keypair, updates the registry, and shows the new private key once.
- Rotate is always available for signed-in users who lost their key. Old
  signatures stop verifying after rotation; verifiers always fetch the
  current public key from the registry.

## Signature format

Canonical payload, then Ed25519 sign:

```
sealpost/v1
<name>
[.<extension>]
<sha256-of-file-hex>
<file bytes>
```

Verification needs only the signer's public key from the registry. The
signature binds the name, the extension (if any), and the exact file bytes;
any change invalidates it.

## Storage

SQLite, single file. Tables: `names` (hold status, email, class, public key),
`extensions` (unique owner per extension), `keypairs`. A hold is not a grant
of ownership. `grant()` / `release()` exist in `lib/registry.ts` for the
verification flow (hold → granted); no HTTP endpoint yet.

## License

Apache-2.0. See LICENSE.
