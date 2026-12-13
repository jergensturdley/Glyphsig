"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Keyring } from "@/lib/use-keyring";
import { signText } from "@/lib/client-crypto";
import { canonicalizeUrl, cleanNote, MAX_NOTE, statementText, type LinkKind, type LinkStatement } from "@/lib/link-statement";
import { VERDICT, type PublicLink } from "@/lib/link-copy";
import { HostLine } from "@/components/LinkCard";
import { IconCopy, IconLink } from "@/components/icons";

const EXPIRY = [
  { label: "Never", days: 0 },
  { label: "30 days", days: 30 },
  { label: "1 year", days: 365 },
] as const;

async function json(url: string, init?: RequestInit) {
  const r = await fetch(url, { ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error ?? "Something went wrong.");
  return d;
}

/** Sign a statement about a URL in the browser, store it, list and withdraw your own. */
export default function LinkSigner({ k }: { k: Keyring }) {
  const [url, setUrl] = useState("");
  const [kind, setKind] = useState<LinkKind>("endorse");
  const [note, setNote] = useState("");
  const [days, setDays] = useState(0);
  const [busy, setBusy] = useState<null | string>(null);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ path: string; url: string; redirected: boolean } | null>(null);
  const [mine, setMine] = useState<PublicLink[]>([]);
  const [copied, setCopied] = useState(false);

  const signedIn = !!k.session;
  const ready = signedIn && k.state === "ready";

  const load = useCallback(async () => {
    if (!signedIn) return setMine([]);
    try {
      setMine((await json("/api/links")).links);
    } catch {
      /* list is a convenience */
    }
  }, [signedIn]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // ?sign=<url> (from the browser extension): fill in the link and bring the form into view.
  const handedOff = useRef(false);
  useEffect(() => {
    if (!signedIn || handedOff.current) return;
    const wanted = new URLSearchParams(window.location.search).get("sign");
    if (!wanted) return;
    handedOff.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(wanted.slice(0, 2048));
    const q = new URLSearchParams(window.location.search);
    q.delete("sign");
    window.history.replaceState(null, "", `${window.location.pathname}${q.size ? `?${q}` : ""}`);
    requestAnimationFrame(() => {
      document.getElementById("sign-link")?.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(() => document.getElementById("ls-note")?.focus({ preventScroll: true }), 400);
    });
  }, [signedIn]);

  let preview: ReturnType<typeof canonicalizeUrl> | null = null;
  try {
    preview = url.trim() ? canonicalizeUrl(url) : null;
  } catch {
    preview = null;
  }

  const submit = async () => {
    setError(null);
    setMade(null);
    try {
      let target = canonicalizeUrl(url).url;
      let sha256: string | undefined;
      let redirected = false;
      if (kind === "snapshot") {
        setBusy("Fetching the page…");
        const snap = await json("/api/links/snapshot", { method: "POST", body: JSON.stringify({ url: target }) });
        target = snap.url;
        sha256 = snap.sha256;
        redirected = snap.redirected;
      }
      setBusy("Signing…");
      const issued = new Date();
      const statement: LinkStatement = {
        signer: `@${k.session!.name}`,
        kind,
        url: target,
        issuedAt: issued.toISOString(),
        expiresAt: days ? new Date(issued.getTime() + days * 86400_000).toISOString() : undefined,
        sha256,
        note: cleanNote(note),
      };
      const signature = await signText(k.privateKey, statementText(statement));
      const r = await json("/api/links", { method: "POST", body: JSON.stringify({ statement, signature }) });
      setMade({ path: r.path, url: target, redirected });
      setUrl("");
      setNote("");
      void load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (!signedIn) return null;

  return (
    <section className="panel scroll-mt-24 p-5 sm:p-6" aria-labelledby="sign-link">
      <div className="flex items-center gap-2">
        <IconLink className="text-[var(--ink-2)]" />
        <h2 id="sign-link" className="font-medium">
          Sign a link
        </h2>
      </div>
      <p className="hint mt-1">
        Put your name to an address, so people can check a link really comes from you before they open it.
      </p>

      <form
        className="mt-4 grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className="block">
          <span className="label">Link</span>
          <input
            className="field mt-1 font-mono-u"
            placeholder="https://example.com/download"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        {preview && preview.url !== url.trim() && (
          <div className="text-sm">
            <span className="text-[var(--ink-2)]">Will be signed as</span>
            <HostLine url={preview.url} idn={preview.idn} />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {(["endorse", "snapshot"] as LinkKind[]).map((v) => (
            <button key={v} type="button" className="chip" aria-pressed={kind === v} onClick={() => setKind(v)}>
              {v === "endorse" ? "Vouch for the address" : "Vouch for what's there now"}
            </button>
          ))}
        </div>
        <p className="hint -mt-1">
          {kind === "endorse"
            ? "Good for your site, your profiles, a real login or download page."
            : "Fetches it once and signs its exact bytes. Best for downloads and documents; web pages change often."}
        </p>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <label className="block">
            <span className="label">Note (optional)</span>
            <input
              id="ls-note"
              className="field mt-1"
              placeholder="Official download for v2.3"
              value={note}
              maxLength={MAX_NOTE}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div>
            <span className="label">Expires</span>
            <div className="mt-1 flex gap-1">
              {EXPIRY.map((x) => (
                <button key={x.days} type="button" className="chip" aria-pressed={days === x.days} onClick={() => setDays(x.days)}>
                  {x.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn btn-primary" disabled={!ready || !preview || !!busy}>
            {busy ?? `Sign as @${k.session!.name}`}
          </button>
          {!ready && <span className="hint">Unlock or paste your key above to sign.</span>}
        </div>
        {error && <p className="text-[var(--halpha)]">{error}</p>}
      </form>

      {made && (
        <div className="develop mt-4 rounded-lg border border-[var(--oiii)] bg-[var(--oiii-ground)] p-4 text-sm">
          <p className="font-medium">Signed. Share this page so people can check the link:</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <a className="link font-mono-u break-all" href={made.path}>
              {typeof window === "undefined" ? made.path : `${window.location.origin}${made.path}`}
            </a>
            <button
              type="button"
              className="btn btn-ghost min-h-0 py-1 text-xs"
              onClick={async () => {
                await navigator.clipboard.writeText(`${window.location.origin}${made.path}`);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              <IconCopy size={14} /> {copied ? "Copied" : "Copy"}
            </button>
          </div>
          {made.redirected && (
            <p className="mt-2 text-[var(--ink-2)]">
              That link redirected, so the final address was signed: <span className="font-mono-u break-all">{made.url}</span>
            </p>
          )}
        </div>
      )}

      {mine.length > 0 && (
        <div className="mt-6 border-t border-[var(--line)] pt-4">
          <p className="label">Your signed links</p>
          <ul className="mt-2 divide-y divide-[var(--line)]">
            {mine.map((l) => {
              const v = VERDICT[l.verdict];
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                  <span className="w-20 shrink-0" style={{ color: v.tone }}>
                    {v.head}
                  </span>
                  <a className="link font-mono-u min-w-0 flex-1 truncate" href={`/v/${l.id}`} title={l.statement.url}>
                    {l.statement.url.replace(/^https:\/\//, "")}
                  </a>
                  <span className="text-[var(--ink-3)]">{l.statement.kind}</span>
                  {l.verdict === "valid" && (
                    <button
                      type="button"
                      className="btn btn-ghost min-h-0 py-1 text-xs"
                      onClick={async () => {
                        if (!confirm(`Withdraw your vouch for ${l.statement.url}?`)) return;
                        try {
                          await json(`/api/links/${l.id}`, { method: "DELETE" });
                          void load();
                        } catch (e) {
                          setError((e as Error).message);
                        }
                      }}
                    >
                      Withdraw
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
