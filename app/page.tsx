import Link from "next/link";
import SignupGate from "@/components/SignupGate";

const FACTS = [
  {
    title: "Ed25519 signing",
    body: "Every registered name gets an Ed25519 keypair. Files are signed over a canonical payload that binds the signer, an optional extension, and the file's SHA-256.",
  },
  {
    title: "Public registry",
    body: "Names and their public keys live in a SQLite database you can inspect, back up, and serve yourself. Ownership of an extension is queryable by anyone.",
  },
  {
    title: "Verifiable offline",
    body: "A signature verifies against the registry's public key alone. No server call is needed to check that a file was signed by the name it claims.",
  },
  {
    title: "Apache-2.0",
    body: "The whole stack — registry, signing, web UI — is Apache-2.0. Fork it, self-host it, no telemetry.",
  },
];

export default function Home() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-6 pt-24 pb-16">
        <h1 className="font-display fadeup mt-4 max-w-3xl text-5xl font-bold leading-[1.05] md:text-7xl">
          Sealpost
        </h1>
        <p className="fadeup mt-6 max-w-xl text-lg text-[var(--ink-muted)]">
          Reserve a @name, sign files with the key bound to it, and let anyone
          verify the signature against a public registry.
        </p>
        <div className="fadeup mt-10 flex flex-wrap items-center gap-4">
          <Link href="#signup" className="btn btn-primary">
            Sign up
          </Link>
          <Link href="/docs" className="btn">
            Docs
          </Link>
        </div>
      </section>

      <section className="hairline">
        <div className="mx-auto grid max-w-6xl gap-10 px-6 py-20 md:grid-cols-2 lg:grid-cols-4">
          {FACTS.map((f, i) => (
            <div key={f.title}>
              <p className="font-mono-u text-xs text-[var(--ink-muted)]">
                {String(i + 1).padStart(2, "0")}
              </p>
              <h3 className="font-display mt-3 text-xl font-bold">{f.title}</h3>
              <p className="mt-3 text-sm leading-6 text-[var(--ink-muted)]">
                {f.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      <SignupGate />
    </>
  );
}
