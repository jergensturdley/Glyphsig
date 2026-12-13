import { NextRequest, NextResponse } from "next/server";
import { adminVerify, grant, listExtensionsFor, listNames, release, revokeGrant, type HoldStatus } from "@/lib/registry";
import { bad, readBody, requireAdmin, str } from "@/lib/http";
import { failResponse } from "@/lib/errors";

/** GET /api/admin/names[?status=pending|held|granted] - every registration, emails included. */
export async function GET(req: NextRequest) {
  const deny = requireAdmin(req);
  if (deny) return deny;
  const status = req.nextUrl.searchParams.get("status") as HoldStatus | null;
  if (status && !["pending", "held", "granted"].includes(status)) return bad("invalid status");
  return NextResponse.json({
    names: listNames(status ?? undefined).map((n) => ({
      name: n.name,
      status: n.status,
      email: n.email,
      emailVerifiedAt: n.emailVerifiedAt ?? null,
      createdAt: n.createdAt,
      grantedAt: n.grantedAt ?? null,
      grantSource: n.grantSource ?? null,
      paidUntil: n.paidUntil ?? null,
      extensions: listExtensionsFor(n.name).map((e) => e.ext),
    })),
  });
}

/** POST /api/admin/names { action: "verify" | "grant" | "revoke" | "release", name } */
export async function POST(req: NextRequest) {
  const deny = requireAdmin(req);
  if (deny) return deny;
  const body = await readBody(req);
  if (body instanceof NextResponse) return body;
  const action = str(body, "action");
  const name = str(body, "name")?.replace(/^@/, "").toLowerCase();
  if (!name) return bad("name required");
  const fn = { verify: adminVerify, grant, revoke: revokeGrant, release }[action ?? ""];
  if (!fn) return bad("action must be verify, grant, revoke or release");
  const r = fn(name);
  if (!r.ok) return failResponse(r);
  return NextResponse.json({ ...r, action, name });
}
