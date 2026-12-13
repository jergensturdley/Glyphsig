"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { encryptKeyBackup, generateKeypair, MIN_PASSPHRASE } from "@/lib/client-crypto";
import type { PublicConfig } from "@/lib/use-instance-config";
import { IconCheck, IconClose } from "@/components/icons";

type Availability = "idle" | "checking" | "available" | "taken" | "reserved" | "invalid";

const NAME_RE = /^(?!.*--)[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;
const EXT_RE = /^(?!.*--)[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;
const MAX_EXTENSIONS = 10;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export interface ClaimDone {
  name: string;
  privateKey: string;
  status: string;
  signedIn: boolean;
}

/**
 * Claim a @name. The keypair is generated here; only the public key (and an
 * optional passphrase-encrypted copy of the private key) is sent.
 */
export default function SignupGate({
  cfg,
  onDone,
}: {
  cfg: PublicConfig | null;
  onDone: (d: ClaimDone) => void | Promise<void>;
}) {
  const [name, setName] = useState("");
  const [availability, setAvailability] = useState<Availability>("idle");
  const [email, setEmail] = useState("");
  const [invite, setInvite] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [extensions, setExtensions] = useState<string[]>([]);
  const [extDraft, setExtDraft] = useState("");
  const [showExt, setShowExt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<"form" | "code" | "key">("form");
  const [privateKey, setPrivateKey] = useState("");
  const [status, setStatus] = useState("held");
  const [signedIn, setSignedIn] = useState(false);
  const [saved, setSaved] = useState(false);
  const [code, setCode] = useState("");
  const [resent, setResent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const checkName = useCallback(async (value: string) => {
    if (!value) return setAvailability("idle");
    if (!NAME_RE.test(value)) return setAvailability("invalid");
    setAvailability("checking");
    try {
      const data = (await (await fetch(`/api/check?name=${encodeURIComponent(value)}`)).json()) as {
        available: boolean;
        reserved?: boolean;
      };
      setAvailability(data.available ? "available" : data.reserved ? "reserved" : "taken");
    } catch {
      setAvailability("idle");
    }
  }, []);

  useEffect(() => {
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => void checkName(name), 300);
    return () => {
      if (debounce.current) clearTimeout(debounce.current);
    };
  }, [name, checkName]);

  const needsInvite = cfg?.registration === "invite";
  const passOk = passphrase === "" || passphrase.length >= MIN_PASSPHRASE;
  const canSubmit =
    availability === "available" && EMAIL_RE.test(email) && passOk && (!needsInvite || invite.trim() !== "") && !busy;

  const addExtension = () => {
    const v = extDraft.trim().toLowerCase().replace(/^\./, "");
    if (!EXT_RE.test(v) || extensions.includes(v) || extensions.length >= MAX_EXTENSIONS) return;
    setExtensions((prev) => [...prev, v]);
    setExtDraft("");
  };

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
      const kp = await generateKeypair();
      const keyBackup = passphrase ? await encryptKeyBackup(kp.privateKeyB64, passphrase) : undefined;
      const { res, data } = await post("/api/reserve", {
        name,
        email,
        extensions,
        publicKey: kp.publicKeyB64,
        ...(keyBackup ? { keyBackup } : {}),
        ...(needsInvite ? { invite: invite.trim() } : {}),
      });
      if (!res.ok) return setError(data.error ?? "Couldn't claim that name.");
      setPrivateKey(kp.privateKeyB64);
      setStatus(data.status ?? "held");
      setStep(data.needsVerification ? "code" : "key");
    } catch (e) {
      setError((e as Error).message || "Couldn't claim that name.");
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setError(null);
    setBusy(true);
    try {
      const { res, data } = await post("/api/reserve/confirm", { name, code });
      if (!res.ok) return setError("That code is wrong or has expired.");
      setStatus(data.status ?? "held");
      setSignedIn(true);
      setStep("key");
    } finally {
      setBusy(false);
    }
  };

  if (cfg?.registration === "closed") {
    return (
      <div className="grid gap-2">
        <p className="font-medium">Registration is closed</p>
        <p className="hint">This is a private instance. Its operator adds new names.</p>
      </div>
    );
  }

  if (step === "code") {
    return (
      <form
        className="develop grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void confirm();
        }}
      >
        <p className="font-display text-xl">Confirm your email</p>
        <p className="text-sm text-[var(--ink-2)]">
          {cfg?.verify === "console" ? (
            <>This instance doesn&apos;t send email. Ask its operator for the code for @{name}.</>
          ) : (
            <>
              We sent a 6-digit code to <span className="text-[var(--ink)]">{email}</span>. @{name} is held for 30
              minutes while you confirm.
            </>
          )}
        </p>
        <input
          className="field font-mono-u text-center text-2xl tracking-[0.5em]"
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-label="Verification code"
          autoFocus
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        />
        {error && (
          <p className="text-sm text-[var(--halpha)]" role="alert">
            {error}
          </p>
        )}
        <button className="btn btn-primary w-full" disabled={code.length !== 6 || busy}>
          {busy ? "Checking…" : "Confirm"}
        </button>
        <button
          type="button"
          className="link justify-self-start text-sm disabled:opacity-50"
          disabled={resent}
          onClick={() => {
            setResent(true);
            void post("/api/reserve/resend", { name });
          }}
        >
          {resent ? "New code requested" : "Send a new code"}
        </button>
      </form>
    );
  }

  if (step === "key") {
    return (
      <div className="develop grid gap-4">
        <p className="flex items-center gap-2 font-display text-xl">
          <IconCheck className="text-[var(--oiii)]" /> @{name} is {status === "granted" ? "yours" : "held for you"}
        </p>
        <div className="rounded-lg border border-[var(--sodium)] bg-[var(--sodium-ground)] p-4">
          <p className="text-sm font-medium">Save your signing key now</p>
          <p className="font-mono-u mt-2 break-all text-sm select-all">{privateKey}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn"
              onClick={() => {
                void navigator.clipboard?.writeText(privateKey);
                setSaved(true);
              }}
            >
              {saved ? "Copied" : "Copy key"}
            </button>
          </div>
          <p className="hint mt-3">
            It was made in this browser. {passphrase
              ? "An encrypted copy is stored too; your passphrase unlocks it after you sign in."
              : "The registry only has the public half. Lose this and you'll need a new key."}
          </p>
        </div>
        {status !== "granted" && (
          <p className="hint">
            A held name can sign right away.{" "}
            {cfg?.billing
              ? `You can get it granted${cfg.billing.priceLabel ? ` for ${cfg.billing.priceLabel}` : ""} from the desk.`
              : "The registry grants ownership separately."}
          </p>
        )}
        <button
          type="button"
          className="btn btn-primary w-full"
          onClick={() => void onDone({ name, privateKey, status, signedIn })}
        >
          Start signing
        </button>
      </div>
    );
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit) void submit();
      }}
    >
      <label className="block">
        <span className="label">Name</span>
        <span className="relative mt-1 block">
          <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-[var(--ink-3)]">@</span>
          <input
            id="name"
            className="field font-mono-u pl-7"
            placeholder="yourname"
            value={name}
            maxLength={30}
            onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
            autoComplete="off"
            data-1p-ignore=""
          />
        </span>
        <span className="mt-1.5 block min-h-5 text-sm" role="status" aria-live="polite">
          {availability === "checking" && <span className="text-[var(--ink-2)]">Checking…</span>}
          {availability === "available" && <span className="text-[var(--oiii)]">@{name} is free</span>}
          {availability === "taken" && <span className="text-[var(--halpha)]">@{name} is taken</span>}
          {availability === "reserved" && <span className="text-[var(--halpha)]">@{name} is reserved</span>}
          {availability === "invalid" && name && (
            <span className="text-[var(--ink-2)]">3 to 30 letters, numbers or single hyphens</span>
          )}
        </span>
      </label>

      <label className="block">
        <span className="label">Email</span>
        <input
          id="email"
          type="email"
          className="field mt-1"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
        />
      </label>

      {needsInvite && (
        <label className="block">
          <span className="label">Invite code</span>
          <input
            id="invite"
            className="field font-mono-u mt-1"
            placeholder="inv-…"
            value={invite}
            onChange={(e) => setInvite(e.target.value)}
            autoComplete="off"
          />
        </label>
      )}

      <label className="block">
        <span className="label">Backup passphrase <span className="text-[var(--ink-3)]">(optional)</span></span>
        <input
          id="passphrase"
          type="password"
          className="field mt-1"
          placeholder={`${MIN_PASSPHRASE}+ characters`}
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          autoComplete="new-password"
        />
        <span className={`mt-1.5 block text-sm ${passOk ? "text-[var(--ink-2)]" : "text-[var(--halpha)]"}`}>
          {passOk
            ? "Lets you unlock your key on any device after signing in. The server can't read it."
            : `Use at least ${MIN_PASSPHRASE} characters.`}
        </span>
      </label>

      {!showExt ? (
        <button type="button" className="link justify-self-start text-sm" onClick={() => setShowExt(true)}>
          Add file extensions (optional)
        </button>
      ) : (
        <div className="develop">
          <span className="label">File extensions</span>
          <p className="hint mt-1">
            Sign files as <span className="font-mono-u text-[var(--ink)]">{extDraft || "report"}.@{name || "yourname"}</span>.
            Up to {MAX_EXTENSIONS}, one owner each.
          </p>
          <div className="mt-2 flex gap-2">
            <input
              className="field font-mono-u"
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
            <button type="button" className="btn shrink-0" onClick={addExtension} disabled={!EXT_RE.test(extDraft)}>
              Add
            </button>
          </div>
          {extensions.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-2">
              {extensions.map((x) => (
                <li key={x} className="chip font-mono-u cursor-default">
                  {x}
                  <button
                    type="button"
                    aria-label={`Remove ${x}`}
                    className="text-[var(--ink-3)] hover:text-[var(--halpha)]"
                    onClick={() => setExtensions((p) => p.filter((y) => y !== x))}
                  >
                    <IconClose size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error && (
        <p className="text-sm text-[var(--halpha)]" role="alert">
          {error}
        </p>
      )}
      <button className="btn btn-primary w-full" disabled={!canSubmit}>
        {busy ? "Making your key…" : name ? `Claim @${name}` : "Claim a name"}
      </button>
      <p className="hint">
        Your key is generated in this browser. A claimed name starts as held until the registry grants it.
      </p>
    </form>
  );
}
