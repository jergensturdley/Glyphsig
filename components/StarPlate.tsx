// A file's SHA-256 drawn as a star field: same bytes, same sky. Used as a
// visual fingerprint and by the blink comparator on verify.

const W = 160;
const H = 100;

export interface Star {
  x: number;
  y: number;
  r: number;
  bright: boolean;
}

export function starsFromHash(hex: string): Star[] {
  const clean = /^[0-9a-f]{64}$/i.test(hex) ? hex : "0".repeat(64);
  const b = Array.from({ length: 32 }, (_, i) => parseInt(clean.slice(i * 2, i * 2 + 2), 16));
  const stars: Star[] = [];
  for (let i = 0; i < 16; i++) {
    const bx = b[i * 2];
    const by = b[i * 2 + 1];
    const mag = (bx ^ by ^ b[(i * 7 + 3) % 32]) & 3;
    stars.push({
      x: 10 + (bx / 255) * (W - 20),
      y: 8 + (by / 255) * (H - 16),
      r: 0.7 + mag * 0.55,
      bright: mag === 3,
    });
  }
  // faint background field
  for (let i = 0; i < 24; i++) {
    const bx = b[(i * 5) % 32] ^ b[(i * 11 + 1) % 32];
    const by = b[(i * 3 + 2) % 32] ^ b[(i * 13 + 5) % 32];
    stars.push({ x: 4 + (bx / 255) * (W - 8), y: 4 + (by / 255) * (H - 8), r: 0.35, bright: false });
  }
  return stars;
}

function rotateHex(hex: string, n: number) {
  const k = (n * 7) % 64;
  return hex.slice(k) + hex.slice(0, k);
}

export default function StarPlate({
  hash,
  tone = "var(--star)",
  mode = "fill",
  className,
  label,
  tiles = 1,
}: {
  hash: string;
  tone?: string;
  mode?: "fill" | "ring";
  className?: string;
  label?: string;
  /** tiles > 1 lays a tiles x tiles sky of varied fields and crops to fill. */
  tiles?: number;
}) {
  const stars =
    tiles === 1
      ? starsFromHash(hash)
      : Array.from({ length: tiles * tiles }, (_, t) =>
          starsFromHash(rotateHex(hash, t + 1)).map((s) => ({
            ...s,
            x: s.x + (t % tiles) * W,
            y: s.y + Math.floor(t / tiles) * H,
          })),
        ).flat();
  return (
    <svg
      viewBox={`0 0 ${W * tiles} ${H * tiles}`}
      className={className}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      preserveAspectRatio={tiles === 1 ? "xMidYMid meet" : "xMidYMid slice"}
    >
      {stars.map((s, i) =>
        mode === "ring" ? (
          s.r > 0.5 ? (
            <circle key={i} cx={s.x} cy={s.y} r={s.r + 1.6} fill="none" stroke={tone} strokeWidth={0.45} />
          ) : null
        ) : (
          <g key={i}>
            {s.bright && (
              <path
                d={`M${s.x - 5} ${s.y}H${s.x + 5}M${s.x} ${s.y - 5}V${s.y + 5}`}
                stroke={tone}
                strokeWidth={0.3}
                opacity={0.7}
              />
            )}
            {s.r > 0.5 && tiles === 1 && <circle cx={s.x} cy={s.y} r={s.r * 2.6} fill={tone} opacity={0.12} />}
            <circle cx={s.x} cy={s.y} r={s.r} fill={tone} opacity={s.r > 0.5 ? 1 : 0.45} />
          </g>
        ),
      )}
    </svg>
  );
}

/** Corner fiducials etched on every plate. */
export function Fiducials() {
  const mark = "M0 7V0h7";
  return (
    <>
      {[
        "left-3 top-3",
        "right-3 top-3 rotate-90",
        "right-3 bottom-3 rotate-180",
        "left-3 bottom-3 -rotate-90",
      ].map((pos) => (
        <svg
          key={pos}
          className={`pointer-events-none absolute h-3 w-3 text-[var(--ink-3)] ${pos}`}
          viewBox="0 0 8 8"
          aria-hidden="true"
        >
          <path d={mark} fill="none" stroke="currentColor" strokeWidth="1" />
        </svg>
      ))}
    </>
  );
}

/** "No. 2F3A 9C1E" from a base64 signature. */
export function catalogNumber(signatureB64: string): string {
  try {
    const bin = atob(signatureB64);
    let hex = "";
    for (let i = 0; i < 4; i++) hex += bin.charCodeAt(i).toString(16).padStart(2, "0");
    return `${hex.slice(0, 4)} ${hex.slice(4, 8)}`.toUpperCase();
  } catch {
    return "---- ----";
  }
}
