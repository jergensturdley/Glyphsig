import Link from "next/link";
import ReserveRegistry from "@/components/ReserveRegistry";

const FEATURES = [
  {
    title: "Sealed with key-separated encryption",
    body: "Every SuperFile is encrypted with keys separated from the file itself. Nobody reads what you send — not us, not the recipient's provider, not anyone in between.",
  },
  {
    title: "Tracked",
    body: "You always know who opened your file, when, and from where. Shares leave a ledger entry you control.",
  },
  {
    title: "Revocable",
    body: "Unshare at any time. A revoked SuperFile stops answering — the file answers only to you.",
  },
  {
    title: "Carries your name",
    body: "Verified @name ownership means every file you send is unmistakably yours and verifiable anywhere.",
  },
];

export default function Home() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-6 pt-24 pb-16">
        <p className="label-caps fadeup">Wave 02 — early access</p>
        <h1 className="font-display fadeup mt-4 max-w-3xl text-5xl font-bold leading-[1.05] md:text-7xl">
          Trust. Control. Simplicity.
        </h1>
        <p className="fadeup mt-6 max-w-xl text-lg text-[var(--ink-muted)]">
          With SuperFile, every file you send carries your name — and answers
          only to you.
        </p>
        <div className="fadeup mt-10 flex flex-wrap items-center gap-4">
          <Link href="#reserve" className="btn btn-primary">
            Reserve your @name
          </Link>
          <Link href="/learn" className="btn">
            Learn more ›
          </Link>
        </div>
        <p className="fadeup mt-8 text-sm text-[var(--ink-muted)]">
          <span className="font-display text-2xl font-bold text-[var(--ink)]">
            $0
          </span>{" "}
          to verify. A card check that&rsquo;s never charged, never stored.
        </p>
      </section>

      <section className="hairline">
        <div className="mx-auto grid max-w-6xl gap-10 px-6 py-20 md:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f, i) => (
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

      <ReserveRegistry />

      <section className="hairline">
        <div className="mx-auto grid max-w-6xl gap-10 px-6 py-20 md:grid-cols-2">
          <div className="border border-[var(--line)] p-8">
            <p className="label-caps">Partner Program</p>
            <h3 className="font-display mt-3 text-2xl font-bold">
              Marquee Partner
            </h3>
            <p className="mt-3 text-sm text-[var(--ink-muted)]">
              Roll SuperFile out across your entire company — one console,
              verified file ownership for every person on your team.
            </p>
            <ul className="mt-4 space-y-1 text-sm text-[var(--ink-muted)]">
              <li>— Priority onboarding</li>
              <li>— Central admin console</li>
              <li>— Volume pricing</li>
            </ul>
            <Link href="/support" className="btn mt-6">
              Apply to partner
            </Link>
          </div>
          <div className="border border-[var(--line)] p-8">
            <p className="label-caps">Partner Program</p>
            <h3 className="font-display mt-3 text-2xl font-bold">Distributor</h3>
            <p className="mt-3 text-sm text-[var(--ink-muted)]">
              Bring SuperFile to many companies at once as a reseller or
              platform partner, managed from one program.
            </p>
            <ul className="mt-4 space-y-1 text-sm text-[var(--ink-muted)]">
              <li>— Reseller program</li>
              <li>— Co-branded onboarding</li>
              <li>— Portfolio management</li>
            </ul>
            <Link href="/support" className="btn mt-6">
              Become a distributor
            </Link>
          </div>
        </div>
        <div className="hairline">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-[var(--ink-muted)]">
            <span>Prefer to talk it through?</span>
            <span>
              Chat with the AI Specialist or call{" "}
              <a href="tel:8005577884" className="text-[var(--ink)] underline">
                (800) 557-7884
              </a>
            </span>
          </div>
        </div>
      </section>
    </>
  );
}
