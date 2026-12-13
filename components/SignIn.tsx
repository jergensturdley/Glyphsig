"use client";

import { useState } from "react";
import type { VerifyMode } from "@/lib/config";

/** Two steps: name + email, then the one-time code (one step when verification is off). */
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

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      if (step === "email") {
        const { res, data } = await post("/api/auth", { name, email });
        if (!res.ok) return setError(data.error ?? "Sign-in failed.");
        if (data.codeSent) setStep("code");
        else onSignedIn(data.name);
      } else {
        const { res, data } = await post("/api/auth/confirm", { name, code });
        if (!res.ok) return setError("That code is wrong or has expired.");
        onSignedIn(data.name);
      }
    } catch {
      setError("Couldn't reach the registry. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {step === "email" ? (
        <>
          <label className="block">
            <span className="label">Name</span>
            <span className="relative mt-1 block">
              <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-[var(--ink-3)]">@</span>
              <input
                id="si-name"
                className="field font-mono-u pl-7"
                placeholder="yourname"
                value={name}
                maxLength={30}
                autoComplete="username"
                onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
              />
            </span>
          </label>
          <label className="block">
            <span className="label">Email</span>
            <input
              id="si-email"
              type="email"
              className="field mt-1"
              placeholder="you@example.com"
              value={email}
              autoComplete="email"
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <p className="hint">
            {verify === "off"
              ? "This instance signs you in with name and email alone."
              : "We'll send a 6-digit code to that email."}
          </p>
        </>
      ) : (
        <>
          <p className="text-sm">
            {verify === "console"
              ? "This instance doesn't send email. Ask its operator for your code."
              : `If @${name} is registered to ${email}, a code is on its way.`}
          </p>
          <label className="block">
            <span className="label">Code</span>
            <input
              id="si-code"
              className="field font-mono-u mt-1 text-center text-2xl tracking-[0.5em]"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </label>
          <button
            type="button"
            className="link justify-self-start text-sm"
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
        <p className="text-sm text-[var(--halpha)]" role="alert">
          {error}
        </p>
      )}
      <button
        className="btn btn-primary w-full"
        disabled={busy || (step === "email" ? !name || !email : code.length !== 6)}
      >
        {busy ? "One moment…" : step === "email" ? (verify === "off" ? "Sign in" : "Send code") : "Sign in"}
      </button>
    </form>
  );
}
