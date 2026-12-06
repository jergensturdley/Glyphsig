# Sealpost offline client

Zero-dependency Node CLI for signing and verifying files with Sealpost
Ed25519 registry keys. Works fully offline — no server call needed.

## Install

The client is a single file with no dependencies. Copy `sealpost.js`
anywhere and run it with Node 18+:

```
node sealpost.js <command> [options]
```

Or make it executable and put it on your PATH:

```
chmod +x sealpost.js
./sealpost.js keygen
```

## Commands

### Generate a keypair

```
node sealpost.js keygen
```

Prints `{ publicKey, privateKey }` as base64. The private key is what you
store at signup and use to sign. The public key goes in the registry.

### Sign a file

```
node sealpost.js sign \
  --name alice \
  --key <base64-private-key> \
  --file ./report.pdf \
  --ext report \
  --out ./report.pdf.seal
```

- `--name` — your @name (the `@` is optional)
- `--key` — base64 Ed25519 private key (32 raw bytes), shown once at signup
- `--file` — path to the file to sign
- `--ext` — optional extension you own (signs as `report.alice`)
- `--out` — optional sidecar path (default: `<file>.seal`)

Writes a `.seal` sidecar (JSON) next to the file and prints the record.
Ship the `.seal` alongside the file.

### Verify a file

```
node sealpost.js verify \
  --name alice \
  --key <base64-public-key> \
  --file ./report.pdf \
  --ext report
```

- Reads the signature from `--sidecar <path>` or the default `<file>.seal`,
  or pass `--signature <base64>` directly.
- Exit codes: `0` valid, `1` error, `2` signature mismatch.

## Canonical payload

The signature is an Ed25519 signature over this exact payload, so the
offline client, the web dashboard, and the server all interoperate:

```
sealpost/v1
<signer>
[.<extension>]
<sha256-of-file-hex>
<file bytes>
```

The header line is `sealpost/v1\n<signer>\n[.<extension>]\n<digest>\n`,
followed by the raw file bytes. The digest binds the file; the signer and
extension bind the identity.

## .seal sidecar format

```json
{
  "signature": "<base64 Ed25519 signature>",
  "publicKey": "<base64 raw Ed25519 public key>",
  "signer": "@alice",
  "extension": "report",
  "payloadSha256": "<hex sha256 of the file>",
  "createdAt": "2026-12-06T00:00:00.000Z"
}
```

## Offline verification

Verification needs only the public key — no registry server. If you have
the signer's public key (from the registry, or distributed out-of-band),
you can verify any file offline:

```
node sealpost.js verify --name alice --key <pub> --file ./report.pdf --ext report
```