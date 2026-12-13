# Glyphsig for Chrome

See who vouches for a link before you trust it.

- **Toolbar button:** checks the page you're on.
- **Right-click a link:** "Check link with Glyphsig" checks it before you open it.
- **Warnings that need no server:** lookalike addresses that mix alphabets (`pаypal.com`), links dressed up with an `@` (`paypal.com@evil.example`), brand names in a subdomain (`paypal.com.account-verify.example`), bare IPs and plain http.
- **Sign this link:** opens your Glyphsig instance with the link filled in. Signing happens on the site, where your key lives; the extension never holds a key or a login.

## Privacy

Nothing runs on pages and nothing is looked up until you click the button or the menu item. Then the extension sends that one address to your registry (glyphsig.dev unless you change it in Settings) without cookies. Permissions: `activeTab`, `contextMenus`, `storage`. No host permissions.

## What it checks

The registry returns signed statements for the address. The extension rebuilds each statement's text, confirms it is about this exact address, and verifies the Ed25519 signature itself. A statement that fails here is shown as not genuine whatever the server said. That the key belongs to the named signer is still the registry's word.

"Nobody has vouched for this link" is the normal answer for most links, so it is never shown as a warning.

## Try it

1. Open `chrome://extensions` and turn on **Developer mode**.
2. **Load unpacked** and pick this `extension/` folder.
3. Pin Glyphsig from the puzzle-piece menu.

Requires Chrome 137 or later (Ed25519 in WebCrypto).

`lib.js` mirrors `lib/link-statement.ts`; `test/extension.test.ts` keeps them in step.
