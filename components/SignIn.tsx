"use client";

import { useState } from "react";
import type { VerifyMode } from "@/lib/config";

/**
 * Two-step sign-in: name + email, then the one-time code (unless the instance
 * runs with SEALPOST_VERIFY=off, where step one signs in directly).
 */
export default function SignIn({
  onSignedIn,
  verify,
}: {
  onSignedIn: (name: string) => void;
  verify?: VerifyMode;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const post = async (url: string, body: unknown) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { res, data: await res.json().catch(() => ({})) };
  };

  const requestCode = async () => {
    setError(null);
    setBusy(true);
    try {
      const { res, data } = await post("/api/auth", { name, email });
      if (!res.ok) return setError(data.error ?? "sign-in failed");
      if (data.codeSent) setStep("code");
      else onSignedIn(data.name);
    } catch {
      setError("sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setError(null);
    setBusy(true);
    try {
      const { res, data } = await post("/api/auth/confirm", { name, code });
      if (!res.ok) return setError(data.error ?? "invalid or expired code");
      onSignedIn(data.name);
    } catch {
      setError("sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border border-[var(--line)] bg-[var(--bg-raised)] p-6">
      <p className="label-caps">Already registered? Sign in</p>
      {step === "email" ? (
        <>
          <p className="mt-2 text-sm text-[var(--ink-muted)]">
            {verify === "off"
              ? "Sign in with the name and email you registered with."
              : "Enter the name and email you registered with and we'll send a one-time code."}
          </p>
          <div className="mt-4 grid gap-4">
            <div>
              <label htmlFor="si-name" className="label-caps">
                Name
              </label>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="font-display text-xl">@</span>
                <input
                  id="si-name"
                  className="input-line font-display text-xl"
                  placeholder="yourname"
                  value={name}
                  maxLength={30}
                  autoComplete="off"
                  data-1p-ignore=""
                  onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                />
              </div>
            </div>
            <div>
              <label htmlFor="si-email" className="label-caps">
                Email
              </label>
              <input
                id="si-email"
                type="email"
                className="input-line mt-1"
                placeholder="you@example.com"
                value={email}
                autoComplete="email"
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-[var(--ink-muted)]">
            {verify === "console"
              ? "This instance doesn't send email. Ask its operator for your sign-in code (it's in the server log)."
              : `If @${name} is registered to ${email}, a 6-digit code is on its way. It expires in 10 minutes.`}
          </p>
          <label htmlFor="si-code" className="label-caps mt-4 block">
            Code
          </label>
          <input
            id="si-code"
            className="input-line font-mono-u mt-1 text-xl tracking-[0.4em]"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            onKeyDown={(e) => e.key === "Enter" && code.length === 6 && confirm()}
          />
          <button
            type="button"
            className="mt-2 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
            onClick={() => {
              setStep("email");
              setCode("");
              setError(null);
            }}
          >
            Use a different name or email
          </button>
        </>
      )}
      {error && (
        <p className="mt-3 text-sm text-[var(--danger)]" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        className="btn mt-4 w-full"
        disabled={busy || (step === "email" ? !name || !email : code.length !== 6)}
        onClick={step === "email" ? requestCode : confirm}
      >
        {busy ? "Working…" : step === "email" ? (verify === "off" ? "Sign in" : "Send code") : "Sign in"}
      </button>
    </div>
  );
}
