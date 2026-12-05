# superfile-clone

A clone of [superfile.com](https://superfile.com) — the "Secure File Sharing and
Unsharing" waitlist/registry site. Not to be confused with yorukot/superfile,
the terminal file manager.

Built with Next.js (App Router) + TypeScript + Tailwind v4.

## What's cloned

- Landing page: hero ("Trust. Control. Simplicity."), feature grid
  (key-separated encryption, tracking, revocation, name-bound files),
  $0-verification callout
- SuperFile Registry reservation flow (client component):
  - live `@name` availability check with debounce
  - name classes: Individual (free), Business ($100, trademark examination,
    company-size question), Institution (.gov/.mil email)
  - custom file extensions ($100 each, up to 10) with add/remove chips
  - running total, email capture, 18+/terms consent, hold confirmation
- Partner sections: Marquee Partner and Distributor
- Support page with AI-specialist disclosure and phone number
- Learn page (FAQ)
- API stubs (no database yet):
  - `GET /api/check?name=` — deterministic pseudo-availability check
  - `POST /api/reserve` — validates payload, mints a hold id, logs JSON

## Run

```bash
npm install
npm run dev        # http://localhost:3000
npm run build && npm start
```

## Backend registry (live, not stubbed)

SQLite-backed (`data/registry.db`, gitignored; `SUPERFILE_DB` env to relocate):

- `GET /api/check?name=` — real availability against the registry
- `POST /api/reserve` — atomic transaction: name hold + extension claims.
  Enforces class rules (institution needs .gov/.mil email, business needs
  company size + $100), max 10 extensions, $100 each, globally unique.
  Returns the name's Ed25519 private key exactly once.
- `GET /api/registry[?name=]` — summary stats or per-name lookup
  (class, hold status, public key, owned extensions)
- `GET /api/extensions?ext=` / `POST /api/extensions` — ownership lookup
  and claimability check
- `POST /api/sign` — signs file content (text or base64) with the name's
  registry key; rejects keys that don't match the registry entry.
  Canonical payload: `superfile/v1\n@name\n[.ext]\n<sha256>\n` + bytes.
- `PUT /api/sign` — verifies a signature against the registry public key.
  Fails for ungranted holds, unknown signers, tampered content, and
  extension-binding mismatches.
- `grant()` / `release()` exist in `lib/registry.ts` for the verification
  flow (hold -> granted); no HTTP endpoint yet by design.

## Not cloned (yet)

- Card verification checkout (the "never charged" flow)
- AI chat specialist widget
- The wider SuperFile brand family pages
- HTTP endpoints for grant/release and key rotation
