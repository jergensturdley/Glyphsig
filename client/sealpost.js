#!/usr/bin/env node
// Sealpost offline client.
// Sign and verify files with Sealpost Ed25519 registry keys, fully offline.
// No dependencies — uses node:crypto only. Canonical payload format matches
// lib/registry.ts and lib/client-crypto.ts exactly:
//   header = "sealpost/v1\n<signer>\n[.<extension>]\n<sha256-of-file-hex>\n"
//   payload = header + file bytes.
//
// Usage:
//   sealpost sign   --name <name> --key <base64-private-key> --file <path> [--ext <ext>] [--out <sidecar>]
//   sealpost verify --name <name> --key <base64-public-key>  --file <path> [--ext <ext>] [--sidecar <path>]
//   sealpost keygen                          # generate a fresh keypair (print both)
//
// Exit codes: 0 ok, 1 error, 2 verification failed.

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        args[key] = next;
        i++;
      } else {
        args[key] = true;
      }
    } else {
      args._.push(a);
    }
  }
  return args;
}

function buildPayload(signer, fileBytes, extension) {
  const digest = crypto.createHash("sha256").update(fileBytes).digest("hex");
  const header = `sealpost/v1\n${signer}\n${extension ? `.${extension}` : ""}\n${digest}\n`;
  return Buffer.concat([Buffer.from(header), fileBytes]);
}

function wrapEd25519Pkcs8(raw32) {
  const header = Buffer.from("302e020100300506032b657004220420", "hex");
  return Buffer.concat([header, raw32]);
}

function wrapEd25519Spki(raw32) {
  const header = Buffer.from("302a300506032b6570032100", "hex");
  return Buffer.concat([header, raw32]);
}

function cmdSign(args) {
  const { name, key, file, ext, out } = args;
  if (!name || !key || !file) {
    console.error("sign requires --name, --key, --file");
    process.exit(1);
  }
  const signer = `@${String(name).replace(/^@/, "").toLowerCase()}`;
  const extension = ext ? String(ext).toLowerCase() : undefined;
  const fileBytes = fs.readFileSync(file);
  const privBuf = Buffer.from(key, "base64");
  if (privBuf.length !== 32) {
    console.error("private key must be 32 raw bytes (base64)");
    process.exit(1);
  }
  const privateKey = crypto.createPrivateKey({
    key: wrapEd25519Pkcs8(privBuf),
    format: "der",
    type: "pkcs8",
  });
  const payload = buildPayload(signer, fileBytes, extension);
  const signature = crypto.sign(null, payload, privateKey);
  // Derive public key for the record.
  const publicKey = crypto
    .createPublicKey(privateKey)
    .export({ type: "spki", format: "der" })
    .subarray(-32)
    .toString("base64");
  const record = {
    signature: signature.toString("base64"),
    publicKey,
    signer,
    ...(extension ? { extension } : {}),
    payloadSha256: crypto.createHash("sha256").update(fileBytes).digest("hex"),
    createdAt: new Date().toISOString(),
  };
  const sidecarPath = out || `${file}.seal`;
  fs.writeFileSync(sidecarPath, JSON.stringify(record, null, 2) + "\n");
  console.log(JSON.stringify(record, null, 2));
  console.error(`\nsidecar written: ${sidecarPath}`);
}

function cmdVerify(args) {
  const { name, key, file, ext, sidecar } = args;
  if (!name || !key || !file) {
    console.error("verify requires --name, --key, --file");
    process.exit(1);
  }
  let record;
  if (sidecar) {
    record = JSON.parse(fs.readFileSync(sidecar, "utf8"));
  } else if (args["signature"]) {
    record = { signature: args["signature"], extension: ext };
  } else {
    // try default sidecar path
    const def = `${file}.seal`;
    if (fs.existsSync(def)) record = JSON.parse(fs.readFileSync(def, "utf8"));
    else {
      console.error("no --sidecar, --signature, or default .seal file found");
      process.exit(1);
    }
  }
  const signer = `@${String(name).replace(/^@/, "").toLowerCase()}`;
  const extension = record.extension || (ext ? String(ext).toLowerCase() : undefined);
  const fileBytes = fs.readFileSync(file);
  const pubBuf = Buffer.from(key, "base64");
  if (pubBuf.length !== 32) {
    console.error("public key must be 32 raw bytes (base64)");
    process.exit(1);
  }
  const payload = buildPayload(signer, fileBytes, extension);
  let ok = false;
  try {
    const publicKey = crypto.createPublicKey({
      key: wrapEd25519Spki(pubBuf),
      format: "der",
      type: "spki",
    });
    ok = crypto.verify(null, payload, publicKey, Buffer.from(record.signature, "base64"));
  } catch (e) {
    console.error(`verify error: ${e.message}`);
    process.exit(1);
  }
  if (ok) {
    console.log(`✓ valid signature by ${signer}${extension ? `.${extension}` : ""}`);
    process.exit(0);
  } else {
    console.error(`✗ signature mismatch for ${signer}`);
    process.exit(2);
  }
}

function cmdKeygen() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "der" },
    privateKeyEncoding: { type: "pkcs8", format: "der" },
  });
  const rawPub = publicKey.subarray(publicKey.length - 32).toString("base64");
  const rawPriv = privateKey
    .subarray(privateKey.length - 32, privateKey.length - 32 + 64)
    .toString("base64");
  console.log(JSON.stringify({ publicKey: rawPub, privateKey: rawPriv }, null, 2));
}

function main() {
  const argv = process.argv.slice(2);
  const args = parseArgs(argv);
  const cmd = args._[0];
  switch (cmd) {
    case "sign":
      cmdSign(args);
      break;
    case "verify":
      cmdVerify(args);
      break;
    case "keygen":
      cmdKeygen();
      break;
    default:
      console.error(`sealpost — offline signing client\n\nCommands:\n  sign    Sign a file\n  verify  Verify a file\n  keygen  Generate a fresh Ed25519 keypair\n\nRun 'sealpost <command> --help' for options.`);
      process.exit(cmd ? 1 : 0);
  }
}

main();