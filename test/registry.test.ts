// Registry core tests. Run with `npm test`.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "glyphsig-test-"));
process.env.GLYPHSIG_DB = path.join(dir, "registry.db");

const r = await import("../lib/registry.ts");

function setEnv(env: Record<string, string | undefined>) {
  for (const k of ["GLYPHSIG_VERIFY", "GLYPHSIG_REGISTRATION", "GLYPHSIG_AUTO_GRANT", "GLYPHSIG_SMTP_URL"])
    delete process.env[k];
  Object.assign(process.env, env);
}

beforeEach(() => {
  r.getDb().exec("DELETE FROM sessions; DELETE FROM auth_codes; DELETE FROM extensions; DELETE FROM names; DELETE FROM invites;");
  setEnv({ GLYPHSIG_VERIFY: "console" });
});

function keypair() {
  return r.generateKeypair();
}

function reserveOk(input: Partial<Parameters<typeof r.reserve>[0]> & { name: string }) {
  const res = r.reserve({ email: `${input.name}@example.com`, extensions: [], ...input });
  assert.equal(res.ok, true, (res as { error?: string }).error);
  return res as Extract<typeof res, { ok: true }>;
}

test("name rules: 3-30 chars, no double hyphen, reserved names blocked", () => {
  for (const ok of ["abc", "a-b", "x".repeat(30), "a1-2b"]) assert.ok(r.NAME_RE.test(ok), ok);
  for (const bad of ["a", "ab", "x".repeat(31), "-ab", "ab-", "a--b", "A"]) assert.ok(!r.NAME_RE.test(bad), bad);
  assert.equal(r.isAvailable("admin"), false);
  const res = r.reserve({ name: "admin", email: "a@b.co", extensions: [] });
  assert.deepEqual([res.ok, (res as { code?: string }).code], [false, "conflict"]);
});

test("server never stores a plaintext private key", () => {
  const kp = keypair();
  reserveOk({ name: "alice", publicKey: kp.publicKey });
  const api = reserveOk({ name: "bob" }); // server-generated key for API clients
  assert.ok(api.privateKeyB64);
  const rows = r.getDb().prepare("SELECT private_key_seed FROM names").all() as { private_key_seed: string | null }[];
  assert.ok(rows.every((x) => x.private_key_seed === null));
});

test("console mode: signup is pending until the code is confirmed", () => {
  const kp = keypair();
  const res = reserveOk({ name: "alice", publicKey: kp.publicKey });
  assert.equal(res.status, "pending");
  assert.match(res.verificationCode!, /^\d{6}$/);
  assert.throws(() => r.sign({ name: "alice", privateKeyB64: kp.privateKey, fileContent: "x" }));
  const wrong = res.verificationCode === "000000" ? "111111" : "000000";
  assert.equal(r.confirmSignup("alice", wrong).ok, false);
  const ok = r.confirmSignup("alice", res.verificationCode!);
  assert.equal(ok.ok, true);
  assert.equal(r.getName("alice")!.status, "held");
  assert.ok(r.getName("alice")!.emailVerifiedAt);
});

test("codes die after 5 wrong guesses", () => {
  const res = reserveOk({ name: "alice" });
  const wrong = res.verificationCode === "123456" ? "654321" : "123456";
  for (let i = 0; i < 5; i++) assert.equal(r.consumeCode("alice", "signup", wrong), false);
  assert.equal(r.consumeCode("alice", "signup", res.verificationCode!), false);
});

test("off mode: active immediately; auto-grant grants", () => {
  setEnv({ GLYPHSIG_VERIFY: "off" });
  assert.equal(reserveOk({ name: "alice" }).status, "held");
  setEnv({ GLYPHSIG_VERIFY: "off", GLYPHSIG_AUTO_GRANT: "1" });
  assert.equal(reserveOk({ name: "carol" }).status, "granted");
});

test("sign-in needs the emailed code and does not reveal registrations", () => {
  const res = reserveOk({ name: "alice" });
  r.confirmSignup("alice", res.verificationCode!);
  const hit = r.requestSignIn("alice", "ALICE@example.com");
  const missEmail = r.requestSignIn("alice", "attacker@example.com");
  const missName = r.requestSignIn("nobody", "x@example.com");
  assert.ok("kind" in hit && hit.kind === "code" && hit.deliver);
  for (const m of [missEmail, missName]) assert.ok("kind" in m && m.kind === "code" && !m.deliver);
  const code = (hit as { deliver: { code: string } }).deliver.code;
  assert.ok("ok" in r.confirmSignIn("alice", code === "999999" ? "888888" : "999999"));
  const s = r.confirmSignIn("alice", code);
  assert.ok("token" in s);
  assert.equal(r.getSessionByToken((s as { token: string }).token)?.name, "alice");
});

test("invite mode: requires an unused invite; invites are single-use", () => {
  setEnv({ GLYPHSIG_VERIFY: "off", GLYPHSIG_REGISTRATION: "invite" });
  assert.equal(r.reserve({ name: "alice", email: "a@b.co", extensions: [] }).ok, false);
  const inv = r.createInvite("for alice");
  reserveOk({ name: "alice", invite: inv });
  const again = r.reserve({ name: "bob", email: "b@b.co", extensions: [], invite: inv });
  assert.equal(again.ok, false);
  assert.equal(r.listInvites()[0].usedBy, "alice");
});

test("abandoned signup frees the name and its invite", () => {
  setEnv({ GLYPHSIG_VERIFY: "console", GLYPHSIG_REGISTRATION: "invite" });
  const inv = r.createInvite();
  reserveOk({ name: "alice", invite: inv });
  r.abandonSignup("alice");
  assert.equal(r.getName("alice"), undefined);
  assert.equal(r.listInvites()[0].usedBy, null);
  reserveOk({ name: "alice", invite: inv });
});

test("closed mode rejects signups", () => {
  setEnv({ GLYPHSIG_REGISTRATION: "closed" });
  const res = r.reserve({ name: "alice", email: "a@b.co", extensions: [] });
  assert.deepEqual([res.ok, (res as { code?: string }).code], [false, "forbidden"]);
});

test("grant flow: held -> granted, and verify reports it", () => {
  setEnv({ GLYPHSIG_VERIFY: "off" });
  const kp = keypair();
  reserveOk({ name: "alice", publicKey: kp.publicKey, extensions: ["report"] });
  const rec = r.sign({ name: "alice", privateKeyB64: kp.privateKey, fileContent: "hello", extension: "report" });
  const v1 = r.verify({ signer: "@alice", fileContent: "hello", signatureB64: rec.signature, extension: "report" });
  assert.deepEqual([v1.ok, v1.status, v1.granted], [true, "held", false]);
  assert.equal(r.grant("alice").ok, true);
  const v2 = r.verify({ signer: "alice", fileContent: "hello", signatureB64: rec.signature, extension: "report" });
  assert.deepEqual([v2.ok, v2.granted], [true, true]);
  assert.equal(r.verify({ signer: "alice", fileContent: "hellO", signatureB64: rec.signature, extension: "report" }).ok, false);
});

test("admin verify activates a pending signup; grant refuses pending", () => {
  reserveOk({ name: "alice" });
  assert.equal(r.grant("alice").ok, false);
  assert.equal(r.adminVerify("alice").ok, true);
  assert.equal(r.grant("alice").ok, true);
});

test("expired pending signups free the name and extensions", () => {
  reserveOk({ name: "alice", extensions: ["report"] });
  r.getDb().prepare("UPDATE names SET created_at = ?").run(new Date(Date.now() - r.PENDING_TTL_MS - 1000).toISOString());
  assert.equal(r.isAvailable("alice"), true);
  assert.equal(r.getExtension("report"), undefined);
});

test("rotation: new key, old signatures marked earlier, other sessions signed out, legacy seed erased", () => {
  setEnv({ GLYPHSIG_VERIFY: "off" });
  const kp = keypair();
  reserveOk({ name: "alice", publicKey: kp.publicKey });
  r.getDb().prepare("UPDATE names SET private_key_seed = ?").run(kp.privateKey); // simulate legacy row
  assert.equal(r.getKeyMaterial("alice").legacySeed, kp.privateKey);
  const s1 = r.requestSignIn("alice", "alice@example.com") as { kind: "session"; session: { token: string } };
  const s2 = r.requestSignIn("alice", "alice@example.com") as { kind: "session"; session: { token: string } };
  const rec = r.sign({ name: "alice", privateKeyB64: kp.privateKey, fileContent: "x" });
  const kp2 = keypair();
  assert.equal(r.rotateKey("alice", kp2.publicKey, undefined, s1.session.token).ok, true);
  // Routine rotation: the old signature still verifies, flagged as an earlier key.
  const old = r.verify({ signer: "alice", fileContent: "x", signatureB64: rec.signature });
  assert.equal(old.ok, true);
  assert.equal(old.key?.state, "earlier");
  assert.ok(r.getSessionByToken(s1.session.token));
  assert.equal(r.getSessionByToken(s2.session.token), undefined);
  assert.equal(r.getKeyMaterial("alice").legacySeed, undefined);
  assert.throws(() => r.sign({ name: "alice", privateKeyB64: kp.privateKey, fileContent: "x" }), /does not match/);
});

test("key backups are validated and stored opaquely", () => {
  setEnv({ GLYPHSIG_VERIFY: "off" });
  const blob = JSON.stringify({ v: 1, salt: "AA==", iv: "AA==", ct: "AA==" });
  reserveOk({ name: "alice", keyBackup: blob });
  assert.equal(r.getKeyMaterial("alice").keyBackup, blob);
  assert.equal(r.reserve({ name: "bob", email: "b@b.co", extensions: [], keyBackup: "nope" }).ok, false);
  assert.equal(r.setKeyBackup("alice", null).ok, true);
  assert.equal(r.getKeyMaterial("alice").keyBackup, undefined);
});

test("rejects malformed public keys and duplicate extension claims", () => {
  setEnv({ GLYPHSIG_VERIFY: "off" });
  assert.equal(r.reserve({ name: "alice", email: "a@b.co", extensions: [], publicKey: "abc" }).ok, false);
  reserveOk({ name: "alice", extensions: ["report"] });
  const dup = r.reserve({ name: "bob", email: "b@b.co", extensions: ["report"] });
  assert.deepEqual([dup.ok, (dup as { code?: string }).code], [false, "conflict"]);
  assert.equal(r.getName("bob"), undefined);
});

test("browser and server payloads agree (WebCrypto signature verifies on the server)", async () => {
  setEnv({ GLYPHSIG_VERIFY: "off" });
  const cc = await import("../lib/client-crypto.ts");
  const kp = await cc.generateKeypair();
  reserveOk({ name: "alice", publicKey: kp.publicKeyB64, extensions: ["doc"] });
  const bytes = crypto.randomBytes(4096);
  const rec = await cc.signFile("alice", kp.privateKeyB64, new Uint8Array(bytes), "doc");
  assert.equal(r.verify({ signer: "alice", fileContent: bytes, signatureB64: rec.signature, extension: "doc" }).ok, true);
  const blob = await cc.encryptKeyBackup(kp.privateKeyB64, "correct horse battery");
  assert.equal(await cc.decryptKeyBackup(blob, "correct horse battery"), kp.privateKeyB64);
  await assert.rejects(cc.decryptKeyBackup(blob, "wrong passphrase!"), /Wrong passphrase/);
});

test("extensions after signup: add, duplicate owner, max, remove", () => {
  const a = r.reserve({ name: "alice", email: "alice@x.co", extensions: [] });
  assert.equal(a.ok, true);
  const aliceKey = (a as { privateKeyB64: string }).privateKeyB64;
  assert.equal(r.reserve({ name: "bob", email: "bob@x.co", extensions: [] }).ok, true);
  r.adminVerify("alice");
  r.adminVerify("bob");
  assert.deepEqual(r.addExtension("alice", ".Report"), { ok: true, extensions: ["report"] });
  assert.deepEqual(r.addExtension("alice", "report"), { ok: true, extensions: ["report"] });
  assert.equal((r.addExtension("bob", "report") as { code: string }).code, "conflict");
  assert.equal((r.addExtension("bob", "bad--ext") as { code: string }).code, "invalid");
  for (let i = 0; i < 9; i++) assert.equal(r.addExtension("alice", `e${i}`).ok, true);
  assert.equal((r.addExtension("alice", "one-more") as { code: string }).code, "conflict");
  assert.equal((r.removeExtension("bob", "report") as { code: string }).code, "not_found");
  // A seal made as report.@alice stays valid after she gives report up, flagged.
  const rec = r.sign({ name: "alice", privateKeyB64: aliceKey, fileContent: "q3", extension: "report" });
  assert.equal(r.verify({ signer: "alice", fileContent: "q3", signatureB64: rec.signature, extension: "report" }).extensionHeld, true);
  assert.equal(r.removeExtension("alice", "report").ok, true);
  const after = r.verify({ signer: "alice", fileContent: "q3", signatureB64: rec.signature, extension: "report" });
  assert.equal(after.ok, true);
  assert.equal(after.extensionHeld, false);
  assert.equal(r.addExtension("bob", "report").ok, true);
});
