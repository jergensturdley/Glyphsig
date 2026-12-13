import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Docs · Glyphsig",
  description:
    "Glyphsig API reference: name registration, extensions, Ed25519 signing and verification.",
};

const ENDPOINTS = [
  {
    method: "GET",
    path: "/api/config",
    body: "Instance settings: verify (smtp | console | off), registration (open | invite | closed), autoGrant.",
  },
  {
    method: "GET",
    path: "/api/check?name=<name>",
    body: "Availability of a name. Reserved names report reserved: true.",
  },
  {
    method: "POST",
    path: "/api/reserve",
    body: "Register a name. Body: { name, email, extensions[]?, publicKey?, keyBackup?, invite? }. Send your own Ed25519 publicKey (recommended); without one the server generates a keypair and returns the private key once without storing it. With verification on, the name stays pending until confirmed.",
  },
  {
    method: "POST",
    path: "/api/reserve/confirm",
    body: "Confirm a pending signup. Body: { name, code }. Activates the name and sets a session cookie.",
  },
  {
    method: "POST",
    path: "/api/reserve/resend",
    body: "Send a new signup code for a pending name. Body: { name }.",
  },
  {
    method: "POST",
    path: "/api/auth",
    body: "Start sign-in. Body: { name, email }. Sends a one-time code if they match; the answer is the same either way.",
  },
  {
    method: "POST",
    path: "/api/auth/confirm",
    body: "Finish sign-in. Body: { name, code }. Sets a session cookie.",
  },
  {
    method: "GET",
    path: "/api/auth/recover-key",
    body: "Signed in: returns your passphrase-encrypted key backup, which the browser decrypts.",
  },
  {
    method: "PUT",
    path: "/api/auth/key-backup",
    body: "Signed in: store or delete (null) your encrypted key backup. Body: { keyBackup }.",
  },
  {
    method: "GET",
    path: "/api/links/lookup?url=…",
    body: "Public, CORS-open: every signed statement about this exact link with a fresh verdict, plus how many other signed links exist on the host. For mail filters and browser extensions.",
  },
  {
    method: "GET",
    path: "/api/links/:id",
    body: "Public: one signed link statement, the exact signed text, public key, signature and verdict. Verify it yourself with any Ed25519 library.",
  },
  {
    method: "POST",
    path: "/api/auth/rotate-key",
    body: "Signed in: register a new public key. Body: { publicKey, keyBackup?, compromised? }. Old signatures keep verifying as an earlier key unless compromised is true, which revokes them. Other sessions are signed out.",
  },
  {
    method: "GET",
    path: "/api/registry?name=<name>",
    body: "Registry entry: hold status, public key, owned extensions. Without ?name, returns aggregate counts.",
  },
  {
    method: "GET",
    path: "/api/extensions?ext=<ext>",
    body: "Ownership lookup for a custom file extension.",
  },
  {
    method: "POST",
    path: "/api/sign",
    body: "Server-side signing for scripts. Body: { name, privateKeyB64, content | contentB64, extension? }. The key crosses the network; the desk and CLI sign locally instead.",
  },
  {
    method: "PUT",
    path: "/api/sign",
    body: "Verify. Body: { signer, content | contentB64, signatureB64, extension? }. Returns ok plus status and granted, since a hold is not ownership.",
  },
];

export default function DocsPage() {
  return (
    <div className="mx-auto max-w-3xl px-5 pt-14 sm:px-6">
      <h1 className="font-display text-3xl sm:text-4xl">Docs</h1>
      <p className="mt-4 text-[var(--ink-muted)]">
        All endpoints are JSON. Storage is a local SQLite file
        ({"data/registry.db"}, overridable with GLYPHSIG_DB).
      </p>

      <div className="mt-12 divide-y divide-[var(--line)]">
        {ENDPOINTS.map((e) => (
          <section key={e.path + e.method} className="py-6">
            <p className="font-mono-u text-sm">
              <span className="mr-2 inline-block min-w-12 rounded bg-[var(--ground-deep)] px-1.5 py-0.5 text-center text-xs text-[var(--oiii)]">
                {e.method}
              </span>
              {e.path}
            </p>
            <p className="mt-2 text-sm text-[var(--ink-muted)]">{e.body}</p>
          </section>
        ))}
      </div>

      <h2 className="font-display mt-14 text-2xl">
        Signature format
      </h2>
      <p className="mt-3 text-sm leading-6 text-[var(--ink-muted)]">
        Signatures are Ed25519 over a canonical payload:
      </p>
      <pre className="font-mono-u mt-4 overflow-x-auto rounded-lg border border-[var(--line)] bg-[var(--ground-deep)] p-4 text-sm">
{`glyphsig/v1
@name
[.extension]
<sha256-of-file-hex>
<file bytes>`}
      </pre>
      <p className="mt-4 text-sm leading-6 text-[var(--ink-muted)]">
        Verification needs only the signer&rsquo;s public key from the registry,
        with no server round-trip. A signature is bound to the signer, the
        extension (if any), and the exact file bytes; any change invalidates
        it.
      </p>

      <h2 className="font-display mt-14 text-2xl">
        Desk &amp; offline client
      </h2>
      <p className="mt-3 text-sm leading-6 text-[var(--ink-muted)]">
        The <Link href="/" className="link">desk on the home page</Link>{" "}
        signs and verifies files entirely in your browser; the private key
        never leaves the page. It downloads a{" "}
        <span className="font-mono-u">.seal</span> sidecar you ship alongside
        each file.
      </p>
      <p className="mt-3 text-sm leading-6 text-[var(--ink-muted)]">
        For offline use, the{" "}
        <span className="font-mono-u">client/glyphsig.js</span> CLI signs and
        verifies with the same canonical payload, zero dependencies:
      </p>
      <pre className="font-mono-u mt-4 overflow-x-auto rounded-lg border border-[var(--line)] bg-[var(--ground-deep)] p-4 text-sm">
{`# sign a file (writes <file>.seal)
node client/glyphsig.js sign --name alice --key <priv> --file ./doc.pdf

# verify offline (needs only the public key)
node client/glyphsig.js verify --name alice --key <pub> --file ./doc.pdf`}
      </pre>

      <h2 className="font-display mt-14 text-2xl">Self-hosting</h2>
      <p className="mt-3 text-sm leading-6 text-[var(--ink-muted)]">
        Set these environment variables before <span className="font-mono-u">npm start</span>.
        Pick the verification mode that fits the instance:
      </p>
      <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-[var(--ink-muted)]">
        <li>
          <span className="font-mono-u">GLYPHSIG_VERIFY=smtp</span> with{" "}
          <span className="font-mono-u">GLYPHSIG_SMTP_URL</span>: one-time codes by email. For public instances.
        </li>
        <li>
          <span className="font-mono-u">GLYPHSIG_VERIFY=console</span>: codes go to the server log and the operator
          passes them on, or approves with <span className="font-mono-u">npm run admin -- verify &lt;name&gt;</span>.
          For private instances without mail. This is the default when no SMTP server is configured.
        </li>
        <li>
          <span className="font-mono-u">GLYPHSIG_VERIFY=off</span>: name and email are enough to sign in. Only for a
          single user or a fully trusted network.
        </li>
        <li>
          <span className="font-mono-u">GLYPHSIG_REGISTRATION=open | invite | closed</span>, and{" "}
          <span className="font-mono-u">GLYPHSIG_AUTO_GRANT=1</span> to grant names as soon as they are verified.
        </li>
      </ul>
      <p className="mt-3 text-sm leading-6 text-[var(--ink-muted)]">
        See the README for the admin CLI, admin API and full option list.
      </p>

      <div className="mt-12 flex gap-4">
        <Link href="/" className="btn btn-primary">
          Open the desk
        </Link>
        <Link href="/registry" className="btn">
          Registry
        </Link>
      </div>
    </div>
  );
}
