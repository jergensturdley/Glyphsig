"use client";

import { useEffect, useState } from "react";
import LinkCard, { HostLine } from "@/components/LinkCard";
import { IconWarn } from "@/components/icons";
import type { PublicLink } from "@/lib/link-copy";

interface Lookup {
  url: string;
  host: string;
  idn: boolean;
  statements: PublicLink[];
  vouched: boolean;
  sameHost: number;
}

/** Paste a link, see who vouches for it. Works signed out. */
export default function LinkLookup() {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Lookup | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (value: string) => {
    if (!value.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/links/lookup?url=${encodeURIComponent(value)}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "Could not check that link.");
      setRes(d);
    } catch (e) {
      setRes(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // /links?url=... checks straight away (for sharing and for other tools to link to).
  useEffect(() => {
    const u = new URLSearchParams(window.location.search).get("url");
    if (u) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setQ(u);
      void run(u);
    }
  }, []);

  const valid = res?.statements.filter((s) => s.verdict === "valid") ?? [];
  const other = res?.statements.filter((s) => s.verdict !== "valid") ?? [];

  return (
    <section className="mx-auto max-w-3xl px-5 pt-10 sm:px-6 sm:pt-14">
      <h1 className="font-display text-3xl sm:text-4xl">Check a link before you open it.</h1>
      <p className="mt-3 max-w-2xl text-[var(--ink-2)]">
        Paste an address to see who has signed their name to it. Nothing is opened or fetched.
      </p>
      <form
        className="mt-6 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(q);
        }}
      >
        <label htmlFor="lookup" className="sr-only">
          Link
        </label>
        <input
          id="lookup"
          className="field min-w-0 flex-1 font-mono-u"
          placeholder="https://example.com/download"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          inputMode="url"
        />
        <button className="btn btn-primary" disabled={busy || !q.trim()}>
          {busy ? "Checking…" : "Check"}
        </button>
      </form>
      {error && <p className="mt-3 text-[var(--halpha)]">{error}</p>}

      {res && (
        <div className="develop mt-8 grid gap-4">
          <div className="panel p-4">
            <p className="label mb-2">You asked about</p>
            <HostLine url={res.url} idn={res.idn} />
          </div>
          {valid.map((l) => (
            <LinkCard key={l.id} link={l} />
          ))}
          {!valid.length && (
            <div className="panel flex gap-3 p-5">
              <IconWarn className="mt-0.5 shrink-0 text-[var(--sodium)]" />
              <div>
                <p className="font-medium">Nobody here has vouched for this exact link.</p>
                <p className="mt-1 text-sm text-[var(--ink-2)]">
                  That doesn&apos;t make it unsafe; most links are never signed. But if a message claims to come from
                  someone who signs their links, this one isn&apos;t theirs.
                  {res.sameHost > 0 &&
                    ` ${res.sameHost} other signed link${res.sameHost === 1 ? " exists" : "s exist"} on ${res.host}.`}
                </p>
              </div>
            </div>
          )}
          {other.length > 0 && (
            <>
              <p className="label mt-2">No longer standing</p>
              {other.map((l) => (
                <LinkCard key={l.id} link={l} compact />
              ))}
            </>
          )}
        </div>
      )}
    </section>
  );
}
