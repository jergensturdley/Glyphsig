"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  fileToBytes,
  sha256Hex,
  sidecarText,
  signFile,
  verifyFile,
  type SignatureRecord,
} from "@/lib/client-crypto";
import type { Keyring } from "@/lib/use-keyring";
import StarPlate, { catalogNumber, Fiducials } from "@/components/StarPlate";
import { IconAltered, IconCheck, IconDownload, IconPlate, IconSeal, IconWarn, IconClose } from "@/components/icons";

type Signed = { fileName: string; record: SignatureRecord; seal: string };

type Outcome = "valid" | "altered" | "badsig" | "revoked" | "unknown";
type Verified = {
  fileName: string;
  seal: SignatureRecord;
  fileHash: string;
  outcome: Outcome;
  status?: string;
  reason?: string;
  /** Set when an earlier (retired) key made the signature. */
  keyRetiredAt?: string;
  /** The seal uses an extension the signer has since given up. */
  extensionGone?: boolean;
};

type Result =
  | { kind: "signed"; items: Signed[] }
  | { kind: "verified"; v: Verified }
  | { kind: "error"; message: string };

// An arbitrary fingerprint for the empty plate's sky.
const IDLE_SKY = "7f3a91c04be2d8165a0c9e3f72b4d1088e5c2a6f94d03b17c8e2a5f0694db31e";

const isSeal = (f: File) => /\.seal$/i.test(f.name);

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function readSeal(f: File): Promise<SignatureRecord> {
  let rec: Partial<SignatureRecord>;
  try {
    rec = JSON.parse(await f.text());
  } catch {
    throw new Error(`${f.name} isn't a readable .seal file.`);
  }
  if (typeof rec.signature !== "string" || typeof rec.signer !== "string")
    throw new Error(`${f.name} is missing its signature or signer.`);
  return rec as SignatureRecord;
}

export default function Desk({ k, onNeedKey }: { k: Keyring; onNeedKey: () => void }) {
  const [hot, setHot] = useState(false);
  const [busy, setBusy] = useState<null | "signing" | "verifying">(null);
  const [result, setResult] = useState<Result | null>(null);
  const [pendingSeal, setPendingSeal] = useState<{ file: string; rec: SignatureRecord } | null>(null);
  const [waiting, setWaiting] = useState<File[]>([]);
  const [ext, setExt] = useState<string>("");
  const input = useRef<HTMLInputElement>(null);
  const depth = useRef(0);

  const canSign = k.state === "ready" && !!k.signerName;
  const activeExt = k.extensions.includes(ext) ? ext : "";

  const sign = useCallback(
    async (files: File[]) => {
      setBusy("signing");
      setResult(null);
      try {
        const items: Signed[] = [];
        for (const f of files) {
          const record = await signFile(k.signerName, k.privateKey, await fileToBytes(f), activeExt || undefined);
          if (k.session && record.publicKey !== k.session.publicKey)
            throw new Error(`This key isn't the current key for @${k.signerName}.`);
          const seal = `${f.name}.seal`;
          download(seal, sidecarText(record));
          items.push({ fileName: f.name, record, seal });
        }
        setResult({ kind: "signed", items });
      } catch (e) {
        setResult({ kind: "error", message: (e as Error).message });
      } finally {
        setBusy(null);
      }
    },
    [k.signerName, k.privateKey, k.session, activeExt],
  );

  const verify = useCallback(async (file: File, seal: SignatureRecord) => {
    setBusy("verifying");
    setResult(null);
    setPendingSeal(null);
    try {
      const bytes = await fileToBytes(file);
      const fileHash = await sha256Hex(bytes);
      const signer = seal.signer.replace(/^@/, "").toLowerCase();
      const reg = await fetch(`/api/registry?name=${encodeURIComponent(signer)}`)
        .then((r) => r.json())
        .catch(() => ({}));
      let v: Verified;
      if (!reg.publicKey) {
        v = { fileName: file.name, seal, fileHash, outcome: "unknown", reason: `@${signer} isn't in this registry.` };
      } else {
        // Current key first, then retired ones: routine rotations keep old seals valid.
        const keys: { publicKey: string; retiredAt?: string; revoked?: boolean }[] = [
          { publicKey: reg.publicKey },
          ...(Array.isArray(reg.previousKeys) ? reg.previousKeys : []),
        ];
        let hit: (typeof keys)[number] | undefined;
        let r: { ok: boolean; reason?: string } = { ok: false };
        for (const key of keys) {
          r = await verifyFile(signer, key.publicKey, bytes, seal.signature, seal.extension || undefined);
          if (r.ok) {
            hit = key;
            break;
          }
        }
        const outcome: Outcome = hit
          ? hit.revoked
            ? "revoked"
            : "valid"
          : seal.payloadSha256 && seal.payloadSha256 !== fileHash
            ? "altered"
            : "badsig";
        v = {
          fileName: file.name,
          seal,
          fileHash,
          outcome,
          status: reg.status,
          reason: r.reason,
          keyRetiredAt: hit?.retiredAt,
          extensionGone:
            !!seal.extension && Array.isArray(reg.extensions) && !reg.extensions.includes(seal.extension),
        };
      }
      setResult({ kind: "verified", v });
    } catch (e) {
      setResult({ kind: "error", message: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }, []);

  const take = useCallback(
    async (list: File[]) => {
      if (!list.length) return;
      const seals = list.filter(isSeal);
      const others = list.filter((f) => !isSeal(f));
      try {
        if (seals.length) {
          const sealFile = seals[0];
          const rec = await readSeal(sealFile);
          const match = others.find((o) => `${o.name}.seal` === sealFile.name) ?? others[0];
          if (match) return void verify(match, rec);
          setResult(null);
          setPendingSeal({ file: sealFile.name, rec });
          return;
        }
        if (pendingSeal && others.length) return void verify(others[0], pendingSeal.rec);
        if (!canSign) {
          setResult(null);
          setWaiting(others);
          onNeedKey();
          return;
        }
        await sign(others);
      } catch (e) {
        setResult({ kind: "error", message: (e as Error).message });
      }
    },
    [pendingSeal, canSign, sign, verify, onNeedKey],
  );

  // Files dropped before the key was ready sign as soon as it is.
  useEffect(() => {
    if (canSign && waiting.length) {
      const files = waiting;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setWaiting([]);
      void sign(files);
    }
  }, [canSign, waiting, sign]);

  const reset = () => {
    setResult(null);
    setPendingSeal(null);
    setWaiting([]);
  };

  const prompt = (() => {
    if (busy === "signing") return { title: "Signing…", sub: "Exposing the plate in this browser." };
    if (busy === "verifying") return { title: "Comparing…", sub: "Blinking the file against its seal." };
    if (pendingSeal)
      return {
        title: `Now drop the file this seal belongs to`,
        sub: `${pendingSeal.file}, signed by ${pendingSeal.rec.signer}`,
      };
    if (waiting.length)
      return {
        title: `Ready to sign ${waiting.length === 1 ? waiting[0].name : `${waiting.length} files`}`,
        sub: k.state === "locked" ? "Unlock your key above and it signs straight away." : "Sign in or use your key above to sign.",
      };
    if (hot) return { title: "Let go to drop", sub: "" };
    return { title: "", sub: "" };
  })();

  return (
    <div>
      {k.extensions.length > 0 && canSign && (
        <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Sign as">
          <span className="label mr-1">Sign as</span>
          <button type="button" className="chip font-mono-u" aria-pressed={activeExt === ""} onClick={() => setExt("")}>
            @{k.signerName}
          </button>
          {k.extensions.map((e) => (
            <button
              key={e}
              type="button"
              className="chip font-mono-u"
              aria-pressed={activeExt === e}
              onClick={() => setExt(e)}
            >
              {e}.@{k.signerName}
            </button>
          ))}
        </div>
      )}

      <div
        className="plate flex min-h-[min(58vh,34rem)] cursor-pointer flex-col items-center justify-center px-6 py-14 text-center"
        data-hot={hot}
        role="button"
        tabIndex={0}
        aria-label="Drop files here, or press Enter to choose files"
        aria-busy={!!busy}
        onClick={() => !busy && input.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || e.key === " ") && !busy) {
            e.preventDefault();
            input.current?.click();
          }
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          depth.current++;
          setHot(true);
        }}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={() => {
          depth.current = Math.max(0, depth.current - 1);
          if (!depth.current) setHot(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          depth.current = 0;
          setHot(false);
          if (!busy) void take(Array.from(e.dataTransfer.files));
        }}
      >
        <Fiducials />
        <span className="font-mono-u pointer-events-none absolute left-7 top-5 text-[11px] uppercase tracking-wider text-[var(--ink-3)]">
          Plate holder · {k.signerName ? `@${k.signerName}` : "verify only"}
        </span>
        <span className="font-mono-u pointer-events-none absolute right-7 top-5 hidden text-[11px] uppercase tracking-wider text-[var(--ink-3)] sm:block">
          Ed25519 · SHA-256
        </span>
        {!result && (
          <StarPlate
            hash={IDLE_SKY}
            tiles={3}
            tone="var(--ink-3)"
            className={`pointer-events-none absolute inset-0 h-full w-full transition-opacity duration-500 ${hot ? "opacity-70" : "opacity-25"}`}
          />
        )}
        <input
          ref={input}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            void take(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />

        {result ? (
          <div className="develop w-full max-w-2xl cursor-default" onClick={(e) => e.stopPropagation()}>
            {result.kind === "signed" && <SignedView items={result.items} />}
            {result.kind === "verified" && <VerifiedView v={result.v} />}
            {result.kind === "error" && (
              <div className="mx-auto max-w-md">
                <IconWarn size={28} className="mx-auto text-[var(--halpha)]" />
                <p className="mt-3 text-lg font-medium">That didn&apos;t work</p>
                <p className="mt-1 text-[var(--ink-2)]">{result.message}</p>
              </div>
            )}
            <div className="mt-8 flex flex-wrap justify-center gap-2">
              <button type="button" className="btn btn-primary" onClick={() => { reset(); input.current?.click(); }}>
                Choose another file
              </button>
              <button type="button" className="btn btn-ghost" onClick={reset}>
                Clear
              </button>
            </div>
            <p className="hint mt-3">Or drop the next file anywhere on this plate.</p>
          </div>
        ) : (
          <div className="pointer-events-none relative max-w-lg">
            <span
              className={`mx-auto grid h-16 w-16 place-items-center rounded-full border ${
                hot ? "border-[var(--oiii)] text-[var(--oiii)]" : "border-[var(--plate-edge)] text-[var(--ink-2)]"
              } bg-[var(--ground-deep)] transition-colors`}
            >
              {pendingSeal ? <IconSeal size={26} /> : <IconPlate size={26} />}
            </span>
            <p className="font-display mt-6 text-2xl sm:text-3xl" aria-live="polite">
              {prompt.title || (
                <>
                  <span className="pointer-coarse:hidden">Drop a file to sign it</span>
                  <span className="hidden pointer-coarse:inline">Tap to choose a file to sign</span>
                </>
              )}
            </p>
            {prompt.title ? (
              prompt.sub && <p className="mt-2 text-[var(--ink-2)]">{prompt.sub}</p>
            ) : (
              <p className="mt-2 text-[var(--ink-2)]">
                <span className="pointer-coarse:hidden">Drop a file with its .seal to verify it.</span>
                <span className="hidden pointer-coarse:inline">Pick a file and its .seal together to verify it.</span>
              </p>
            )}
            {!busy && !pendingSeal && !waiting.length && (
              <p className="hint mt-6">
                <span className="pointer-coarse:hidden">
                  or <span className="link">browse your files</span>.{" "}
                </span>
                Files never leave this browser.
              </p>
            )}
            {(pendingSeal || waiting.length > 0) && !busy && (
              <button
                type="button"
                className="btn btn-ghost pointer-events-auto mt-6"
                onClick={(e) => {
                  e.stopPropagation();
                  reset();
                }}
              >
                <IconClose size={16} /> Cancel
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function SignedView({ items }: { items: Signed[] }) {
  return (
    <div className="space-y-6">
      {items.map((it) => (
        <div key={it.seal} className="grid items-center gap-6 text-left sm:grid-cols-[minmax(0,18rem)_1fr]">
          <div className="overflow-hidden rounded-lg border border-[var(--plate-edge)] bg-[var(--ground-deep)]">
            <StarPlate hash={it.record.payloadSha256} className="block w-full" label={`Star field of ${it.fileName}`} />
          </div>
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[var(--oiii)]">
              <IconCheck size={18} /> <span className="font-medium">Signed and saved</span>
            </p>
            <p className="font-display mt-2 truncate text-2xl">{it.fileName}</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-[var(--ink-2)]">Plate</dt>
              <dd className="font-mono-u">No. {catalogNumber(it.record.signature)}</dd>
              <dt className="text-[var(--ink-2)]">Signer</dt>
              <dd className="font-mono-u truncate">
                {it.record.extension ? `${it.record.extension}.` : ""}
                {it.record.signer}
              </dd>
              <dt className="text-[var(--ink-2)]">Seal</dt>
              <dd className="font-mono-u truncate">{it.seal}</dd>
            </dl>
            <button
              type="button"
              className="btn mt-4"
              onClick={() => download(it.seal, sidecarText(it.record))}
            >
              <IconDownload size={16} /> Download seal again
            </button>
          </div>
        </div>
      ))}
      <p className="hint text-left">
        Send the seal along with the file. Anyone can check it here, no account needed.
      </p>
    </div>
  );
}

function VerifiedView({ v }: { v: Verified }) {
  const tone =
    v.outcome === "valid" ? "var(--oiii)" : v.outcome === "unknown" ? "var(--sodium)" : "var(--halpha)";
  const sealHash = /^[0-9a-f]{64}$/i.test(v.seal.payloadSha256 ?? "") ? v.seal.payloadSha256 : v.fileHash;
  const signer = `${v.seal.extension ? `${v.seal.extension}.` : ""}${v.seal.signer}`;
  const head = {
    valid: "Valid",
    altered: "Altered",
    badsig: "Not signed by this name",
    revoked: "Key revoked",
    unknown: "Unknown signer",
  }[v.outcome];
  const body = {
    valid: `This is exactly the file ${signer} signed.`,
    altered: "The file has changed since it was signed. Not one byte may differ.",
    badsig: `The seal's signature doesn't match any of ${v.seal.signer}'s keys. It may be forged.`,
    revoked: `This was signed with a key ${v.seal.signer} reported lost or stolen${v.keyRetiredAt ? ` on ${new Date(v.keyRetiredAt).toLocaleDateString()}` : ""}. Don't trust it.`,
    unknown: v.reason ?? "The signer isn't in this registry.",
  }[v.outcome];

  return (
    <div className="grid items-center gap-6 text-left sm:grid-cols-[minmax(0,18rem)_1fr]">
      <figure>
      <div className="relative overflow-hidden rounded-lg border border-[var(--plate-edge)] bg-[var(--ground-deep)]">
        {/* Blink comparator: seal plate, then file plate, alternating, then held. */}
        <StarPlate hash={sealHash} mode="ring" tone="var(--ink-3)" className="absolute inset-0 block h-full w-full" />
        <StarPlate hash={sealHash} className="blink-a absolute inset-0 block h-full w-full" />
        <StarPlate
          hash={v.fileHash}
          tone={v.outcome === "altered" ? "var(--halpha)" : "var(--star)"}
          className="blink-b block w-full"
          label={v.outcome === "altered" ? "The file's stars don't match the seal's" : "The file's stars match the seal's"}
        />
      </div>
      <figcaption className="font-mono-u mt-2 flex justify-between text-xs text-[var(--ink-3)]">
        <span>Plate No. {catalogNumber(v.seal.signature)}</span>
        <span>{v.outcome === "altered" ? "stars moved" : "stars aligned"}</span>
      </figcaption>
      </figure>
      <div className="min-w-0">
        <p className="flex items-center gap-2 font-display text-4xl" style={{ color: tone }}>
          {v.outcome === "valid" ? <IconCheck size={30} /> : v.outcome === "unknown" ? <IconWarn size={30} /> : <IconAltered size={30} />}
          {head}
        </p>
        <p className="mt-3 text-[var(--ink)]">{body}</p>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-[var(--ink-2)]">File</dt>
          <dd className="truncate">{v.fileName}</dd>
          <dt className="text-[var(--ink-2)]">Signer</dt>
          <dd className="font-mono-u truncate">{signer}</dd>
          {v.status && (
            <>
              <dt className="text-[var(--ink-2)]">Name</dt>
              <dd className={v.status === "granted" ? "text-[var(--oiii)]" : "text-[var(--sodium)]"}>
                {v.status === "granted" ? "Granted" : "Held, not yet granted"}
              </dd>
            </>
          )}
          <dt className="text-[var(--ink-2)]">Signed</dt>
          <dd>{v.seal.createdAt ? new Date(v.seal.createdAt).toLocaleString() : "unknown"}</dd>
          {v.outcome === "valid" && v.keyRetiredAt && (
            <>
              <dt className="text-[var(--ink-2)]">Key</dt>
              <dd>An earlier key, retired {new Date(v.keyRetiredAt).toLocaleDateString()}</dd>
            </>
          )}
        </dl>
        {v.outcome === "valid" && v.extensionGone && (
          <p className="mt-3 text-sm text-[var(--sodium)]">
            {v.seal.signer} signed this as {v.seal.extension}.{v.seal.signer}, an extension they no longer use. The
            signature is still theirs.
          </p>
        )}
        {v.outcome === "valid" && v.status === "held" && (
          <p className="hint mt-3">
            The signature is real. A held name is reserved but its ownership hasn&apos;t been confirmed by the registry yet.
          </p>
        )}
      </div>
    </div>
  );
}

