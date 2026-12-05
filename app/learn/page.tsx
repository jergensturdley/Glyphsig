import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Learn — SuperFile",
  description: "How SuperFile works: key-separated encryption, tracking, revocation, and the name registry.",
};

const SECTIONS = [
  {
    q: "What is a SuperFile?",
    a: "A SuperFile is any file sealed with key-separated encryption and bound to a verified @name. The recipient can only open it while the sender allows it — and the sender can revoke access at any time.",
  },
  {
    q: "What does key-separated encryption mean?",
    a: "The decryption keys live apart from the encrypted payload. Separating keys from data means a leaked file alone is useless, and no single store holds everything needed to read it.",
  },
  {
    q: "What is tracking?",
    a: "Every share leaves a ledger entry: who received the file, whether it was opened, when, and from where. You see the history; you decide what stays.",
  },
  {
    q: "What does unsharing do?",
    a: "Unsharing revokes the SuperFile. It stops answering for that recipient — the content can no longer be opened, and the ledger records the revocation.",
  },
  {
    q: "How do names work?",
    a: "Names are held in the SuperFile Registry. One personal @name is free; business names are examined for trademark rights; institution names require an official .gov or .mil email. A reservation is a hold, not a grant of ownership.",
  },
  {
    q: "What are custom file extensions?",
    a: "Optional paid extensions ($100 each, up to 10) let you sign files as report.yourname — verifiable anywhere, one owner each.",
  },
];

export default function LearnPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-20">
      <p className="label-caps">Learn</p>
      <h1 className="font-display mt-3 text-4xl font-bold">
        How SuperFile works
      </h1>
      <div className="mt-12 divide-y divide-[var(--line)]">
        {SECTIONS.map((s) => (
          <section key={s.q} className="py-8">
            <h2 className="font-display text-xl font-bold">{s.q}</h2>
            <p className="mt-3 leading-7 text-[var(--ink-muted)]">{s.a}</p>
          </section>
        ))}
      </div>
      <div className="mt-8 flex gap-4">
        <Link href="/#reserve" className="btn btn-primary">
          Reserve your @name
        </Link>
        <Link href="/support" className="btn">
          Support
        </Link>
      </div>
    </div>
  );
}
