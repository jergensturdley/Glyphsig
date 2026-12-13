"use client";

import { useState } from "react";
import { MIN_PASSPHRASE } from "@/lib/client-crypto";
import type { Keyring } from "@/lib/use-keyring";
import { IconKey, IconLock, IconWarn } from "@/components/icons";

type Panel = null | "paste" | "backup" | "rotate";

/** The key bay above the plate: who signs, and whether the key is in hand. */
export default function KeyStrip({ k, onSignIn }: { k: Keyring; onSignIn: () => void }) {
  const [panel, setPanel] = useState<Panel>(null);
  const [pass, setPass] = useState("");
  const [compromised, setCompromised] = useState(false);
  const [paste, setPaste] = useState("");
  const [pasteName, setPasteName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setPass("");
      setPaste("");
      setPanel(null);
      if (ok) setMsg({ tone: "ok", text: ok });
    } catch (e) {
      setMsg({ tone: "bad", text: (e as Error).message || "Something went wrong." });
    } finally {
      setBusy(false);
    }
  };

  const toggle = (p: Panel) => {
    setPanel((cur) => (cur === p ? null : p));
    setPass("");
    setMsg(null);
  };

  const who = k.signerName ? `@${k.signerName}` : null;
  const status = k.session?.status;

  return (
    <div className="panel px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={
              k.state === "ready"
                ? "text-[var(--oiii)]"
                : k.state === "legacy"
                  ? "text-[var(--sodium)]"
                  : "text-[var(--ink-3)]"
            }
          >
            {k.state === "locked" ? <IconLock /> : <IconKey />}
          </span>
          <p className="min-w-0 text-sm">
            {k.state === "checking" && <span className="text-[var(--ink-2)]">Checking your session…</span>}
            {k.state === "out" && (
              <>
                <span className="font-medium">Verifying needs no account.</span>{" "}
                <span className="text-[var(--ink-2)]">To sign, sign in or use your key.</span>
              </>
            )}
            {who && k.state !== "out" && k.state !== "checking" && (
              <>
                <span className="font-mono-u font-medium">{who}</span>
                {status && (
                  <span
                    className={`ml-2 text-xs ${status === "granted" ? "text-[var(--oiii)]" : "text-[var(--sodium)]"}`}
                  >
                    {status}
                  </span>
                )}
                <span className="ml-2 text-[var(--ink-2)]">
                  {k.state === "ready" && "· key ready, held in this tab only"}
                  {k.state === "locked" && "· key locked"}
                  {k.state === "none" && "· no key in this tab"}
                  {k.state === "legacy" && "· key loaded from an unencrypted server copy"}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {k.state === "out" && (
            <>
              <button type="button" className="btn btn-primary" onClick={onSignIn}>
                Sign in
              </button>
              <button type="button" className="btn" onClick={() => toggle("paste")} aria-expanded={panel === "paste"}>
                Use a key
              </button>
            </>
          )}

          {k.state === "locked" && (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void run(() => k.unlock(pass));
              }}
            >
              <input
                type="password"
                className="field h-10 min-h-0 w-48 py-1 text-sm"
                placeholder="Backup passphrase"
                aria-label="Backup passphrase"
                value={pass}
                onChange={(e) => setPass(e.target.value)}
                autoComplete="current-password"
              />
              <button className="btn btn-primary" disabled={!pass || busy}>
                {busy ? "Unlocking…" : "Unlock"}
              </button>
            </form>
          )}

          {k.state === "none" && (
            <button type="button" className="btn btn-primary" onClick={() => toggle("paste")} aria-expanded={panel === "paste"}>
              Paste key
            </button>
          )}

          {k.session && k.state !== "checking" && (
            <>
              {k.state === "ready" && (
                <button type="button" className="btn btn-ghost" onClick={() => toggle("backup")} aria-expanded={panel === "backup"}>
                  {k.hasBackup ? "Backup" : "Back up key"}
                </button>
              )}
              <button type="button" className="btn btn-ghost" onClick={() => toggle("rotate")} aria-expanded={panel === "rotate"}>
                {k.state === "ready" ? "New key" : "Lost key?"}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => void k.signOut()}>
                Sign out
              </button>
            </>
          )}
          {!k.session && k.state === "ready" && (
            <button type="button" className="btn btn-ghost" onClick={k.forgetKey}>
              Forget key
            </button>
          )}
        </div>
      </div>

      {k.state === "legacy" && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-[var(--sodium-ground)] px-3 py-3 text-sm">
          <IconWarn className="text-[var(--sodium)]" />
          <p className="min-w-0 flex-1">
            This server still has an unencrypted copy of your key. Encrypt it with a passphrase, or remove it.
          </p>
          <input
            type="password"
            className="field h-10 min-h-0 w-56 py-1 text-sm"
            placeholder={`New passphrase (${MIN_PASSPHRASE}+ chars)`}
            aria-label="New backup passphrase"
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            autoComplete="new-password"
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={pass.length < MIN_PASSPHRASE || busy}
            onClick={() => void run(() => k.saveBackup(pass), "Encrypted backup saved. The plain copy is gone.")}
          >
            Encrypt
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void run(() => k.saveBackup(null), "Server copy removed. Keep your key safe.")}
          >
            Remove copy
          </button>
        </div>
      )}

      {panel === "paste" && (
        <form
          className="develop mt-3 grid gap-3 border-t border-[var(--line)] pt-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => k.adoptKey(paste, k.session ? undefined : pasteName));
          }}
        >
          {!k.session && (
            <label className="block">
              <span className="label">Name</span>
              <input
                className="field mt-1 font-mono-u"
                placeholder="@yourname"
                value={pasteName}
                onChange={(e) => setPasteName(e.target.value.toLowerCase().replace(/[^a-z0-9@-]/g, ""))}
                autoComplete="off"
              />
            </label>
          )}
          <label className={`block ${k.session ? "sm:col-span-2" : ""}`}>
            <span className="label">Signing key</span>
            <input
              type="password"
              className="field mt-1 font-mono-u text-sm"
              placeholder="base64 private key from signup"
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              autoComplete="off"
              data-1p-ignore=""
            />
          </label>
          <button className="btn btn-primary" disabled={!paste || busy || (!k.session && !pasteName)}>
            {busy ? "Checking…" : "Use key"}
          </button>
          <p className="hint sm:col-span-3">
            Checked against the registry, then kept in this tab only. Nothing is sent but the name.
          </p>
        </form>
      )}

      {panel === "backup" && (
        <form
          className="develop mt-3 flex flex-wrap items-end gap-3 border-t border-[var(--line)] pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => k.saveBackup(pass), "Encrypted backup saved.");
          }}
        >
          <label className="block min-w-0 flex-1">
            <span className="label">{k.hasBackup ? "Replace backup passphrase" : "Backup passphrase"}</span>
            <input
              type="password"
              className="field mt-1"
              placeholder={`At least ${MIN_PASSPHRASE} characters`}
              value={pass}
              onChange={(e) => setPass(e.target.value)}
              autoComplete="new-password"
            />
          </label>
          <button className="btn btn-primary" disabled={pass.length < MIN_PASSPHRASE || busy}>
            Save backup
          </button>
          {k.hasBackup && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void run(() => k.saveBackup(null), "Backup deleted from the server.")}
            >
              Delete backup
            </button>
          )}
          <p className="hint w-full">
            Your key is encrypted in this browser first. The server stores a blob it cannot open.
          </p>
        </form>
      )}

      {panel === "rotate" && (
        <form
          className="develop mt-3 flex flex-wrap items-end gap-3 border-t border-[var(--line)] pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(
              () => k.rotate(pass, compromised),
              compromised
                ? "New key registered. Everything signed with the old key is now marked untrusted."
                : "New key registered. Other sessions were signed out.",
            );
          }}
        >
          <p className="hint w-full">
            Makes a new key in this browser and registers it. Files and links signed with the old key keep
            verifying as signed with an earlier key.
          </p>
          <label className="flex w-full items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={compromised}
              onChange={(e) => setCompromised(e.target.checked)}
            />
            <span>
              My old key was lost or stolen.{" "}
              <span className="text-[var(--ink-2)]">
                Everything signed with it will show as untrusted, including things you signed yourself.
              </span>
            </span>
          </label>
          <label className="block min-w-0 flex-1">
            <span className="label">Backup passphrase (optional)</span>
            <input
              type="password"
              className="field mt-1"
              placeholder={`At least ${MIN_PASSPHRASE} characters, or leave empty`}
              value={pass}
              onChange={(e) => setPass(e.target.value)}
              autoComplete="new-password"
            />
          </label>
          <button className="btn btn-primary" disabled={busy || (pass !== "" && pass.length < MIN_PASSPHRASE)}>
            {busy ? "Making key…" : "Make new key"}
          </button>
        </form>
      )}

      {k.newKey && (
        <div className="develop mt-3 rounded-lg border border-[var(--line)] bg-[var(--ground-deep)] p-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium">Your new key. Save it somewhere safe.</p>
            <button type="button" className="btn btn-ghost min-h-0 py-1 text-xs" onClick={k.dismissNewKey}>
              Done
            </button>
          </div>
          <p className="font-mono-u mt-2 break-all text-xs text-[var(--ink-2)] select-all">{k.newKey}</p>
        </div>
      )}

      {msg && (
        <p
          className={`mt-2 text-sm ${msg.tone === "ok" ? "text-[var(--oiii)]" : "text-[var(--halpha)]"}`}
          role={msg.tone === "bad" ? "alert" : "status"}
        >
          {msg.text}
        </p>
      )}
    </div>
  );
}
