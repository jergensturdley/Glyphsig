"use client";

import { useEffect, useRef, useState } from "react";
import type { Keyring } from "@/lib/use-keyring";
import type { PublicConfig } from "@/lib/use-instance-config";
import { IconCheck, IconWarn } from "@/components/icons";

async function go(url: string) {
  const res = await fetch(url, { method: "POST" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.url) throw new Error(data.error ?? "Billing is unavailable right now.");
  window.location.assign(data.url);
}

/** Held -> granted by payment, and the way back to Stripe to manage it. */
export default function GrantBar({ k, cfg }: { k: Keyring; cfg: PublicConfig | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [returning, setReturning] = useState<null | "success" | "cancel">(null);
  const polls = useRef(0);
  const s = k.session;

  // Back from Stripe: the webhook may land a moment after the redirect.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("billing");
    if (q !== "success" && q !== "cancel") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReturning(q);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  useEffect(() => {
    if (returning !== "success" || !s || s.status === "granted" || polls.current >= 10) return;
    const t = setTimeout(() => {
      polls.current++;
      void k.refresh();
    }, 1500);
    return () => clearTimeout(t);
  }, [returning, s, k]);

  if (!cfg?.billing || !s || s.status === "pending") return null;
  const price = cfg.billing.priceLabel;

  if (s.status === "granted") {
    if (!s.hasBilling && returning !== "success") return null;
    return (
      <div className="panel flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
        <IconCheck className="text-[var(--oiii)]" />
        <p className="min-w-0 flex-1">
          {returning === "success" ? (
            <>Payment received. <span className="font-mono-u">@{s.name}</span> is granted.</>
          ) : (
            <>
              <span className="font-mono-u">@{s.name}</span> is granted
              {s.paidUntil && s.grantSource === "billing" && (
                <span className="text-[var(--ink-2)]"> · renews {new Date(s.paidUntil).toLocaleDateString()}</span>
              )}
            </>
          )}
        </p>
        {s.hasBilling && (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await go("/api/billing/portal");
              } catch (e) {
                setError((e as Error).message);
                setBusy(false);
              }
            }}
          >
            Manage billing
          </button>
        )}
        {error && <p className="w-full text-[var(--halpha)]">{error}</p>}
      </div>
    );
  }

  return (
    <div className="panel flex flex-wrap items-center gap-3 border-[var(--sodium)] px-4 py-3 text-sm">
      <IconWarn className="text-[var(--sodium)]" />
      <p className="min-w-0 flex-1">
        {returning === "success" ? (
          <>Payment received. Granting <span className="font-mono-u">@{s.name}</span>…</>
        ) : (
          <>
            <span className="font-mono-u">@{s.name}</span> is held. Your signatures already verify; a grant tells
            everyone the name is confirmed yours.
          </>
        )}
      </p>
      {returning !== "success" && (
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await go("/api/billing/checkout");
            } catch (e) {
              setError((e as Error).message);
              setBusy(false);
            }
          }}
        >
          {busy ? "Opening checkout…" : price ? `Get granted · ${price}` : "Get granted"}
        </button>
      )}
      {returning === "cancel" && <p className="w-full text-[var(--ink-2)]">Checkout cancelled. Nothing was charged.</p>}
      {error && <p className="w-full text-[var(--halpha)]">{error}</p>}
    </div>
  );
}
