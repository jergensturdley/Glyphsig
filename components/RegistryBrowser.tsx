"use client";

import { useEffect, useState } from "react";
import { IconCheck } from "@/components/icons";

type Summary = {
  names: { pending?: number; held: number; granted: number };
  extensions: number;
};

type Entry = {
  available: boolean;
  name: string;
  status?: string;
  publicKey?: string;
  extensions?: string[];
  createdAt?: string;
  grantedAt?: string | null;
};

export default function RegistryBrowser() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [query, setQuery] = useState("");
  const [entry, setEntry] = useState<Entry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("/api/registry")
      .then((r) => r.json())
      .then(setSummary)
      .catch(() => setSummary(null));
  }, []);

  const lookup = async () => {
    setError(null);
    setEntry(null);
    setCopied(false);
    const q = query.trim().toLowerCase().replace(/^@/, "");
    if (!q) return;
    try {
      const res = await fetch(`/api/registry?name=${encodeURIComponent(q)}`);
      if (res.status === 404) return setEntry({ available: true, name: `@${q}` });
      if (!res.ok) return setError("Lookup failed. Try again.");
      setEntry((await res.json()) as Entry);
    } catch {
      setError("Couldn't reach the registry.");
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-5 pt-14 sm:px-6">
      <h1 className="font-display text-3xl sm:text-4xl">Registry</h1>
      <p className="mt-3 text-[var(--ink-2)]">
        Look up a name to see its public key, status and extensions.
        {summary && (
          <>
            {" "}
            <span className="tabular">{summary.names.held + summary.names.granted}</span> names,{" "}
            <span className="tabular">{summary.names.granted}</span> granted,{" "}
            <span className="tabular">{summary.extensions}</span> extensions.
          </>
        )}
      </p>

      <form
        className="mt-8 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void lookup();
        }}
      >
        <span className="relative block flex-1">
          <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-[var(--ink-3)]">@</span>
          <input
            className="field font-mono-u pl-7"
            placeholder="name"
            aria-label="Name to look up"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </span>
        <button className="btn btn-primary shrink-0" disabled={!query.trim()}>
          Look up
        </button>
      </form>
      {error && <p className="mt-2 text-sm text-[var(--halpha)]">{error}</p>}

      {entry && (
        <div className="panel develop mt-6 p-5 sm:p-6">
          {entry.available ? (
            <p>
              <span className="font-mono-u">{entry.name}</span>{" "}
              <span className="text-[var(--ink-2)]">isn&apos;t registered. It may be free to claim.</span>
            </p>
          ) : (
            <div className="grid gap-4 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <p className="font-mono-u text-xl">{entry.name}</p>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    entry.status === "granted"
                      ? "bg-[var(--oiii-ground)] text-[var(--oiii)]"
                      : "bg-[var(--sodium-ground)] text-[var(--sodium)]"
                  }`}
                >
                  <span className="status-dot" /> {entry.status}
                </span>
              </div>
              {entry.publicKey && (
                <div>
                  <p className="label">Public key</p>
                  <div className="mt-1 flex items-start gap-2">
                    <p className="font-mono-u min-w-0 flex-1 break-all rounded-md bg-[var(--ground-deep)] px-3 py-2 text-xs text-[var(--ink-2)]">
                      {entry.publicKey}
                    </p>
                    <button
                      type="button"
                      className="btn shrink-0"
                      onClick={() => {
                        void navigator.clipboard?.writeText(entry.publicKey!);
                        setCopied(true);
                      }}
                    >
                      {copied ? <IconCheck size={16} /> : null}
                      {copied ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>
              )}
              {entry.extensions && entry.extensions.length > 0 && (
                <div>
                  <p className="label">Extensions</p>
                  <p className="mt-1 flex flex-wrap gap-2">
                    {entry.extensions.map((x) => (
                      <span key={x} className="chip font-mono-u cursor-default">
                        {x}.{entry.name}
                      </span>
                    ))}
                  </p>
                </div>
              )}
              {entry.createdAt && (
                <p className="text-[var(--ink-2)]">
                  Registered {new Date(entry.createdAt).toLocaleDateString()}
                  {entry.grantedAt ? `, granted ${new Date(entry.grantedAt).toLocaleDateString()}` : ""}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
