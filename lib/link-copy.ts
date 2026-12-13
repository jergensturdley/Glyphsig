// Plain-language wording for link verdicts, shared by every view.
export type Verdict = "valid" | "revoked" | "expired" | "key-revoked" | "bad-signature" | "signer-gone";

export interface PublicLink {
  id: string;
  statement: {
    signer: string;
    kind: "endorse" | "snapshot";
    url: string;
    issuedAt: string;
    expiresAt: string | null;
    sha256: string | null;
    note: string | null;
  };
  text: string;
  plate: string;
  publicKey: string;
  signature: string;
  verdict: Verdict;
  key: "current" | "earlier" | "revoked" | null;
  signerStatus: "held" | "granted" | null;
  granted: boolean;
  revokedAt: string | null;
  lastCheck: { at: string; outcome: "same" | "changed" | "error" } | null;
}

export const VERDICT: Record<Verdict, { head: string; tone: string; good: boolean }> = {
  valid: { head: "Signed", tone: "var(--oiii)", good: true },
  revoked: { head: "Withdrawn", tone: "var(--halpha)", good: false },
  expired: { head: "Expired", tone: "var(--sodium)", good: false },
  "key-revoked": { head: "Key revoked", tone: "var(--halpha)", good: false },
  "bad-signature": { head: "Not genuine", tone: "var(--halpha)", good: false },
  "signer-gone": { head: "Signer gone", tone: "var(--halpha)", good: false },
};

export function verdictText(l: PublicLink): string {
  const who = l.statement.signer;
  switch (l.verdict) {
    case "valid":
      return l.statement.kind === "snapshot"
        ? `${who} vouches for this link as it was on ${new Date(l.statement.issuedAt).toLocaleDateString()}.`
        : `${who} vouches for this link.`;
    case "revoked":
      return `${who} withdrew this on ${new Date(l.revokedAt!).toLocaleDateString()}. Treat the link as unvouched.`;
    case "expired":
      return `${who}'s vouch ran out on ${new Date(l.statement.expiresAt!).toLocaleDateString()}.`;
    case "key-revoked":
      return `This was signed with a key ${who} reported lost or stolen. Don't trust it.`;
    case "bad-signature":
      return `The signature doesn't match ${who}'s keys.`;
    case "signer-gone":
      return `${who} is no longer in this registry.`;
  }
}

export const KIND_TEXT = {
  endorse: "Endorsement: the signer vouches for this address.",
  snapshot: "Snapshot: the signer vouches for exactly what was at this address when signed.",
} as const;

const SECOND_LEVEL = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "com.au", "net.au", "org.au", "co.nz", "co.jp", "co.kr",
  "com.br", "com.mx", "co.in", "com.cn", "com.tw", "co.za", "com.tr", "com.sg", "com.hk",
]);

/**
 * Split a host so the part that decides who owns it stands out:
 * "paypal.com.evil.example" -> ["paypal.com.", "evil.example"].
 */
export function splitHost(host: string): [string, string] {
  const parts = host.split(".");
  const take = parts.length >= 3 && SECOND_LEVEL.has(parts.slice(-2).join(".")) ? 3 : 2;
  if (parts.length <= take) return ["", host];
  return [parts.slice(0, -take).join(".") + ".", parts.slice(-take).join(".")];
}
