"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useKeyring } from "@/lib/use-keyring";
import { useInstanceConfig } from "@/lib/use-instance-config";
import KeyStrip from "@/components/KeyStrip";
import GrantBar from "@/components/GrantBar";
import Desk from "@/components/Desk";
import LinkSigner from "@/components/LinkSigner";
import ExtensionManager from "@/components/ExtensionManager";
import SignIn from "@/components/SignIn";
import SignupGate, { type ClaimDone } from "@/components/SignupGate";

type Tab = "claim" | "signin";

export default function Workbench() {
  const k = useKeyring();
  const cfg = useInstanceConfig();
  const [tab, setTab] = useState<Tab>("claim");
  const account = useRef<HTMLElement>(null);

  const showSignIn = useCallback(() => {
    setTab("signin");
    requestAnimationFrame(() => {
      account.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      setTimeout(() => document.getElementById("si-name")?.focus({ preventScroll: true }), 350);
    });
  }, []);

  const onNeedKey = useCallback(() => {
    if (k.state === "out") showSignIn();
  }, [k.state, showSignIn]);

  const claimed = async (d: ClaimDone) => {
    if (d.signedIn) await k.refresh();
    try {
      await k.adoptKey(d.privateKey, d.name);
    } catch {
      /* the key strip shows what is missing */
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const signedOut = k.state === "out" || (k.state === "ready" && !k.session);
  const [pendingSign, setPendingSign] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPendingSign(new URLSearchParams(window.location.search).get("sign"));
  }, []);

  return (
    <>
      <section className="mx-auto max-w-5xl px-5 pt-10 sm:px-6 sm:pt-14">
        <h1 className="font-display text-3xl sm:text-4xl">Sign a file with your name. Let anyone check it.</h1>
        <p className="mt-3 max-w-2xl text-pretty text-[var(--ink-2)]">
          Each file gets its own star field, drawn from its fingerprint. Change one byte and the sky changes.
        </p>
        <div className="mt-8 grid gap-3">
          {signedOut && pendingSign && (
            <p className="panel px-4 py-3 text-sm" role="status">
              Sign in to put your name to <span className="font-mono-u break-all">{pendingSign.slice(0, 200)}</span>.{" "}
              <button type="button" className="underline underline-offset-2" onClick={showSignIn}>
                Sign in
              </button>
            </p>
          )}
          <KeyStrip k={k} onSignIn={showSignIn} />
          <GrantBar k={k} cfg={cfg} />
          <ExtensionManager k={k} />
          <Desk k={k} onNeedKey={onNeedKey} />
          <LinkSigner k={k} />
        </div>
      </section>

      <section className="mx-auto mt-16 max-w-5xl px-5 sm:px-6">
        <dl className="grid gap-x-10 gap-y-6 border-t border-[var(--line)] pt-8 text-sm md:grid-cols-3">
          <div>
            <dt className="font-medium">Signing</dt>
            <dd className="mt-1 text-[var(--ink-2)]">
              Happens in your browser with your Ed25519 key. You get a small <span className="font-mono-u">.seal</span>{" "}
              file to send with the original.
            </dd>
          </div>
          <div>
            <dt className="font-medium">Checking</dt>
            <dd className="mt-1 text-[var(--ink-2)]">
              Drop the file and its seal. The signer&apos;s public key comes from the registry, never from the seal.
            </dd>
          </div>
          <div>
            <dt className="font-medium">Your key</dt>
            <dd className="mt-1 text-[var(--ink-2)]">
              Made on your device. The server keeps only the public half, plus an encrypted backup if you want one.
            </dd>
          </div>
        </dl>
      </section>

      {signedOut && (
        <section ref={account} id="account" className="mx-auto mt-16 max-w-5xl scroll-mt-24 px-5 sm:px-6">
          <div className="grid gap-8 md:grid-cols-[1fr_minmax(0,26rem)] md:gap-14">
            <div className="md:pt-4">
              <h2 className="font-display text-2xl sm:text-3xl">
                {tab === "claim" ? "Claim your @name" : "Welcome back"}
              </h2>
              <p className="mt-3 max-w-md text-[var(--ink-2)]">
                {tab === "claim"
                  ? "One name, one key. Add extensions like report.@you if you want separate signing identities."
                  : "Sign in to unlock your key backup and sign with your name."}
              </p>
              {cfg && cfg.registration === "invite" && tab === "claim" && (
                <p className="hint mt-4">This instance is invite-only.</p>
              )}
            </div>
            <div className="panel p-5 sm:p-6">
              <div role="tablist" aria-label="Account" className="mb-6 grid grid-cols-2 gap-1 rounded-lg bg-[var(--ground-deep)] p-1">
                {(["claim", "signin"] as Tab[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={tab === t}
                    className={`rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                      tab === t ? "bg-[var(--plate-hi)] text-[var(--ink)] shadow-sm" : "text-[var(--ink-2)] hover:text-[var(--ink)]"
                    }`}
                    onClick={() => setTab(t)}
                  >
                    {t === "claim" ? "Claim a name" : "Sign in"}
                  </button>
                ))}
              </div>
              {tab === "claim" ? (
                <SignupGate cfg={cfg} onDone={claimed} />
              ) : (
                <SignIn
                  verify={cfg?.verify}
                  onSignedIn={async () => {
                    await k.refresh();
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                />
              )}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
