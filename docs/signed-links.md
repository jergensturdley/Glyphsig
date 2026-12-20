# Signed links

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

The browser extension ([extension/README.md](../extension/README.md)) uses the
same lookup endpoint.
