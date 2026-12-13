"use client";

import { useState } from "react";
import type { Keyring } from "@/lib/use-keyring";
import { IconClose } from "@/components/icons";

const EXT_RE = /^(?!.*--)[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;
const MAX = 10;

async function call(url: string, init: RequestInit) {
  const r = await fetch(url, { ...init, headers: init.body ? { "Content-Type": "application/json" } : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error ?? "Something went wrong.");
  return d.extensions as string[];
}

/** Add or give up signing extensions (report.@you) after signup. */
export default function ExtensionManager({ k }: { k: Keyring }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<null | { ext: string; free: boolean; owner?: string }>(null);
  if (!k.session || k.session.status === "pending") return null;
  const name = k.session.name;
  const v = value.trim().toLowerCase().replace(/^\.|\.$/g, "").replace(/\.@.*$/, "");
  const valid = EXT_RE.test(v);
  const full = k.extensions.length >= MAX;

  const lookup = async (ext: string) => {
    if (!EXT_RE.test(ext)) return setCheck(null);
    const r = await fetch(`/api/extensions?ext=${encodeURIComponent(ext)}`).then((x) => x.json()).catch(() => null);
    if (r && r.ext === ext) setCheck({ ext, free: !!r.available, owner: r.owner });
  };

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      k.setExtensions(await call("/api/extensions", { method: "PUT", body: JSON.stringify({ ext: v }) }));
      setValue("");
      setCheck(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (ext: string) => {
    if (!confirm(`Give up ${ext}.@${name}? Files already signed as ${ext}.@${name} stay valid but are marked as an extension you no longer use, and someone else could claim ${ext}.`))
      return;
    setError(null);
    try {
      k.setExtensions(await call(`/api/extensions?ext=${encodeURIComponent(ext)}`, { method: "DELETE" }));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <section className="panel px-4 py-3" aria-labelledby="ext-h">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="ext-h" className="text-sm font-medium">
          Signing names
        </h2>
        <span className="hint">Sign as {k.extensions.length ? "@" + name + " or an extension" : "@" + name}. Extensions like <span className="font-mono-u">report.@{name}</span> are separate identities.</span>
        <button type="button" className="btn btn-ghost ml-auto min-h-0 py-1 text-xs" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Done" : k.extensions.length ? "Manage" : "Add an extension"}
        </button>
      </div>
      {open && (
        <div className="develop mt-3 grid gap-3 border-t border-[var(--line)] pt-3">
          {k.extensions.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Your extensions">
              {k.extensions.map((e) => (
                <li key={e} className="chip font-mono-u flex items-center gap-1.5 pr-1.5">
                  {e}.@{name}
                  <button
                    type="button"
                    className="rounded p-0.5 text-[var(--ink-3)] hover:text-[var(--halpha)]"
                    aria-label={`Give up ${e}.@${name}`}
                    onClick={() => void remove(e)}
                  >
                    <IconClose size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid && !full) void add();
            }}
          >
            <label className="block min-w-0 flex-1">
              <span className="label">New extension</span>
              <div className="mt-1 flex items-center gap-1">
                <input
                  className="field font-mono-u"
                  placeholder="report"
                  value={value}
                  maxLength={30}
                  disabled={full}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => {
                    setValue(e.target.value);
                    setCheck(null);
                  }}
                  onBlur={() => void lookup(v)}
                />
                <span className="font-mono-u shrink-0 text-[var(--ink-2)]">.@{name}</span>
              </div>
            </label>
            <button className="btn btn-primary" disabled={!valid || busy || full || check?.free === false}>
              {busy ? "Claiming…" : "Claim"}
            </button>
          </form>
          <p className="hint -mt-1">
            {full
              ? `You have the maximum of ${MAX}. Give one up to add another.`
              : value && !valid
                ? "Use lowercase letters, digits and single hyphens."
                : check && !check.free
                  ? `${check.ext}. belongs to ${check.owner}.`
                  : check?.free
                    ? `${check.ext}. is free.`
                    : `Up to ${MAX}. Each extension has one owner across the registry.`}
          </p>
          {error && <p className="text-sm text-[var(--halpha)]">{error}</p>}
        </div>
      )}
    </section>
  );
}
