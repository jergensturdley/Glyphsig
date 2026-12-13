# Chrome Web Store listing: Glyphsig v{{version}}

Copy each block into the matching field of the developer dashboard
(https://chrome.google.com/webstore/devconsole). Files are in this folder.

## Package

Upload `glyphsig-extension-{{version}}.zip`.

## Store listing tab

**Name** (from the manifest): Glyphsig

**Summary** (from the manifest, 132 max):
See who vouches for a link before you trust it. Checks only when you ask.

**Description:**

```
Glyphsig tells you who vouches for a link before you open it, download from it, or type a password into it.

People and organisations claim a name on Glyphsig (like @yourbank) and sign the links they stand behind: download pages, login pages, invoices, announcements. Click the Glyphsig button, or right-click any link and choose "Check link with Glyphsig", and you see:

• Vouched for by @name: the link was signed by that name, with their note and how long the vouch lasts. The signature is checked inside your browser, not just taken from the server.
• No current vouch: it was signed once, but the signature was withdrawn, expired, or made with a key reported stolen.
• Nobody has vouched for this link: the normal case for most links. It is never shown as a warning.

It also catches common phishing tricks on its own, without asking any server:
• Lookalike addresses that mix alphabets, like a Cyrillic "а" in pаypal.com
• Links dressed up with an @, like paypal.com@evil.example, and where they really go
• Brand names placed in front of someone else's domain, like paypal.com.account-verify.example
• Bare IP addresses and unencrypted http links

Want to vouch for your own links? "Sign this link" opens Glyphsig with the address filled in. Signing happens on the website with a key made on your own device; the extension never holds keys or logins.

Private by design:
• Nothing runs on the pages you visit, and nothing is looked up until you click.
• Only the one address you check is sent, without cookies, and it is not stored.
• No analytics, no ads, no tracking.

Glyphsig is free and open source (Apache-2.0). You can run your own registry and point the extension at it in Settings.

Source: https://github.com/jergensturdley/Glyphsig
```

**Category:** Privacy & Security

**Language:** English

**Graphic assets:**
- Store icon: `store-icon-128.png`
- Screenshots (1280x800): `screenshot-1-vouched.png` to `screenshot-5-private.png`
- Small promo tile (440x280): `promo-small-440x280.png`
- Marquee promo tile (1400x560, optional): `promo-marquee-1400x560.png`

**Official URL:** https://glyphsig.dev (verify the domain in Google Search Console first, or leave blank)

**Homepage URL:** https://glyphsig.dev

**Support URL:** https://github.com/jergensturdley/Glyphsig/issues

## Privacy practices tab

**Single purpose:**

```
Check who has signed (vouched for) a web link, and warn about deceptive link addresses, when the user asks.
```

**Permission justifications:**

activeTab:
```
Reads the address of the current tab only when the user clicks the toolbar button, so it can be checked. No access to page content and no access without a click.
```

contextMenus:
```
Adds "Check link with Glyphsig" to the right-click menu on links, so a link can be checked before it is opened.
```

storage:
```
Remembers one setting: which Glyphsig registry to check against (glyphsig.dev by default, or a self-hosted one).
```

**Remote code:** No, I am not using remote code.

**Data usage:** tick **Web history** only, with this context: the single address the user chooses to check is sent to the registry to look it up. It is not stored or linked to the user. Leave every other category unticked.

Certify all three:
- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** https://glyphsig.dev/privacy

## Distribution tab

**Visibility:** Public (or Unlisted for a soft launch: only people with the link can install it)

**Regions:** All regions

## Test instructions (for the reviewer, under "Test instructions")

```
No account needed. Click the toolbar button on any web page, or right-click a link and choose "Check link with Glyphsig".
To see a vouched link: open https://github.com/jergensturdley/Glyphsig and click the button. It shows "Vouched for by @jhonniey".
To see warnings: right-click a link to https://xn--pypal-4ve.com/ or https://paypal.com@example.com/
```
