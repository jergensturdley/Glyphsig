"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import SignIn from "@/components/SignIn";

type Availability = "idle" | "checking" | "available" | "taken" | "invalid";

const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])?$/;
const EXT_RE = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;
const MAX_EXTENSIONS = 10;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default function SignupGate() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [availability, setAvailability] = useState<Availability>("idle");
  const [extensions, setExtensions] = useState<string[]>([]);
  const [extDraft, setExtDraft] = useState("");
  const [email, setEmail] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [holdId, setHoldId] = useState<string | null>(null);
  const [privateKey, setPrivateKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const checkName = useCallback(async (value: string) => {
    if (!value) {
      setAvailability("idle");
      return;
    }
    if (!NAME_RE.test(value)) {
      setAvailability("invalid");
      return;
    }
    setAvailability("checking");
    try {
      const res = await fetch(`/api/check?name=${encodeURIComponent(value)}`);
      const data = (await res.json()) as { available: boolean };
      setAvailability(data.available ? "available" : "taken");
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

  const canSubmit = useMemo(
    () =>
      availability === "available" &&
      agreed &&
      EMAIL_RE.test(email),
    [availability, agreed, email],
  );

  const addExtension = () => {
    const v = extDraft.trim().toLowerCase();
    if (!EXT_RE.test(v)) return;
    if (extensions.includes(v)) return;
    if (extensions.length >= MAX_EXTENSIONS) return;
    setExtensions((prev) => [...prev, v]);
    setExtDraft("");
  };

  const submit = async () => {
    setError(null);
    const res = await fetch("/api/reserve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, extensions }),
    });
    const data = (await res.json()) as {
      holdId?: string;
      privateKeyB64?: string;
      error?: string;
    };
    if (!res.ok) {
      setError(data.error ?? "reservation failed");
      return;
    }
    setHoldId(data.holdId ?? null);
    setPrivateKey(data.privateKeyB64 ?? null);
    setSubmitted(true);
  };

  if (submitted) {
    return (
      <section id="signup" className="fadeup mx-auto max-w-2xl px-6 py-24">
        <h2 className="font-display text-3xl font-bold">Name held.</h2>
        <p className="mt-4 text-[var(--ink-muted)]">
          <span className="font-mono-u">@{name}</span> is held in the registry
          {holdId ? <> (hold {holdId})</> : null}. A hold is not a grant of
          ownership.
        </p>
        {privateKey && (
          <div className="mt-6 border border-[var(--line)] bg-[var(--bg-raised)] p-4">
            <p className="label-caps">Signing key — shown once, store it now</p>
            <p className="font-mono-u mt-2 break-all text-sm">{privateKey}</p>
            <p className="mt-2 text-xs text-[var(--ink-muted)]">
              This Ed25519 private key signs files for @{name}. The registry
              keeps only the public key.
            </p>
          </div>
        )}
        <button
          className="btn mt-8"
          onClick={() => {
            setSubmitted(false);
            setName("");
            setEmail("");
            setExtensions([]);
            setHoldId(null);
            setPrivateKey(null);
          }}
        >
          Register another name
        </button>
      </section>
    );
  }

  return (
    <section
      id="signup"
      className="mx-auto grid max-w-3xl gap-10 px-6 py-20"
    >
      <div>
        <h2 className="font-display text-3xl font-bold">Sign up</h2>
        <p className="mt-3 text-[var(--ink-muted)]">
          Pick a name, add optional file extensions, and provide an email.
          Letters, numbers and hyphens, 3–30 characters.
        </p>

        <div className="mt-8">
          <SignIn onSignedIn={() => router.push("/dashboard")} />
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
              onChange={(e) =>
                setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))
              }
              autoComplete="off"
              data-1p-ignore=""
            />
          </div>
          <p className="mt-2 h-5 text-sm" role="status" aria-live="polite">
            {availability === "checking" && (
              <span className="text-[var(--ink-muted)]">Checking…</span>
            )}
            {availability === "available" && (
              <span className="text-[var(--success)]">
                @{name} is available.
              </span>
            )}
            {availability === "taken" && (
              <span className="text-[var(--danger)]">
                @{name} is already registered.
              </span>
            )}
            {availability === "invalid" && name && (
              <span className="text-[var(--danger)]">
                3–30 characters. Letters, numbers and hyphens only.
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
            autoComplete="off"
            data-1p-ignore=""
          />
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
            maxLength={30}
            onChange={(e) =>
              setExtDraft(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))
            }
            onKeyDown={(e) =>
              e.key === "Enter" && (e.preventDefault(), addExtension())
            }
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
                  onClick={() =>
                    setExtensions((prev) => prev.filter((x) => x !== ext))
                  }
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
          Register name
        </button>
      </div>
    </section>
  );
}
