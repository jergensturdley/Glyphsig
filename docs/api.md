# HTTP API

Admin endpoints (`/api/admin/*`) are listed in
[self-hosting.md](self-hosting.md#admin).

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
