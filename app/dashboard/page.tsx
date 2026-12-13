"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  signFile,
  verifyFile,
  fileToBytes,
  publicKeyFromPrivate,
  sidecarText,
  generateKeypair,
  encryptKeyBackup,
  decryptKeyBackup,
  MIN_PASSPHRASE,
  type SignatureRecord,
} from "@/lib/client-crypto";

const NAME_RE = /^(?!.*--)[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;
const EXT_RE = /^(?!.*--)[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;

type Tab = "sign" | "verify";
type SignState =
  | { kind: "idle" }
  | { kind: "signing" }
  | { kind: "done"; record: SignatureRecord; fileName: string }
  | { kind: "error"; message: string };

/**
 * ""       no session
 * loading  asking the registry for key material
 * locked   an encrypted backup exists; needs the passphrase
 * legacy   a plaintext server-stored key was loaded; should be secured
 * ok       key in page memory
 * none     nothing on record; paste or rotate
 * error    could not reach the registry
 */
type KeyStatus = "" | "loading" | "locked" | "legacy" | "ok" | "none" | "error";

interface SessionReg {
  name: string;
  klass: string;
  status: string;
  publicKey: string;
  holdId: string;
}

async function jsonFetch(url: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  });
  return { res, data: await res.json().catch(() => ({})) };
}

export default function Dashboard() {
  const [tab, setTab] = useState<Tab>("sign");

  // ---- session state ----
  const [session, setSession] = useState<SessionReg | null>(null);

  // ---- signing state ----
  const [name, setName] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [extension, setExtension] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [signState, setSignState] = useState<SignState>({ kind: "idle" });
  const [dragOver, setDragOver] = useState(false);
  const [keyStatus, setKeyStatus] = useState<KeyStatus>("");
  const [keyBackup, setKeyBackup] = useState<string | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyMsg, setKeyMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [showRotate, setShowRotate] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const loadKeyMaterial = useCallback(async () => {
    setKeyStatus("loading");
    try {
      const { res, data } = await jsonFetch("/api/auth/recover-key");
      if (res.ok && data.keyBackup) {
        setKeyBackup(data.keyBackup);
        setKeyStatus("locked");
      } else if (res.ok && data.legacyKeyB64) {
        setPrivateKey(data.legacyKeyB64);
        setKeyStatus("legacy");
      } else setKeyStatus(res.status === 409 ? "none" : "error");
    } catch {
      setKeyStatus("error");
    }
  }, []);

  // Load any existing session and auto-fill the signer name.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await jsonFetch("/api/auth/session");
        if (cancelled || !data.session) return;
        setSession(data.session);
        setName(data.session.name);
        void loadKeyMaterial();
      } catch {
        /* offline: stay signed out */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadKeyMaterial]);

  const signOut = async () => {
    await fetch("/api/auth/session", { method: "POST" });
    setSession(null);
    setPrivateKey("");
    setKeyBackup(null);
    setKeyStatus("");
    setKeyMsg(null);
    setNewKey(null);
    setName("");
  };

  const runKeyAction = async (fn: () => Promise<void>) => {
    setKeyBusy(true);
    setKeyMsg(null);
    try {
      await fn();
    } catch (e) {
      setKeyMsg({ tone: "bad", text: (e as Error).message || "something went wrong" });
    } finally {
      setKeyBusy(false);
    }
  };

  const unlock = () =>
    runKeyAction(async () => {
      if (!keyBackup) return;
      const key = await decryptKeyBackup(keyBackup, passphrase);
      if (session && (await publicKeyFromPrivate(key)) !== session.publicKey)
        throw new Error("This backup no longer matches your registry key. Rotate to get a new one.");
      setPrivateKey(key);
      setPassphrase("");
      setKeyStatus("ok");
    });

  /** Encrypt the current key and store the backup; also erases any plaintext copy server-side. */
  const saveBackup = (withPassphrase: boolean) =>
    runKeyAction(async () => {
      const blob = withPassphrase ? await encryptKeyBackup(privateKey.trim(), passphrase) : null;
      const { res, data } = await jsonFetch("/api/auth/key-backup", {
        method: "PUT",
        body: JSON.stringify({ keyBackup: blob }),
      });
      if (!res.ok) throw new Error(data.error ?? "could not save");
      setKeyBackup(blob);
      setPassphrase("");
      setKeyStatus("ok");
      setKeyMsg({
        tone: "ok",
        text: blob
          ? "Encrypted backup saved. The server copy is now unreadable without your passphrase."
          : "Server copy removed. Keep your key somewhere safe.",
      });
    });

  const rotateKey = () =>
    runKeyAction(async () => {
      if (passphrase && passphrase.length < MIN_PASSPHRASE)
        throw new Error(`Passphrase must be at least ${MIN_PASSPHRASE} characters.`);
      const kp = await generateKeypair();
      const blob = passphrase ? await encryptKeyBackup(kp.privateKeyB64, passphrase) : undefined;
      const { res, data } = await jsonFetch("/api/auth/rotate-key", {
        method: "POST",
        body: JSON.stringify({ publicKey: kp.publicKeyB64, ...(blob ? { keyBackup: blob } : {}) }),
      });
      if (!res.ok) throw new Error(data.error ?? "rotation failed");
      setPrivateKey(kp.privateKeyB64);
      setNewKey(kp.privateKeyB64);
      setKeyBackup(blob ?? null);
      setSession((s) => (s ? { ...s, publicKey: kp.publicKeyB64 } : s));
      setPassphrase("");
      setShowRotate(false);
      setKeyStatus("ok");
      setKeyMsg({ tone: "ok", text: "Key rotated. Other sessions were signed out." });
    });

  // ---- verify state ----
  const [vName, setVName] = useState("");
  const [vPublicKey, setVPublicKey] = useState("");
  const [vSignature, setVSignature] = useState("");
  const [vExtension, setVExtension] = useState("");
  const [vFile, setVFile] = useState<File | null>(null);
  const [vRegStatus, setVRegStatus] = useState<string | null>(null);
  const [vState, setVState] = useState<
    | { kind: "idle" }
    | { kind: "checking" }
    | { kind: "ok" }
    | { kind: "bad"; reason: string }
  >({ kind: "idle" });
  const vFileInput = useRef<HTMLInputElement>(null);
  const vSealInput = useRef<HTMLInputElement>(null);

  const nameValid = NAME_RE.test(name);
  const keyLooksValid = useMemo(() => {
    try {
      return atob(privateKey.trim()).length === 32;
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
      const record = await signFile(name, privateKey.trim(), bytes, extension || undefined);
      setSignState({ kind: "done", record, fileName: file.name });
    } catch (e) {
      setSignState({ kind: "error", message: (e as Error).message });
    }
  };

  const downloadSidecar = () => {
    if (signState.kind !== "done") return;
    const blob = new Blob([sidecarText(signState.record)], { type: "application/json" });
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

  // The public key always comes from the registry, never from the .seal file
  // (a forged .seal could carry the forger's key).
  const fetchPubKey = async (forName?: string) => {
    const n = (forName ?? vName).replace(/^@/, "").toLowerCase();
    if (!n) return;
    try {
      const { data } = await jsonFetch(`/api/registry?name=${encodeURIComponent(n)}`);
      setVPublicKey(data.publicKey ?? "");
      setVRegStatus(data.publicKey ? data.status : "not registered");
    } catch {
      /* offline: leave field as-is */
    }
  };

  const loadSeal = async (f: File) => {
    try {
      const rec = JSON.parse(await f.text()) as Partial<SignatureRecord>;
      if (typeof rec.signature !== "string" || typeof rec.signer !== "string")
        throw new Error("not a .seal file");
      const n = rec.signer.replace(/^@/, "").toLowerCase();
      setVName(n);
      setVSignature(rec.signature);
      setVExtension(rec.extension ?? "");
      setVState({ kind: "idle" });
      await fetchPubKey(n);
    } catch (e) {
      setVState({ kind: "bad", reason: `Could not read .seal: ${(e as Error).message}` });
    }
  };

  const passphraseField = (id: string, placeholder: string) => (
    <input
      id={id}
      type="password"
      className="input-line mt-2 text-sm"
      placeholder={placeholder}
      value={passphrase}
      onChange={(e) => setPassphrase(e.target.value)}
      autoComplete="off"
      data-1p-ignore=""
    />
  );

  return (
    <section className="mx-auto max-w-3xl px-6 py-16">
      <h1 className="font-display text-4xl font-bold">Dashboard</h1>
      <p className="mt-3 text-[var(--ink-muted)]">
        Sign files with your registry key. Everything runs in your browser;
        the private key never leaves this page.
      </p>

      {session && (
        <div className="mt-6 flex items-center justify-between gap-4 border border-[var(--line)] bg-[var(--bg-raised)] px-4 py-3">
          <p className="text-sm">
            Signed in as <span className="font-mono-u">@{session.name}</span>
            <span className="ml-2 text-xs text-[var(--ink-muted)]">({session.status})</span>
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
                  onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                />
              </div>
              {name && !nameValid && (
                <p className="mt-1 text-xs text-[var(--danger)]">
                  3–30 chars, letters/numbers/single hyphens.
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
                placeholder={keyStatus === "locked" ? "unlock below, or paste one" : "paste your Ed25519 private key"}
                value={privateKey}
                onChange={(e) => {
                  setPrivateKey(e.target.value);
                  if (keyStatus === "legacy") setKeyStatus("none");
                }}
                autoComplete="off"
                data-1p-ignore=""
              />
              {privateKey && !keyLooksValid && (
                <p className="mt-1 text-xs text-[var(--danger)]">Key must decode to 32 bytes.</p>
              )}
              {keyStatus === "loading" && (
                <p className="mt-1 text-xs text-[var(--ink-muted)]">Checking for a key backup…</p>
              )}
              {keyStatus === "ok" && privateKey && (
                <p className="mt-1 text-xs text-[var(--success)]">✓ Key loaded, held in this page only.</p>
              )}
              {keyStatus === "error" && (
                <p className="mt-1 text-xs text-[var(--danger)]">
                  Couldn&apos;t reach the registry. Paste your key, or try again later.
                </p>
              )}

              {keyStatus === "locked" && (
                <div className="mt-2 border border-[var(--line)] bg-[var(--bg-raised)] p-3">
                  <p className="text-xs text-[var(--ink-muted)]">
                    Your key backup is encrypted. Enter its passphrase to unlock it in this page.
                  </p>
                  {passphraseField("d-unlock", "backup passphrase")}
                  <button
                    type="button"
                    className="btn mt-2 w-full"
                    disabled={!passphrase || keyBusy}
                    onClick={unlock}
                  >
                    {keyBusy ? "Unlocking…" : "Unlock key"}
                  </button>
                </div>
              )}

              {keyStatus === "legacy" && (
                <div className="mt-2 border border-[var(--danger)] p-3">
                  <p className="text-xs">
                    Your key was loaded from an older server-side copy stored without
                    encryption. Secure it: set a passphrase to keep an encrypted backup,
                    or remove the server copy entirely.
                  </p>
                  {passphraseField("d-secure", `new passphrase (${MIN_PASSPHRASE}+ chars)`)}
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      className="btn"
                      disabled={passphrase.length < MIN_PASSPHRASE || keyBusy}
                      onClick={() => saveBackup(true)}
                    >
                      Encrypt backup
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={keyBusy}
                      onClick={() => saveBackup(false)}
                    >
                      Remove server copy
                    </button>
                  </div>
                </div>
              )}

              {keyStatus === "none" && session && keyLooksValid && (
                <div className="mt-2 border border-[var(--line)] bg-[var(--bg-raised)] p-3">
                  <p className="text-xs text-[var(--ink-muted)]">
                    No backup on record. Optionally store this key encrypted with a passphrase.
                  </p>
                  {passphraseField("d-backup", `passphrase (${MIN_PASSPHRASE}+ chars)`)}
                  <button
                    type="button"
                    className="btn mt-2 w-full"
                    disabled={passphrase.length < MIN_PASSPHRASE || keyBusy}
                    onClick={async () => {
                      if ((await publicKeyFromPrivate(privateKey.trim()).catch(() => "")) !== session.publicKey) {
                        setKeyMsg({ tone: "bad", text: "That key doesn't match your registry key." });
                        return;
                      }
                      await saveBackup(true);
                    }}
                  >
                    Save encrypted backup
                  </button>
                </div>
              )}

              {session && keyStatus !== "loading" && (
                <div className="mt-2">
                  {!showRotate ? (
                    <button
                      type="button"
                      className="text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
                      onClick={() => {
                        setShowRotate(true);
                        setPassphrase("");
                      }}
                    >
                      Lost your key? Rotate to a new one
                    </button>
                  ) : (
                    <div className="border border-[var(--line)] bg-[var(--bg-raised)] p-3">
                      <p className="text-xs text-[var(--ink-muted)]">
                        Generates a new keypair in this browser and registers its public key.
                        Files signed with the old key stop verifying, and other sessions are
                        signed out.
                      </p>
                      {passphraseField("d-rotate", "backup passphrase (optional)")}
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <button type="button" className="btn" disabled={keyBusy} onClick={rotateKey}>
                          {keyBusy ? "Rotating…" : "Rotate key"}
                        </button>
                        <button type="button" className="btn" onClick={() => setShowRotate(false)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {newKey && (
                <div className="mt-2 border border-[var(--line)] bg-[var(--bg-raised)] p-3">
                  <p className="label-caps">New signing key: store it now</p>
                  <p className="font-mono-u mt-1 break-all text-xs">{newKey}</p>
                </div>
              )}
              {keyMsg && (
                <p
                  className={`mt-2 text-xs ${keyMsg.tone === "ok" ? "text-[var(--success)]" : "text-[var(--danger)]"}`}
                  role={keyMsg.tone === "bad" ? "alert" : "status"}
                >
                  {keyMsg.text}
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
          <div>
            <input
              ref={vSealInput}
              type="file"
              accept=".seal,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void loadSeal(f);
                e.target.value = "";
              }}
            />
            <button type="button" className="btn w-full" onClick={() => vSealInput.current?.click()}>
              Load a .seal file
            </button>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              Fills in the signer, extension and signature. The public key is always fetched
              from the registry.
            </p>
          </div>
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
                  onChange={(e) => {
                    setVName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
                    setVRegStatus(null);
                  }}
                  onBlur={() => fetchPubKey()}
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
                onClick={() => fetchPubKey()}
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
              {vRegStatus === "held" && (
                <span className="mt-1 block text-xs text-[var(--ink-muted)]">
                  Note: @{vName} is held in the registry but ownership has not been granted.
                </span>
              )}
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