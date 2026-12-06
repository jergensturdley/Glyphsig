"use client";

import { useState } from "react";

export default function SignIn({ onSignedIn }: { onSignedIn: (name: string) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "sign-in failed");
        return;
      }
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
      <p className="mt-2 text-sm text-[var(--ink-muted)]">
        Sign in with the name and email you registered with to access the
        dashboard and recover your signing key.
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
              onChange={(e) =>
                setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))
              }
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
            autoComplete="off"
            data-1p-ignore=""
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
      </div>
      {error && (
        <p className="mt-3 text-sm text-[var(--danger)]" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        className="btn mt-4 w-full"
        disabled={!name || !email || busy}
        onClick={submit}
      >
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </div>
  );
}