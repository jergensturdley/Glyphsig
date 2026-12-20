# Glyphsig

Sign files and links with your @name; anyone can check them. Live at [glyphsig.dev](https://glyphsig.dev).

![Glyphsig home: drop a file to sign it, or a file and its .seal to verify it](docs/img/home-dark.png)

## What it does

- **Name registry.** Claim a @name and optional custom file extensions (one owner per extension).
- **Signing in the browser.** Ed25519 keys are made in your browser. Signing a file gives a small `.seal` sidecar. The registry keeps only the public key and, if you want, a passphrase-encrypted backup.
- **Verify without an account.** Drop a file and its `.seal` to get Valid or Altered, plus whether the name is granted.
- **Signed links.** Vouch for a URL or snapshot its contents. Anyone can check a link at `/links`; a public lookup API serves mail filters and the [Chrome extension](extension/README.md).
- **Self-hostable.** SQLite, no analytics, no required third-party services. Email codes, invites, an admin CLI, and optional paid grants via Stripe or BTCPay.

| Signed | Verified |
| --- | --- |
| ![A file signed as @demo, with its star-field plate and .seal](docs/img/sign-dark.png) | ![The same file verified as Valid](docs/img/verify-light.png) |

<img src="docs/img/extension-popup.png" alt="Extension popup warning that the address only pretends to be paypal.com" width="380">

## Quick start

Needs Node 24 (what `deploy/` installs).

```bash
npm install
GLYPHSIG_VERIFY=off GLYPHSIG_AUTO_GRANT=1 npm run dev   # http://localhost:3000
```

With verification off, a name and email are enough to sign in: fine for local
work only. Without it, sign-in codes print to the server log
(`GLYPHSIG_VERIFY=console`, the default when no SMTP is set). The database is
`data/registry.db` (gitignored); set `GLYPHSIG_DB` to move it.

Production: `npm run build && npm start`. All configuration is environment
variables; see [docs/self-hosting.md](docs/self-hosting.md).

## Docs

| Page | Covers |
| --- | --- |
| [Self-hosting](docs/self-hosting.md) | Environment variables, verification modes, admin CLI and API |
| [Deploy](docs/deploy.md) | VPS setup with Caddy, systemd, backups and automatic rollback |
| [Payments](docs/payments.md) | Paid grants via Stripe (incl. Managed Payments) and BTCPay Server |
| [Signed links](docs/signed-links.md) | Endorse and snapshot statements, URL canonicalisation, lookup API |
| [HTTP API](docs/api.md) | Public and signed-in endpoints |
| [Keys and format](docs/keys-and-format.md) | Key backup and rotation, signature payload, storage |
| [Chrome extension](extension/README.md) | Link checker, privacy, loading it unpacked |
| [Offline client](client/README.md) | Single-file Node CLI to sign and verify offline |
| [Design](docs/DESIGN.md), [Product](docs/PRODUCT.md) | Visual system and product brief |

## Stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind v4, SQLite via
better-sqlite3, Ed25519 from node crypto and WebCrypto. nodemailer loads only
when SMTP verification is on.

## Tests

```bash
npm test            # registry, auth, crypto, links, billing, extension
npm run lint
npm run ext:check   # extension package up to date?
```

## License

Apache-2.0. See [LICENSE](LICENSE).
