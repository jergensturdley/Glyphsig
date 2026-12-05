import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Docs — Sealpost",
  description:
    "Sealpost API reference: name registration, extensions, Ed25519 signing and verification.",
};

const ENDPOINTS = [
  {
    method: "GET",
    path: "/api/check?name=<name>",
    body: "Availability of a name against the registry.",
  },
  {
    method: "POST",
    path: "/api/reserve",
    body: "Register a name hold with optional extensions. Body: { name, email, extensions[] }. Returns holdId and the Ed25519 private key (once).",
  },
  {
    method: "GET",
    path: "/api/registry?name=<name>",
    body: "Registry entry: class, hold status, public key, owned extensions. Without ?name, returns aggregate counts.",
  },
  {
    method: "GET",
    path: "/api/extensions?ext=<ext>",
    body: "Ownership lookup for a custom file extension.",
  },
  {
    method: "POST",
    path: "/api/sign",
    body: "Sign content. Body: { name, privateKeyB64, content | contentB64, extension? }. The key must match the registry entry for the name.",
  },
  {
    method: "PUT",
    path: "/api/sign",
    body: "Verify. Body: { signer, content | contentB64, signatureB64, extension? }. Checks the registry public key, hold status, and extension binding.",
  },
];

export default function DocsPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-20">
      <p className="label-caps">Docs</p>
      <h1 className="font-display mt-3 text-4xl font-bold">API reference</h1>
      <p className="mt-4 text-[var(--ink-muted)]">
        All endpoints are JSON. Storage is a local SQLite file
        ({"data/registry.db"}, overridable with SEALPOST_DB).
      </p>

      <div className="mt-12 divide-y divide-[var(--line)]">
        {ENDPOINTS.map((e) => (
          <section key={e.path + e.method} className="py-6">
            <p className="font-mono-u text-sm">
              <span className="mr-2 border border-[var(--line)] px-1.5 py-0.5 text-xs">
                {e.method}
              </span>
              {e.path}
            </p>
            <p className="mt-2 text-sm text-[var(--ink-muted)]">{e.body}</p>
          </section>
        ))}
      </div>

      <h2 className="font-display mt-16 text-2xl font-bold">
        Signature format
      </h2>
      <p className="mt-3 text-sm leading-6 text-[var(--ink-muted)]">
        Signatures are Ed25519 over a canonical payload:
      </p>
      <pre className="font-mono-u mt-4 overflow-x-auto border border-[var(--line)] bg-[var(--bg-raised)] p-4 text-sm">
{`sealpost/v1
@name
[.extension]
<sha256-of-file-hex>
<file bytes>`}
      </pre>
      <p className="mt-4 text-sm leading-6 text-[var(--ink-muted)]">
        Verification needs only the signer&rsquo;s public key from the registry
        — no server round-trip. A signature is bound to the signer, the
        extension (if any), and the exact file bytes; any change invalidates
        it.
      </p>

      <div className="mt-12 flex gap-4">
        <Link href="/#signup" className="btn btn-primary">
          Sign up
        </Link>
        <Link href="/registry" className="btn">
          Registry
        </Link>
      </div>
    </div>
  );
}
