# Keys, signature format and storage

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
