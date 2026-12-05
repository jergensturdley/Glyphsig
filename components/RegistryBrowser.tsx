"use client";

import { useEffect, useState } from "react";

type Summary = {
  names: { held: number; granted: number; released: number };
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

  useEffect(() => {
    fetch("/api/registry")
      .then((r) => r.json())
      .then(setSummary)
      .catch(() => setSummary(null));
  }, []);

  const lookup = async () => {
    setError(null);
    setEntry(null);
    const q = query.trim().toLowerCase().replace(/^@/, "");
    if (!q) return;
    const res = await fetch(`/api/registry?name=${encodeURIComponent(q)}`);
    if (res.status === 404) {
      setEntry({ available: true, name: `@${q}` });
      return;
    }
    if (!res.ok) {
      setError("lookup failed");
      return;
    }
    setEntry((await res.json()) as Entry);
  };

  return (
    <div className="mx-auto max-w-3xl px-6 py-20">
      <p className="label-caps">Registry</p>
      <h1 className="font-display mt-3 text-4xl font-bold">Look up a name</h1>

      {summary && (
        <p className="mt-4 text-sm text-[var(--ink-muted)]">
          {summary.names.held + summary.names.granted} names registered ·{" "}
          {summary.extensions} extensions owned
        </p>
      )}

      <div className="mt-8 flex gap-2">
        <input
          className="input-line font-mono-u"
          placeholder="@name"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && lookup()}
        />
        <button type="button" className="btn shrink-0" onClick={lookup}>
          Look up
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-[var(--danger)]">{error}</p>}

      {entry && (
        <div className="mt-8 border border-[var(--line)] bg-[var(--bg-raised)] p-6">
          {entry.available ? (
            <p className="text-[var(--success)]">
              {entry.name} is not in the registry.
            </p>
          ) : (
            <div className="space-y-3 text-sm">
              <p className="font-mono-u text-lg">{entry.name}</p>
              <p>
                Status: <span className="font-mono-u">{entry.status}</span>
              </p>
              {entry.publicKey && (
                <div>
                  <p className="label-caps">Public key (Ed25519)</p>
                  <p className="font-mono-u mt-1 break-all text-xs text-[var(--ink-muted)]">
                    {entry.publicKey}
                  </p>
                </div>
              )}
              {entry.extensions && entry.extensions.length > 0 && (
                <div>
                  <p className="label-caps">Owned extensions</p>
                  <p className="font-mono-u mt-1">
                    {entry.extensions.map((e) => `.${e}`).join(", ")}
                  </p>
                </div>
              )}
              {entry.createdAt && (
                <p className="text-xs text-[var(--ink-muted)]">
                  Registered {new Date(entry.createdAt).toUTCString()}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
