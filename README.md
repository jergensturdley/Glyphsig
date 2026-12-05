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
- `GET /api/registry` / `GET /api/registry?name=<name>` — summary stats / single entry with public key and owned extensions
- `GET /api/extensions?ext=<ext>` — extension ownership; POST checks claimability
- `POST /api/sign` — `{ name, privateKeyB64, content | contentB64, extension? }` → signature record
- `PUT /api/sign` — verify: `{ signer, content | contentB64, signatureB64, extension? }`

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
