"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  signFile,
  verifyFile,
  fileToBytes,
  publicKeyFromPrivate,
  sidecarText,
  type SignatureRecord,
} from "@/lib/client-crypto";

const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])?$/;
const EXT_RE = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;

type Tab = "sign" | "verify";
type SignState =
  | { kind: "idle" }
  | { kind: "signing" }
  | { kind: "done"; record: SignatureRecord; fileName: string }
  | { kind: "error"; message: string };

interface SessionReg {
  name: string;
  klass: string;
  status: string;
  publicKey: string;
  holdId: string;
}

export default function Dashboard() {
  const [tab, setTab] = useState<Tab>("sign");

  // ---- session state ----
  const [session, setSession] = useState<SessionReg | null>(null);
  const [sessionChecked, setSessionChecked] = useState(false);

  // ---- signing state ----
  const [name, setName] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [extension, setExtension] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [signState, setSignState] = useState<SignState>({ kind: "idle" });
  const [dragOver, setDragOver] = useState(false);
  const [keyRecovered, setKeyRecovered] = useState(false);
  const [keyStatus, setKeyStatus] = useState<
    "" | "recovering" | "ok" | "none" | "error"
  >("");
  const fileInput = useRef<HTMLInputElement>(null);

  // Try to load the signing key for the current session, once.
  const tryAutoRecover = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/recover-key");
      if (res.ok) {
        const data = await res.json();
        if (data.privateKeyB64) {
          setPrivateKey(data.privateKeyB64);
          setKeyRecovered(true);
          setKeyStatus("ok");
          return;
        }
      }
      if (res.status === 409) setKeyStatus("none");
      else setKeyStatus("error");
    } catch {
      setKeyStatus("error");
    }
  }, []);

  // Load any existing session and auto-fill the signer name.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/session");
        const data = await res.json();
        if (cancelled) return;
        if (data.session) {
          setSession(data.session);
          setName(data.session.name);
          if (!cancelled) void tryAutoRecover();
        }
      } catch {
        /* offline: stay signed out */
      } finally {
        if (!cancelled) setSessionChecked(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tryAutoRecover]);

  const signOut = async () => {
    await fetch("/api/auth/session", { method: "POST" });
    setSession(null);
    setPrivateKey("");
    setKeyRecovered(false);
    setKeyStatus("");
    setName("");
  };

  const rotateKey = async () => {
    setKeyStatus("recovering");
    try {
      const res = await fetch("/api/auth/rotate-key", { method: "POST" });
      const data = await res.json();
      if (data.privateKeyB64) {
        setPrivateKey(data.privateKeyB64);
        setKeyRecovered(true);
        setKeyStatus("ok");
      } else {
        setKeyStatus("error");
      }
    } catch {
      setKeyStatus("error");
    }
  };

  // ---- verify state ----
  const [vName, setVName] = useState("");
  const [vPublicKey, setVPublicKey] = useState("");
  const [vSignature, setVSignature] = useState("");
  const [vExtension, setVExtension] = useState("");
  const [vFile, setVFile] = useState<File | null>(null);
  const [vState, setVState] = useState<
    | { kind: "idle" }
    | { kind: "checking" }
    | { kind: "ok" }
    | { kind: "bad"; reason: string }
  >({ kind: "idle" });
  const vFileInput = useRef<HTMLInputElement>(null);

  const nameValid = NAME_RE.test(name);
  const keyLooksValid = useMemo(() => {
    try {
      const bin = atob(privateKey.trim());
      return bin.length === 32;
    } catch {
      return false;
    }
  }, [privateKey]);
  const extValid = extension === "" || EXT_RE.test(extension);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) setFile(f);
  }, []);

  const doSign = async () => {
    if (!file || !nameValid || !keyLooksValid || !extValid) return;
    setSignState({ kind: "signing" });
    try {
      const bytes = await fileToBytes(file);
      const record = await signFile(
        name,
        privateKey.trim(),
        bytes,
        extension || undefined,
      );
      setSignState({ kind: "done", record, fileName: file.name });
    } catch (e) {
      setSignState({ kind: "error", message: (e as Error).message });
    }
  };

  const downloadSidecar = () => {
    if (signState.kind !== "done") return;
    const blob = new Blob([sidecarText(signState.record)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${signState.fileName}.seal`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const doVerify = async () => {
    if (!vFile || !vName || !vPublicKey.trim() || !vSignature.trim()) return;
    setVState({ kind: "checking" });
    try {
      const bytes = await fileToBytes(vFile);
      const result = await verifyFile(
        vName,
        vPublicKey.trim(),
        bytes,
        vSignature.trim(),
        vExtension || undefined,
      );
      setVState(result.ok ? { kind: "ok" } : { kind: "bad", reason: result.reason ?? "failed" });
    } catch (e) {
      setVState({ kind: "bad", reason: (e as Error).message });
    }
  };

  // Fetch registry public key for a name (convenience for verify tab).
  const fetchPubKey = async () => {
    const n = vName.replace(/^@/, "").toLowerCase();
    if (!n) return;
    try {
      const res = await fetch(`/api/registry?name=${encodeURIComponent(n)}`);
      const data = await res.json();
      if (data.publicKey) setVPublicKey(data.publicKey);
    } catch {
      /* offline: leave field as-is */
    }
  };

  return (
    <section className="mx-auto max-w-3xl px-6 py-16">
      <h1 className="font-display text-4xl font-bold">Dashboard</h1>
      <p className="mt-3 text-[var(--ink-muted)]">
        Sign files with your registry key. Everything runs in your browser —
        the private key never leaves this page.
      </p>

      {session && (
        <div className="mt-6 flex items-center justify-between gap-4 border border-[var(--line)] bg-[var(--bg-raised)] px-4 py-3">
          <p className="text-sm">
            Signed in as{" "}
            <span className="font-mono-u">@{session.name}</span>
            <span className="ml-2 text-xs text-[var(--ink-muted)]">
              ({session.status})
            </span>
          </p>
          <button
            type="button"
            className="text-xs text-[var(--ink-muted)] hover:text-[var(--danger)]"
            onClick={signOut}
          >
            Sign out
          </button>
        </div>
      )}

      <div className="mt-8 flex gap-1 border-b border-[var(--line)]">
        {(["sign", "verify"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm uppercase tracking-widest ${
              tab === t
                ? "border-b-2 border-[var(--ink)] text-[var(--ink)]"
                : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
            }`}
          >
            {t === "sign" ? "Sign a file" : "Verify a file"}
          </button>
        ))}
      </div>

      {tab === "sign" ? (
        <div className="mt-8 grid gap-8">
          {/* name + key */}
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <label htmlFor="d-name" className="label-caps">
                Signer name
              </label>
              <div className="mt-2 flex items-baseline gap-1">
                <span className="font-display text-2xl">@</span>
                <input
                  id="d-name"
                  className="input-line font-display text-2xl"
                  placeholder="yourname"
                  value={name}
                  maxLength={30}
                  onChange={(e) =>
                    setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))
                  }
                />
              </div>
              {name && !nameValid && (
                <p className="mt-1 text-xs text-[var(--danger)]">
                  3–30 chars, letters/numbers/hyphens.
                </p>
              )}
            </div>
            <div>
              <label htmlFor="d-key" className="label-caps">
                Signing key
              </label>
              <input
                id="d-key"
                type="password"
                className="input-line font-mono-u mt-2 text-sm"
                placeholder={
                  session
                    ? "loaded automatically, or paste one"
                    : "paste your Ed25519 private key"
                }
                value={privateKey}
                onChange={(e) => {
                  setPrivateKey(e.target.value);
                  setKeyRecovered(false);
                }}
                autoComplete="off"
                data-1p-ignore=""
              />
              {keyStatus === "recovering" && (
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  Rotating key…
                </p>
              )}
              {keyStatus === "ok" && privateKey && (
                <p className="mt-1 text-xs text-[var(--success)]">
                  ✓ Key loaded — stored in this page only.
                </p>
              )}
              {keyStatus === "none" && session && (
                <div className="mt-2 border border-[var(--line)] bg-[var(--bg-raised)] p-3">
                  <p className="text-xs text-[var(--ink-muted)]">
                    This registration has no stored key (it predates key
                    recovery). Rotating generates a fresh keypair and updates
                    the registry — old signatures stop verifying.
                  </p>
                  <button
                    type="button"
                    className="btn mt-2 w-full"
                    onClick={rotateKey}
                  >
                    Rotate signing key
                  </button>
                </div>
              )}
              {keyStatus === "error" && (
                <p className="mt-1 text-xs text-[var(--danger)]">
                  Couldn't load the key automatically. Paste it below, or
                  rotate if you've lost it.
                </p>
              )}
              {session && keyStatus !== "none" && (
                <button
                  type="button"
                  className="mt-1 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  onClick={rotateKey}
                  disabled={keyStatus === "recovering"}
                >
                  Rotate key (generates a new keypair)
                </button>
              )}
              {privateKey && !keyLooksValid && (
                <p className="mt-1 text-xs text-[var(--danger)]">
                  Key must decode to 32 bytes.
                </p>
              )}
            </div>
          </div>

          {/* extension */}
          <div>
            <label htmlFor="d-ext" className="label-caps">
              Extension (optional)
            </label>
            <input
              id="d-ext"
              className="input-line font-mono-u mt-2"
              placeholder="report"
              value={extension}
              maxLength={30}
              onChange={(e) =>
                setExtension(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))
              }
            />
            {extension && !extValid && (
              <p className="mt-1 text-xs text-[var(--danger)]">
                Invalid extension.
              </p>
            )}
            {name && extension && (
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                Signing as{" "}
                <span className="font-mono-u">
                  {extension}.{name}
                </span>
              </p>
            )}
          </div>

          {/* drop zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            onClick={() => fileInput.current?.click()}
            className={`flex cursor-pointer flex-col items-center justify-center border border-dashed p-10 text-center transition-colors ${
              dragOver
                ? "border-[var(--accent)] bg-[var(--bg-raised)]"
                : "border-[var(--line)] hover:border-[var(--ink-muted)]"
            }`}
          >
            <input
              ref={fileInput}
              type="file"
              className="hidden"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            {file ? (
              <>
                <p className="font-mono-u text-sm">{file.name}</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  {(file.size / 1024).toFixed(1)} KB — click to replace
                </p>
              </>
            ) : (
              <>
                <p className="text-sm">Drop a file here or click to browse</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  Any file type. Signed over its SHA-256.
                </p>
              </>
            )}
          </div>

          <button
            className="btn btn-primary w-full"
            disabled={
              !file || !nameValid || !keyLooksValid || !extValid ||
              signState.kind === "signing"
            }
            onClick={doSign}
          >
            {signState.kind === "signing" ? "Signing…" : "Sign file"}
          </button>

          {signState.kind === "error" && (
            <p className="text-sm text-[var(--danger)]" role="alert">
              {signState.message}
            </p>
          )}

          {signState.kind === "done" && (
            <div className="border border-[var(--line)] bg-[var(--bg-raised)] p-5">
              <p className="label-caps">Signed</p>
              <dl className="mt-3 grid gap-2 text-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-[var(--ink-muted)]">Signer</dt>
                  <dd className="font-mono-u">{signState.record.signer}</dd>
                </div>
                {signState.record.extension && (
                  <div className="flex justify-between gap-4">
                    <dt className="text-[var(--ink-muted)]">Extension</dt>
                    <dd className="font-mono-u">.{signState.record.extension}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <dt className="text-[var(--ink-muted)]">SHA-256</dt>
                  <dd className="font-mono-u break-all text-right">
                    {signState.record.payloadSha256}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-[var(--ink-muted)]">Signature</dt>
                  <dd className="font-mono-u break-all text-right">
                    {signState.record.signature.slice(0, 32)}…
                  </dd>
                </div>
              </dl>
              <button className="btn mt-4 w-full" onClick={downloadSidecar}>
                Download .seal sidecar
              </button>
              <p className="mt-2 text-xs text-[var(--ink-muted)]">
                Ship the .seal alongside the file. Anyone can verify offline
                with your public key.
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-8 grid gap-8">
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <label htmlFor="v-name" className="label-caps">
                Signer name
              </label>
              <div className="mt-2 flex items-baseline gap-1">
                <span className="font-display text-2xl">@</span>
                <input
                  id="v-name"
                  className="input-line font-display text-2xl"
                  placeholder="yourname"
                  value={vName}
                  onChange={(e) =>
                    setVName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))
                  }
                  onBlur={fetchPubKey}
                />
              </div>
            </div>
            <div>
              <label htmlFor="v-pub" className="label-caps">
                Public key (base64)
              </label>
              <input
                id="v-pub"
                className="input-line font-mono-u mt-2 text-sm"
                placeholder="auto-fills from registry, or paste"
                value={vPublicKey}
                onChange={(e) => setVPublicKey(e.target.value)}
              />
              <button
                type="button"
                className="mt-1 text-xs text-[var(--accent)] hover:underline"
                onClick={fetchPubKey}
              >
                Fetch from registry
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="v-sig" className="label-caps">
              Signature (base64, from the .seal file)
            </label>
            <textarea
              id="v-sig"
              className="input-line font-mono-u mt-2 text-sm"
              rows={3}
              placeholder="paste the signature field"
              value={vSignature}
              onChange={(e) => setVSignature(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="v-ext" className="label-caps">
              Extension (optional)
            </label>
            <input
              id="v-ext"
              className="input-line font-mono-u mt-2"
              placeholder="report"
              value={vExtension}
              onChange={(e) =>
                setVExtension(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))
              }
            />
          </div>

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) setVFile(f);
            }}
            onClick={() => vFileInput.current?.click()}
            className="flex cursor-pointer flex-col items-center justify-center border border-dashed border-[var(--line)] p-10 text-center hover:border-[var(--ink-muted)]"
          >
            <input
              ref={vFileInput}
              type="file"
              className="hidden"
              onChange={(e) => setVFile(e.target.files?.[0] ?? null)}
            />
            {vFile ? (
              <>
                <p className="font-mono-u text-sm">{vFile.name}</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  {(vFile.size / 1024).toFixed(1)} KB — click to replace
                </p>
              </>
            ) : (
              <p className="text-sm">Drop the signed file here or click to browse</p>
            )}
          </div>

          <button
            className="btn btn-primary w-full"
            disabled={
              !vFile || !vName || !vPublicKey.trim() || !vSignature.trim() ||
              vState.kind === "checking"
            }
            onClick={doVerify}
          >
            {vState.kind === "checking" ? "Verifying…" : "Verify file"}
          </button>

          {vState.kind === "ok" && (
            <p className="border border-[var(--success)] p-3 text-sm text-[var(--success)]">
              ✓ Signature valid. This file was signed by{" "}
              <span className="font-mono-u">@{vName.replace(/^@/, "")}</span>.
            </p>
          )}
          {vState.kind === "bad" && (
            <p className="border border-[var(--danger)] p-3 text-sm text-[var(--danger)]">
              ✗ {vState.reason}
            </p>
          )}
        </div>
      )}
    </section>
  );
}