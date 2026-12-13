import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import Link from "next/link";
import type { Metadata } from "next";
import LinkCard from "@/components/LinkCard";
import { getLink, publicLink, verifyLink } from "@/lib/links";
import type { PublicLink } from "@/lib/link-copy";

type Props = { params: Promise<{ id: string }> };

function load(id: string): PublicLink | null {
  const l = getLink(id);
  return l ? (publicLink(verifyLink(l)) as PublicLink) : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection(); // statements are live data: read per request
  const l = load((await params).id);
  if (!l) return { title: "Signed link not found · Sealpost" };
  const host = new URL(l.statement.url).hostname;
  return {
    title: `${l.statement.signer} vouches for ${host} · Sealpost`,
    description: l.statement.note ?? `A signed statement by ${l.statement.signer} about ${l.statement.url}`,
    robots: { index: false },
  };
}

async function Statement({ params }: Props) {
  await connection();
  const link = load((await params).id);
  if (!link) notFound();
  return (
    <div className="develop mt-3">
      <LinkCard link={link} />
    </div>
  );
}

export default function SignedLinkPage({ params }: Props) {
  return (
    <section className="mx-auto max-w-3xl px-5 pt-10 sm:px-6 sm:pt-14">
      <p className="label">Signed link</p>
      <Suspense fallback={<div className="plate mt-3 h-72" aria-busy="true" aria-label="Checking the signature" />}>
        <Statement params={params} />
      </Suspense>
      <p className="hint mt-6">
        Want to check another address? <Link className="link" href="/links">Check a link</Link>.
      </p>
    </section>
  );
}
