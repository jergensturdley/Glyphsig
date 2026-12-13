// Link statements, key history and the snapshot fetcher. Run with `npm test`.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "glyphsig-links-"));
process.env.GLYPHSIG_DB = path.join(dir, "registry.db");
process.env.GLYPHSIG_VERIFY = "off";

const r = await import("../lib/registry.ts");
const L = await import("../lib/links.ts");
const S = await import("../lib/link-statement.ts");
const snap = await import("../lib/snapshot.ts");

beforeEach(() => {
  r.getDb().exec("DELETE FROM names; DELETE FROM key_history; DELETE FROM link_statements; DELETE FROM sessions;");
});

function keypair() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const b = (x: string) => Buffer.from(x, "base64url").toString("base64");
  return { priv: privateKey, pub: b(publicKey.export({ format: "jwk" }).x!) };
}
const sign = (priv: crypto.KeyObject, text: string) => crypto.sign(null, Buffer.from(text), priv).toString("base64");

function claim(name: string) {
  const k = keypair();
  const res = r.reserve({ name, email: `${name}@example.com`, extensions: [], publicKey: k.pub });
  assert.equal(res.ok, true);
  return k;
}

function statement(name: string, over: Partial<import("../lib/link-statement.ts").LinkStatement> = {}) {
  return {
    signer: `@${name}`,
    kind: "endorse" as const,
    url: S.canonicalizeUrl("https://Example.com/download?utm_source=x&v=2#top").url,
    issuedAt: new Date().toISOString(),
    ...over,
  };
}

test("canonical URLs: lowercase host, no fragment, no tracking, no userinfo, http(s) only", () => {
  assert.equal(S.canonicalizeUrl("Example.COM/a?utm_source=x&id=7&fbclid=1#frag").url, "https://example.com/a?id=7");
  assert.equal(S.canonicalizeUrl("https://example.com:443/").url, "https://example.com/");
  assert.equal(S.canonicalizeUrl("https://example.com/?utm_medium=a").url, "https://example.com/");
  assert.throws(() => S.canonicalizeUrl("https://paypal.com@evil.example/login"), /user name/);
  assert.throws(() => S.canonicalizeUrl("javascript:alert(1)"), /http and https/);
  assert.throws(() => S.canonicalizeUrl("ftp://example.com/x"), /http and https/);
  assert.equal(S.canonicalizeUrl("https://xn--pypal-4ve.com/").idn, true);
  assert.equal(S.canonicalizeUrl("https://pаypal.com/").idn, true); // Cyrillic а
});

test("a statement signed by the current key is stored and verifies", () => {
  const k = claim("alice");
  const s = statement("alice", { note: "Official download" });
  const res = L.createLink("alice", s, sign(k.priv, S.statementText(s)));
  assert.equal(res.ok, true);
  const v = L.verifyLink(L.getLink((res as { id: string }).id)!);
  assert.equal(v.verdict, "valid");
  assert.equal(v.key, "current");
  const found = L.linksFor("https://example.com/download?v=2&utm_campaign=z");
  assert.equal(found.exact.length, 1);
});

test("rejects wrong signer, forged signature, stale time, non-canonical url, file-signature replay", () => {
  const k = claim("alice");
  claim("bob");
  const s = statement("alice");
  assert.equal((L.createLink("bob", s, sign(k.priv, S.statementText(s))) as { code: string }).code, "forbidden");
  assert.equal((L.createLink("alice", s, sign(keypair().priv, S.statementText(s))) as { code: string }).code, "forbidden");
  const old = statement("alice", { issuedAt: new Date(Date.now() - 3600_000).toISOString() });
  assert.match((L.createLink("alice", old, sign(k.priv, S.statementText(old))) as { error: string }).error, /too far/);
  const raw = { ...statement("alice"), url: "https://Example.com/x#y" };
  assert.match((L.createLink("alice", raw, sign(k.priv, S.statementText(raw))) as { error: string }).error, /canonical/);
  // A file signature over different bytes can't be passed off as a link signature.
  const fileSig = sign(k.priv, r.buildPayload("@alice", Buffer.from(S.statementText(s))).toString());
  assert.equal((L.createLink("alice", s, fileSig) as { code: string }).code, "forbidden");
});

test("snapshots need a hash; endorsements must not carry one", () => {
  const k = claim("alice");
  const bad1 = statement("alice", { kind: "snapshot" });
  assert.match((L.createLink("alice", bad1, sign(k.priv, S.statementText(bad1))) as { error: string }).error, /sha256/);
  const bad2 = statement("alice", { sha256: "a".repeat(64) });
  assert.match((L.createLink("alice", bad2, sign(k.priv, S.statementText(bad2))) as { error: string }).error, /no content hash/);
});

test("withdrawn and expired statements stop being valid", () => {
  const k = claim("alice");
  const s = statement("alice", { expiresAt: new Date(Date.now() + 60_000).toISOString() });
  const id = (L.createLink("alice", s, sign(k.priv, S.statementText(s))) as { id: string }).id;
  assert.equal(L.verifyLink(L.getLink(id)!, Date.now() + 120_000).verdict, "expired");
  assert.equal((L.revokeLink(id, "bob") as { code: string }).code, "not_found");
  assert.deepEqual(L.revokeLink(id, "alice"), { ok: true });
  assert.equal(L.verifyLink(L.getLink(id)!).verdict, "revoked");
});

test("routine rotation keeps old signatures valid as 'earlier'; compromise revokes them", () => {
  const k1 = claim("alice");
  const s = statement("alice");
  const id = (L.createLink("alice", s, sign(k1.priv, S.statementText(s))) as { id: string }).id;
  const fileSig = crypto.sign(null, r.buildPayload("@alice", Buffer.from("hello")), k1.priv).toString("base64");

  const k2 = keypair();
  assert.deepEqual(r.rotateKey("alice", k2.pub, undefined, "x"), { ok: true });
  assert.equal(L.verifyLink(L.getLink(id)!).key, "earlier");
  assert.equal(L.verifyLink(L.getLink(id)!).verdict, "valid");
  const fv = r.verify({ signer: "alice", fileContent: "hello", signatureB64: fileSig });
  assert.equal(fv.ok, true);
  assert.equal(fv.key?.state, "earlier");
  assert.equal((r.rotateKey("alice", k1.pub, undefined, "x") as { code: string }).code, "conflict");

  const k3 = keypair();
  // k2 was stolen: rotate away from it with compromised=true; k1 stays "earlier".
  const s2 = statement("alice", { url: "https://example.com/two" });
  const id2 = (L.createLink("alice", s2, sign(k2.priv, S.statementText(s2))) as { id: string }).id;
  assert.deepEqual(r.rotateKey("alice", k3.pub, undefined, "x", true), { ok: true });
  assert.equal(L.verifyLink(L.getLink(id2)!).verdict, "key-revoked");
  assert.equal(L.verifyLink(L.getLink(id)!).verdict, "valid");
  assert.equal(r.keyHistory("alice").length, 2);
});

test("releasing a name drops its key history and statements", () => {
  const k = claim("alice");
  const s = statement("alice");
  L.createLink("alice", s, sign(k.priv, S.statementText(s)));
  r.rotateKey("alice", keypair().pub, undefined, "x");
  r.release("alice");
  assert.equal(r.keyHistory("alice").length, 0);
  assert.equal(L.listLinks("alice").length, 0);
});

test("private and special addresses are refused", () => {
  for (const a of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.1.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "0.0.0.0"])
    assert.equal(snap.isPrivateAddress(a), true, a);
  for (const a of ["8.8.8.8", "1.1.1.1", "65.109.227.57", "2606:4700:4700::1111"]) assert.equal(snap.isPrivateAddress(a), false, a);
});

test("snapshot: hashes the body, follows redirects, refuses localhost unless allowed", async () => {
  const srv = http.createServer((req, res) => {
    if (req.url === "/go") return void res.writeHead(302, { Location: "/file" }).end();
    res.writeHead(200, { "Content-Type": "application/octet-stream" }).end("release bytes");
  });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
  const port = (srv.address() as { port: number }).port;
  try {
    await assert.rejects(snap.takeSnapshot(`http://localhost:${port}/file`), /private network/);
    // IP literals skip DNS, so they need their own check (cloud metadata, loopback, v6).
    for (const u of [`http://127.0.0.1:${port}/file`, "http://169.254.169.254/latest/meta-data/", `http://[::1]:${port}/`, "http://[::ffff:127.0.0.1]/"])
      await assert.rejects(snap.takeSnapshot(u), /private network|no domain/, u);
    process.env.GLYPHSIG_SNAPSHOT_ALLOW_PRIVATE = "1";
    const s = await snap.takeSnapshot(`http://localhost:${port}/go`);
    assert.equal(s.url, `http://localhost:${port}/file`);
    assert.equal(s.redirected, true);
    assert.equal(s.sha256, crypto.createHash("sha256").update("release bytes").digest("hex"));
  } finally {
    delete process.env.GLYPHSIG_SNAPSHOT_ALLOW_PRIVATE;
    srv.close();
  }
});
