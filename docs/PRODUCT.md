# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two audiences, weighted equally (confirmed):

- Individuals signing their own files: creators and developers who want anyone to be able to check that a file came from their @name and wasn't altered.
- Small teams running a private, self-hosted instance, where an operator manages invites, approvals and grants.

Recipients who only verify a file are a secondary audience: they arrive with a file and a `.seal` sidecar and need a yes/no answer.

## Product Purpose

Glyphsig is a name registry plus Ed25519 file signing. A person claims a @name, gets a keypair bound to it, signs files, and ships a `.seal` sidecar. Anyone can verify the file against the registry's public key for that name. Success: signing and verifying each feel like a single action.

## Positioning

The signature binds a human-readable @name (and optionally a custom extension like `report.@name`) to the exact file bytes, checked against an open, self-hostable registry. Keys are generated in the browser; the server never holds a readable private key.

## Operating Context

- Signing happens in the browser dashboard or with the zero-dependency CLI (`client/glyphsig.js`).
- Verification needs the file, its `.seal` sidecar, and the signer's public key from the registry.
- Instances run as public registries (email codes) or private ones (operator-relayed codes, invites, auto-grant). Operators use `npm run admin`.

## Capabilities and Constraints

- Names: 3-30 chars, lowercase letters, digits, single hyphens. Up to 10 custom extensions per name, one owner each.
- Statuses: pending (email unverified), held (verified, not granted), granted. A hold is not ownership; the UI must keep saying so where it matters.
- Verification modes: smtp, console, off. Registration: open, invite, closed. Both change the signup and sign-in flows.
- Keys: private key shown once at signup; optional passphrase-encrypted backup unlockable after sign-in; rotation invalidates old signatures.
- Stack: Next.js 16 App Router, React 19, Tailwind v4, SQLite. No third-party services, analytics, or hosted fonts at runtime beyond next/font.

## Brand Commitments

- Name: Glyphsig. Apache-2.0, no analytics, no tracking, self-hostable.
- Interaction commitment (user, confirmed): the core UX is one drop zone. Drop a file to sign it; drop a file plus its `.seal` to verify it.
- Theme commitment (user, confirmed): dark by default, with a light toggle.

## Evidence on Hand

No customers, testimonials, usage numbers or press. Do not invent any. Real content: the signature format, the API, the self-host modes, the README.

## Product Principles

- Signing and verifying are one gesture each; everything else is secondary.
- Never blur held and granted; say plainly what a result means.
- The private key is the user's alone; the UI should make that visible, not just claim it.
- Private-instance operators are first-class users, not an afterthought.
