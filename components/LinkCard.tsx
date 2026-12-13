"use client";

import { useState } from "react";
import StarPlate, { catalogNumber, Fiducials } from "@/components/StarPlate";
import { IconAltered, IconCheck, IconCopy, IconWarn } from "@/components/icons";
import { KIND_TEXT, splitHost, VERDICT, verdictText, type PublicLink } from "@/lib/link-copy";

export function HostLine({ url, idn }: { url: string; idn?: boolean }) {
  const u = new URL(url);
  const [sub, owner] = splitHost(u.hostname);
  const rest = url.slice(url.indexOf(u.hostname) + u.hostname.length);
  return (
    <div className="min-w-0">
      <p className="font-mono-u break-all text-lg leading-snug">
        <span className="text-[var(--ink-3)]">{`${u.protocol}//`}</span>
        <span className="text-[var(--ink-2)]">{sub}</span>
        <span className="font-semibold text-[var(--ink)]">{owner}</span>
        <span className="text-[var(--ink-3)]">{rest}</span>
      </p>
      {(idn || u.hostname.split(".").some((l) => l.startsWith("xn--"))) && (
        <p className="mt-1 flex items-center gap-1.5 text-sm text-[var(--sodium)]">
          <IconWarn size={15} /> This address uses international characters. Check it isn&apos;t a lookalike.
        </p>
      )}
      {u.protocol === "http:" && (
        <p className="mt-1 text-sm text-[var(--sodium)]">Plain http: the page can be changed in transit.</p>
      )}
    </div>
  );
}

function Icon({ good, verdict }: { good: boolean; verdict: string }) {
  if (good) return <IconCheck size={26} />;
  return verdict === "expired" ? <IconWarn size={26} /> : <IconAltered size={26} />;
}

/** Full view of one signed link: verdict, address, signer, and a live re-check for snapshots. */
export default function LinkCard({ link, compact = false }: { link: PublicLink; compact?: boolean }) {
  const v = VERDICT[link.verdict];
  const s = link.statement;
  const [check, setCheck] = useState(link.lastCheck ? { outcome: link.lastCheck.outcome, at: link.lastCheck.at } : null);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const recheck = async () => {
    setChecking(true);
    setMessage(null);
    try {
      const r = await fetch(`/api/links/${link.id}/check`, { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "Could not check.");
      setCheck({ outcome: d.outcome, at: new Date().toISOString() });
      if (d.message) setMessage(d.message);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setChecking(false);
    }
  };

  const share = `${typeof window === "undefined" ? "" : window.location.origin}/v/${link.id}`;
  // A snapshot whose content has since changed: the vouch covers an older version only.
  const drifted = v.good && s.kind === "snapshot" && check?.outcome === "changed";
  const head = drifted ? "Changed since signed" : v.head;
  const tone = drifted ? "var(--sodium)" : v.tone;

  return (
    <article className={`plate relative ${compact ? "p-4" : "p-5 sm:p-7"}`}>
      {!compact && <Fiducials />}
      <div className={`grid gap-5 ${compact ? "" : "sm:grid-cols-[1fr_9rem]"}`}>
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-display text-3xl" style={{ color: tone }}>
            {drifted ? <IconWarn size={26} /> : <Icon good={v.good} verdict={link.verdict} />}
            {head}
          </p>
          <p className="mt-2 text-[var(--ink)]">{verdictText(link)}</p>
          <div className="mt-4">
            <HostLine url={s.url} />
          </div>
          {s.note && <p className="mt-3 border-l-2 border-[var(--line)] pl-3 text-[var(--ink-2)]">&ldquo;{s.note}&rdquo;</p>}
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-[var(--ink-2)]">Signer</dt>
            <dd className="font-mono-u">
              {s.signer}{" "}
              {link.signerStatus && (
                <span className={link.granted ? "text-[var(--oiii)]" : "text-[var(--sodium)]"}>
                  · {link.granted ? "granted" : "held, not yet granted"}
                </span>
              )}
            </dd>
            <dt className="text-[var(--ink-2)]">Kind</dt>
            <dd>{KIND_TEXT[s.kind]}</dd>
            <dt className="text-[var(--ink-2)]">Signed</dt>
            <dd>{new Date(s.issuedAt).toLocaleString()}</dd>
            {s.expiresAt && (
              <>
                <dt className="text-[var(--ink-2)]">Expires</dt>
                <dd>{new Date(s.expiresAt).toLocaleDateString()}</dd>
              </>
            )}
            {link.key === "earlier" && (
              <>
                <dt className="text-[var(--ink-2)]">Key</dt>
                <dd>An earlier key of {s.signer}, retired normally.</dd>
              </>
            )}
          </dl>
          {s.kind === "snapshot" && v.good && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button type="button" className="btn btn-ghost" onClick={recheck} disabled={checking}>
                {checking ? "Fetching…" : "Check it now"}
              </button>
              {check && (
                <span
                  className="text-sm"
                  style={{ color: check.outcome === "same" ? "var(--oiii)" : check.outcome === "changed" ? "var(--halpha)" : "var(--sodium)" }}
                >
                  {check.outcome === "same"
                    ? "Unchanged since it was signed."
                    : check.outcome === "changed"
                      ? "Changed since it was signed. The signer vouched for an earlier version."
                      : "Couldn't fetch it to compare."}
                  <span className="text-[var(--ink-3)]"> · {new Date(check.at).toLocaleString()}</span>
                </span>
              )}
              {message && <span className="text-sm text-[var(--ink-2)]">{message}</span>}
            </div>
          )}
        </div>
        {!compact && (
          <figure className="hidden sm:block">
            <div className="overflow-hidden rounded-lg border border-[var(--plate-edge)] bg-[var(--ground-deep)]">
              <StarPlate hash={link.plate} tone={v.good ? "var(--star)" : v.tone} className="block w-full" label="Star field for this statement" />
            </div>
            <figcaption className="font-mono-u mt-2 text-xs text-[var(--ink-3)]">Plate No. {catalogNumber(link.signature)}</figcaption>
          </figure>
        )}
      </div>
      {!compact && (
        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-[var(--line)] pt-4 text-sm">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={async () => {
              await navigator.clipboard.writeText(share);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            <IconCopy size={16} /> {copied ? "Copied" : "Copy this page's link"}
          </button>
          <a className="link" href={`/api/links/${link.id}`}>
            Raw statement (verify it yourself)
          </a>
          <span className="hint ml-auto">A vouch is a person&apos;s word, not a safety scan.</span>
        </div>
      )}
    </article>
  );
}
