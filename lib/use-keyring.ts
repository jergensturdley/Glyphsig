"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  decryptKeyBackup,
  encryptKeyBackup,
  generateKeypair,
  MIN_PASSPHRASE,
  publicKeyFromPrivate,
} from "@/lib/client-crypto";

export interface SessionReg {
  name: string;
  klass: string;
  status: string;
  publicKey: string;
  holdId: string;
  grantSource: string | null;
  paidUntil: string | null;
  hasBilling: boolean;
}

/**
 * checking  loading session / key material
 * none      signed in, nothing on record and nothing pasted
 * locked    encrypted backup on record, passphrase needed
 * legacy    plaintext server copy was loaded; should be secured
 * ready     key in page memory
 * out       signed out
 */
export type KeyState = "checking" | "out" | "none" | "locked" | "legacy" | "ready";

async function jsonFetch(url: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  });
  return { res, data: await res.json().catch(() => ({})) };
}

export function useKeyring() {
  const [session, setSession] = useState<SessionReg | null>(null);
  const [extensions, setExtensions] = useState<string[]>([]);
  const [state, setState] = useState<KeyState>("checking");
  const [privateKey, setPrivateKey] = useState("");
  /** Name used to sign when not signed in (key pasted by hand). */
  const [manualName, setManualName] = useState("");
  const [backup, setBackup] = useState<string | null>(null);
  const [hasBackup, setHasBackup] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  // Latest key in hand, so a sign-in after claiming keeps it.
  const keyRef = useRef("");
  useEffect(() => {
    keyRef.current = privateKey;
  }, [privateKey]);

  const loadMaterial = useCallback(async (publicKey: string) => {
    const held = keyRef.current;
    if (held && (await publicKeyFromPrivate(held).catch(() => "")) === publicKey) {
      setState("ready");
      return;
    }
    const { res, data } = await jsonFetch("/api/auth/recover-key");
    if (res.ok && data.keyBackup) {
      setBackup(data.keyBackup);
      setHasBackup(true);
      setState("locked");
    } else if (res.ok && data.legacyKeyB64) {
      setPrivateKey(data.legacyKeyB64);
      setState("legacy");
    } else setState("none");
  }, []);

  const refresh = useCallback(async () => {
    setState("checking");
    try {
      const { data } = await jsonFetch("/api/auth/session");
      if (!data.session) {
        setSession(null);
        setState(keyRef.current ? "ready" : "out");
        return;
      }
      setSession(data.session);
      const reg = await jsonFetch(`/api/registry?name=${encodeURIComponent(data.session.name)}`);
      setExtensions(Array.isArray(reg.data.extensions) ? reg.data.extensions : []);
      await loadMaterial(data.session.publicKey);
    } catch {
      setState("out");
    }
  }, [loadMaterial]);

  useEffect(() => {
    // Initial load: ask the registry who we are.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  const signerName = session?.name ?? manualName;

  const unlock = async (passphrase: string) => {
    if (!backup) return;
    const key = await decryptKeyBackup(backup, passphrase);
    if (session && (await publicKeyFromPrivate(key)) !== session.publicKey)
      throw new Error("This backup no longer matches your registry key. Rotate to get a new one.");
    setPrivateKey(key);
    setState("ready");
  };

  /** Use a pasted key. Checked against the registry before it is accepted. */
  const adoptKey = async (key: string, name?: string) => {
    const k = key.trim();
    const who = (name ?? session?.name ?? "").replace(/^@/, "").toLowerCase();
    if (!who) throw new Error("Enter the @name this key belongs to.");
    const pub = await publicKeyFromPrivate(k);
    const { res, data } = await jsonFetch(`/api/registry?name=${encodeURIComponent(who)}`);
    if (!res.ok || !data.publicKey) throw new Error(`@${who} isn't in this registry.`);
    if (data.publicKey !== pub) throw new Error(`That key isn't the current key for @${who}.`);
    if (!session) {
      setManualName(who);
      setExtensions(Array.isArray(data.extensions) ? data.extensions : []);
    }
    setPrivateKey(k);
    setState("ready");
  };

  const saveBackup = async (passphrase: string | null) => {
    const blob = passphrase ? await encryptKeyBackup(privateKey.trim(), passphrase) : null;
    const { res, data } = await jsonFetch("/api/auth/key-backup", {
      method: "PUT",
      body: JSON.stringify({ keyBackup: blob }),
    });
    if (!res.ok) throw new Error(data.error ?? "Could not save the backup.");
    setBackup(blob);
    setHasBackup(!!blob);
    setState("ready");
  };

  const rotate = async (passphrase: string, compromised = false) => {
    if (passphrase && passphrase.length < MIN_PASSPHRASE)
      throw new Error(`Use at least ${MIN_PASSPHRASE} characters for the passphrase.`);
    const kp = await generateKeypair();
    const blob = passphrase ? await encryptKeyBackup(kp.privateKeyB64, passphrase) : undefined;
    const { res, data } = await jsonFetch("/api/auth/rotate-key", {
      method: "POST",
      body: JSON.stringify({ publicKey: kp.publicKeyB64, compromised, ...(blob ? { keyBackup: blob } : {}) }),
    });
    if (!res.ok) throw new Error(data.error ?? "Rotation failed.");
    setPrivateKey(kp.privateKeyB64);
    setNewKey(kp.privateKeyB64);
    setBackup(blob ?? null);
    setHasBackup(!!blob);
    setSession((s) => (s ? { ...s, publicKey: kp.publicKeyB64 } : s));
    setState("ready");
  };

  const forgetKey = () => {
    setPrivateKey("");
    setNewKey(null);
    if (session) setState(backup ? "locked" : "none");
    else {
      setManualName("");
      setExtensions([]);
      setState("out");
    }
  };

  const signOut = async () => {
    await fetch("/api/auth/session", { method: "POST" });
    setSession(null);
    setPrivateKey("");
    setBackup(null);
    setHasBackup(false);
    setNewKey(null);
    setManualName("");
    setExtensions([]);
    setState("out");
  };

  return {
    session,
    extensions,
    setExtensions,
    state,
    privateKey,
    signerName,
    hasBackup,
    newKey,
    dismissNewKey: () => setNewKey(null),
    refresh,
    unlock,
    adoptKey,
    saveBackup,
    rotate,
    forgetKey,
    signOut,
  };
}

export type Keyring = ReturnType<typeof useKeyring>;
