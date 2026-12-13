"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import SignIn from "@/components/SignIn";
import { encryptKeyBackup, generateKeypair, MIN_PASSPHRASE } from "@/lib/client-crypto";
import { useInstanceConfig } from "@/lib/use-instance-config";

type Availability = "idle" | "checking" | "available" | "taken" | "reserved" | "invalid";

const NAME_RE = /^(?!.*--)[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;
const EXT_RE = /^(?!.*--)[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;
const MAX_EXTENSIONS = 10;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

type Step =
  | { kind: "form" }
  | { kind: "code" }
  | { kind: "done"; status: string; signedIn: boolean };

export default function SignupGate() {
  const router = useRouter();
  const cfg = useInstanceConfig();
  const [name, setName] = useState("");
  const [availability, setAvailability] = useState<Availability>("idle");
  const [extensions, setExtensions] = useState<string[]>([]);
  const [extDraft, setExtDraft] = useState("");
  const [email, setEmail] = useState("");
  const [invite, setInvite] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<Step>({ kind: "form" });
  const [holdId, setHoldId] = useState<string | null>(null);
  const [privateKey, setPrivateKey] = useState<string | null>(null);
  const [backedUp, setBackedUp] = useState(false);
  const [code, setCode] = useState("");
  const [resent, setResent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const checkName = useCallback(async (value: string) => {
    if (!value) return setAvailability("idle");
    if (!NAME_RE.test(value)) return setAvailability("invalid");
    setAvailability("checking");
    try {
      const res = await fetch(`/api/check?name=${encodeURIComponent(value)}`);
      const data = (await res.json()) as { available: boolean; reserved?: boolean };
      setAvailability(data.available ? "available" : data.reserved ? "reserved" : "taken");
    } catch {
      setAvailability("invalid");
    }
  }, []);

  useEffect(() => {
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => checkName(name), 350);
    return () => {
      if (debounce.current) clearTimeout(debounce.current);
    };
  }, [name, checkName]);

  const passphraseOk = passphrase === "" || passphrase.length >= MIN_PASSPHRASE;
  const needsInvite = cfg?.registration === "invite";
  const canSubmit = useMemo(
    () =>
      availability === "available" &&
      agreed &&
      EMAIL_RE.test(email) &&
      passphraseOk &&
      (!needsInvite || invite.trim() !== "") &&
      !busy,
    [availability, agreed, email, passphraseOk, needsInvite, invite, busy],
  );

  const addExtension = () => {
    const v = extDraft.trim().toLowerCase();
    if (!EXT_RE.test(v) || extensions.includes(v) || extensions.length >= MAX_EXTENSIONS) return;
    setExtensions((prev) => [...prev, v]);
    setExtDraft("");
  };

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      // The keypair is generated here; only the public key (and, if a
      // passphrase was given, an encrypted copy of the private key) is sent.
      const kp = await generateKeypair();
      const keyBackup = passphrase ? await encryptKeyBackup(kp.privateKeyB64, passphrase) : undefined;
      const res = await fetch("/api/reserve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          extensions,
          publicKey: kp.publicKeyB64,
          ...(keyBackup ? { keyBackup } : {}),
          ...(needsInvite ? { invite: invite.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? "reservation failed");
      setHoldId(data.holdId ?? null);
      setPrivateKey(kp.privateKeyB64);
      setBackedUp(!!keyBackup);
      setStep(data.needsVerification ? { kind: "code" } : { kind: "done", status: data.status, signedIn: false });
    } catch (e) {
      setError((e as Error).message || "reservation failed");
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/reserve/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? "invalid or expired code");
      setStep({ kind: "done", status: data.status, signedIn: true });
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setResent(true);
    await fetch("/api/reserve/resend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    }).catch(() => undefined);
  };

  const reset = () => {
    setStep({ kind: "form" });
    setName("");
    setEmail("");
    setInvite("");
    setPassphrase("");
    setExtensions([]);
    setHoldId(null);
    setPrivateKey(null);
    setCode("");
    setResent(false);
    setError(null);
  };

  if (cfg?.registration === "closed") {
    return (
      <section id="signup" className="mx-auto grid max-w-3xl gap-10 px-6 py-20">
        <div>
          <h2 className="font-display text-3xl font-bold">Registration closed</h2>
          <p className="mt-3 text-[var(--ink-muted)]">
            This is a private instance. New names are added by its operator.
          </p>
        </div>
        <SignIn verify={cfg.verify} onSignedIn={() => router.push("/dashboard")} />
      </section>
    );
  }

  if (step.kind === "code") {
    return (
      <section id="signup" className="fadeup mx-auto max-w-2xl px-6 py-24">
        <h2 className="font-display text-3xl font-bold">Confirm your email</h2>
        <p className="mt-4 text-[var(--ink-muted)]">
          {cfg?.verify === "console" ? (
            <>
              This instance doesn&apos;t send email. Ask its operator for the
              code for <span className="font-mono-u">@{name}</span>, or ask
              them to approve you directly.
            </>
          ) : (
            <>
              We sent a 6-digit code to <span className="font-mono-u">{email}</span>.
              @{name} stays pending for 30 minutes until you confirm.
            </>
          )}
        </p>
        <input
          className="input-line font-mono-u mt-6 text-2xl tracking-[0.4em]"
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-label="Verification code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          onKeyDown={(e) => e.key === "Enter" && code.length === 6 && confirm()}
        />
        {error && (
          <p className="mt-3 text-sm text-[var(--danger)]" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          className="btn btn-primary mt-6 w-full"
          disabled={code.length !== 6 || busy}
          onClick={confirm}
        >
          {busy ? "Checking…" : "Confirm"}
        </button>
        <button
          type="button"
          className="mt-3 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-50"
          disabled={resent}
          onClick={resend}
        >
          {resent ? "New code requested" : "Send a new code"}
        </button>
      </section>
    );
  }

  if (step.kind === "done") {
    return (
      <section id="signup" className="fadeup mx-auto max-w-2xl px-6 py-24">
        <h2 className="font-display text-3xl font-bold">
          {step.status === "granted" ? "Name granted." : "Name held."}
        </h2>
        <p className="mt-4 text-[var(--ink-muted)]">
          <span className="font-mono-u">@{name}</span>{" "}
          {step.status === "granted" ? "is yours" : "is held in the registry"}
          {holdId ? <> (hold {holdId})</> : null}.
          {step.status !== "granted" && " A hold is not a grant of ownership."}
        </p>
        {privateKey && (
          <div className="mt-6 border border-[var(--line)] bg-[var(--bg-raised)] p-4">
            <p className="label-caps">Signing key: store it now</p>
            <p className="font-mono-u mt-2 break-all text-sm">{privateKey}</p>
            <p className="mt-2 text-xs text-[var(--ink-muted)]">
              Generated in this browser. The registry keeps only the public key
              {backedUp
                ? ", plus a copy encrypted with your passphrase that it cannot read. Sign in on the dashboard and unlock it with that passphrase."
                : ". Without a passphrase backup, losing this key means rotating to a new one."}
            </p>
          </div>
        )}
        <div className="mt-8 flex flex-wrap gap-3">
          {step.signedIn && (
            <button className="btn btn-primary" onClick={() => router.push("/dashboard")}>
              Open dashboard
            </button>
          )}
          <button className="btn" onClick={reset}>
            Register another name
          </button>
        </div>
      </section>
    );
  }

  return (
    <section id="signup" className="mx-auto grid max-w-3xl gap-10 px-6 py-20">
      <div>
        <h2 className="font-display text-3xl font-bold">Sign up</h2>
        <p className="mt-3 text-[var(--ink-muted)]">
          Pick a name, add optional file extensions, and provide an email.
          Letters, numbers and single hyphens, 3–30 characters.
        </p>

        <div className="mt-8">
          <SignIn verify={cfg?.verify} onSignedIn={() => router.push("/dashboard")} />
        </div>

        <div className="mt-8">
          <label htmlFor="name" className="label-caps">
            Name
          </label>
          <div className="mt-2 flex items-baseline gap-1">
            <span className="font-display text-3xl">@</span>
            <input
              id="name"
              className="input-line font-display text-3xl"
              placeholder="yourname"
              value={name}
              maxLength={30}
              onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
              autoComplete="off"
              data-1p-ignore=""
            />
          </div>
          <p className="mt-2 h-5 text-sm" role="status" aria-live="polite">
            {availability === "checking" && <span className="text-[var(--ink-muted)]">Checking…</span>}
            {availability === "available" && (
              <span className="text-[var(--success)]">@{name} is available.</span>
            )}
            {availability === "taken" && (
              <span className="text-[var(--danger)]">@{name} is already registered.</span>
            )}
            {availability === "reserved" && (
              <span className="text-[var(--danger)]">@{name} is reserved.</span>
            )}
            {availability === "invalid" && name && (
              <span className="text-[var(--danger)]">
                3–30 characters. Letters, numbers and single hyphens only.
              </span>
            )}
          </p>
        </div>

        <div className="mt-8">
          <label htmlFor="email" className="label-caps">
            Email
          </label>
          <input
            id="email"
            type="email"
            className="input-line"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
          {cfg && cfg.verify !== "off" && (
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              {cfg.verify === "smtp"
                ? "We'll email a code to confirm it."
                : "You'll need a confirmation code from this instance's operator."}
            </p>
          )}
        </div>

        {needsInvite && (
          <div className="mt-8">
            <label htmlFor="invite" className="label-caps">
              Invite code
            </label>
            <input
              id="invite"
              className="input-line font-mono-u"
              placeholder="inv-…"
              value={invite}
              onChange={(e) => setInvite(e.target.value)}
              autoComplete="off"
            />
          </div>
        )}

        <div className="mt-8">
          <label htmlFor="passphrase" className="label-caps">
            Key backup passphrase (optional)
          </label>
          <input
            id="passphrase"
            type="password"
            className="input-line"
            placeholder={`at least ${MIN_PASSPHRASE} characters`}
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            autoComplete="new-password"
          />
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            {passphraseOk
              ? "Encrypts a copy of your signing key in this browser so you can recover it after signing in. The server can't read it. Leave empty to keep the only copy yourself."
              : `Use at least ${MIN_PASSPHRASE} characters.`}
          </p>
        </div>
      </div>

      <div className="border border-[var(--line)] bg-[var(--bg-raised)] p-6">
        <p className="label-caps">File extensions — optional, up to {MAX_EXTENSIONS}</p>
        <p className="mt-2 text-sm text-[var(--ink-muted)]">
          An extension lets you sign files as{" "}
          <span className="font-mono-u text-[var(--ink)]">
            {extDraft || "report"}.{name || "yourname"}
          </span>
          . One owner each, recorded in the registry.
        </p>

        <div className="mt-4 flex gap-2">
          <input
            className="input-line font-mono-u"
            value={extDraft}
            placeholder="report"
            aria-label="Extension"
            maxLength={30}
            onChange={(e) => setExtDraft(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addExtension();
              }
            }}
            disabled={extensions.length >= MAX_EXTENSIONS}
          />
          <button type="button" className="btn shrink-0" onClick={addExtension}>
            Add
          </button>
        </div>
        {extensions.length > 0 && (
          <ul className="mt-4 flex flex-wrap gap-2">
            {extensions.map((ext) => (
              <li
                key={ext}
                className="font-mono-u flex items-center gap-2 border border-[var(--line)] px-2 py-1 text-sm"
              >
                .{ext}
                <button
                  type="button"
                  aria-label={`Remove ${ext}`}
                  className="text-[var(--ink-muted)] hover:text-[var(--danger)]"
                  onClick={() => setExtensions((prev) => prev.filter((x) => x !== ext))}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}

        <label className="mt-6 flex items-start gap-3 text-xs text-[var(--ink-muted)]">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
          />
          <span>
            I understand a reservation places a hold in the registry and is not
            a grant of ownership.
          </span>
        </label>

        {error && (
          <p className="mt-4 text-sm text-[var(--danger)]" role="alert">
            {error}
          </p>
        )}

        <button
          type="button"
          className="btn btn-primary mt-6 w-full"
          disabled={!canSubmit}
          onClick={submit}
        >
          {busy ? "Generating key…" : "Register name"}
        </button>
      </div>
    </section>
  );
}
