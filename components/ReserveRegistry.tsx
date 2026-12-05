"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Availability = "idle" | "checking" | "available" | "taken" | "invalid";

type ClassKind = "individual" | "business" | "institution";

const CLASS_META: Record<ClassKind, { label: string; price: number; note: string }> = {
  individual: {
    label: "Individual",
    price: 0,
    note: "Your personal @handle is free. Letters, numbers and hyphens.",
  },
  business: {
    label: "Business",
    price: 100,
    note: "For companies, startups and brands. Examined for trademark rights.",
  },
  institution: {
    label: "Institution",
    price: 0,
    note: "For governments, agencies and militaries. Requires an official .gov or .mil email.",
  },
};

const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])?$/;
const EXT_RE = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;
const MAX_EXTENSIONS = 10;
const EXTENSION_PRICE = 100;

export default function ReserveRegistry() {
  const [name, setName] = useState("");
  const [availability, setAvailability] = useState<Availability>("idle");
  const [klass, setKlass] = useState<ClassKind>("individual");
  const [extensions, setExtensions] = useState<string[]>([]);
  const [extDraft, setExtDraft] = useState("");
  const [companySize, setCompanySize] = useState("");
  const [email, setEmail] = useState("");
  const [ageAgreed, setAgeAgreed] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [holdId, setHoldId] = useState<string | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const meta = CLASS_META[klass];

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

  const canReserve = useMemo(
    () =>
      availability === "available" &&
      ageAgreed &&
      /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) &&
      (klass !== "business" || companySize.trim().length > 0),
    [availability, ageAgreed, email, klass, companySize],
  );

  const total = useMemo(() => {
    let t = meta.price;
    t += extensions.length * EXTENSION_PRICE;
    return t;
  }, [meta.price, extensions.length]);

  const addExtension = () => {
    const v = extDraft.trim().toLowerCase();
    if (!EXT_RE.test(v)) return;
    if (extensions.includes(v)) return;
    if (extensions.length >= MAX_EXTENSIONS) return;
    setExtensions((prev) => [...prev, v]);
    setExtDraft("");
  };

  const submit = async () => {
    const res = await fetch("/api/reserve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        klass,
        extensions,
        companySize: klass === "business" ? companySize : undefined,
        email,
        total,
      }),
    });
    const data = (await res.json()) as { holdId?: string };
    setHoldId(data.holdId ?? null);
    setSubmitted(true);
  };

  const serial = useMemo(() => {
    const n = name ? name.length * 7 + 11 : "—";
    return `SF·02·${String(n).padStart(4, "0")}`;
  }, [name]);

  if (submitted) {
    return (
      <section id="reserve" className="fadeup mx-auto max-w-2xl px-6 py-24 text-center">
        <p className="label-caps">✓ Complete</p>
        <h2 className="font-display mt-4 text-4xl font-bold">Done.</h2>
        <p className="mt-4 text-[var(--ink-muted)]">
          <span className="font-mono-u">@{name}</span> is held for you in the
          SuperFile Registry{holdId ? <> (hold {holdId})</> : null}. We will
          email <span className="font-mono-u">{email}</span> when it is your
          turn. A hold is not a grant of ownership.
        </p>
        <button
          className="btn mt-8"
          onClick={() => {
            setSubmitted(false);
            setName("");
            setEmail("");
            setExtensions([]);
            setHoldId(null);
          }}
        >
          Reserve another name
        </button>
      </section>
    );
  }

  return (
    <section id="reserve" className="mx-auto grid max-w-6xl gap-12 px-6 py-20 lg:grid-cols-2">
      <div>
        <p className="label-caps">SuperFile Registry — because it has to</p>
        <h2 className="font-display mt-3 text-4xl font-bold leading-tight">
          Lock in your name.
        </h2>
        <p className="mt-4 max-w-md text-[var(--ink-muted)]">
          {CLASS_META.individual.note} One personal, one business, one
          institution. Letters, numbers and hyphens.
        </p>

        <div className="mt-8">
          <label htmlFor="name" className="label-caps">
            Reserve your handle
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
            />
          </div>
          <p
            className="mt-2 h-5 text-sm"
            role="status"
            aria-live="polite"
          >
            {availability === "checking" && (
              <span className="text-[var(--ink-muted)]">Checking availability…</span>
            )}
            {availability === "available" && (
              <span className="text-[var(--success)]">
                @{name} is available — free to hold.
              </span>
            )}
            {availability === "taken" && (
              <span className="text-[var(--danger)]">
                @{name} is already held in the registry.
              </span>
            )}
            {availability === "invalid" && name && (
              <span className="text-[var(--danger)]">
                3–30 characters. Letters, numbers and hyphens only.
              </span>
            )}
          </p>
        </div>

        <div className="mt-8 grid gap-3 sm:grid-cols-3">
          {(Object.keys(CLASS_META) as ClassKind[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKlass(k)}
              className={`border p-4 text-left transition ${
                klass === k
                  ? "border-[var(--ink)] bg-[var(--bg-raised)]"
                  : "border-[var(--line)] hover:border-[var(--ink-muted)]"
              }`}
            >
              <span className="label-caps block">{CLASS_META[k].label}</span>
              <span className="mt-1 block text-sm">
                {CLASS_META[k].price === 0 ? "Free" : `$${CLASS_META[k].price}`}
              </span>
              <span className="mt-2 block text-xs text-[var(--ink-muted)]">
                {CLASS_META[k].note}
              </span>
            </button>
          ))}
        </div>

        {klass === "business" && (
          <div className="mt-6 max-w-sm">
            <label htmlFor="size" className="label-caps">
              Company size — how many employees?
            </label>
            <input
              id="size"
              className="input-line"
              value={companySize}
              onChange={(e) => setCompanySize(e.target.value)}
              placeholder="Helps us plan onboarding when Wave 02 opens"
            />
          </div>
        )}
      </div>

      <div className="border border-[var(--line)] bg-[var(--bg-raised)] p-8">
        <p className="label-caps">Custom file extensions — optional, $100 each</p>
        <p className="mt-2 text-sm text-[var(--ink-muted)]">
          Sign files as{" "}
          <span className="font-mono-u text-[var(--ink)]">
            {name || "report"}.{name || "yourname"}
          </span>
          , verifiable anywhere — one owner each. Up to {MAX_EXTENSIONS}.
        </p>

        <div className="mt-4 flex gap-2">
          <input
            className="input-line font-mono-u"
            value={extDraft}
            placeholder="report"
            maxLength={30}
            onChange={(e) => setExtDraft(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addExtension())}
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

        <div className="hairline mt-8 pb-4">
          <div className="flex items-center justify-between text-sm">
            <span className="label-caps">Registry class</span>
            <span>{meta.label}</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-sm">
            <span className="label-caps">Extensions</span>
            <span>
              {extensions.length} × ${EXTENSION_PRICE}
            </span>
          </div>
          <div className="mt-4 flex items-center justify-between">
            <span className="label-caps">Total due today</span>
            <span className="font-display text-2xl font-bold">
              ${total === 0 ? "Free" : total}
            </span>
          </div>
        </div>

        <div className="mt-6">
          <label htmlFor="email" className="label-caps">
            Where should we email you?
          </label>
          <input
            id="email"
            type="email"
            className="input-line"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        <label className="mt-6 flex items-start gap-3 text-xs text-[var(--ink-muted)]">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={ageAgreed}
            onChange={(e) => setAgeAgreed(e.target.checked)}
          />
          <span>
            By reserving, you confirm you are at least 18 years old and agree to
            the Terms &amp; Conditions and Privacy Policy. Reserving places a
            hold in the SuperFile Registry — a hold is not a grant of ownership.
            Serial {serial}.
          </span>
        </label>

        <button
          type="button"
          className="btn btn-primary mt-6 w-full"
          disabled={!canReserve}
          onClick={submit}
        >
          {total > 0 ? "Continue to secure checkout →" : "Join the waitlist"}
        </button>
      </div>
    </section>
  );
}
