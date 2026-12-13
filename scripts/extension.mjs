#!/usr/bin/env node
// Build the Chrome extension and its Chrome Web Store package.
//
//   node scripts/extension.mjs check            is a rebuild needed? (exit 0 yes-or-no, prints why)
//   node scripts/extension.mjs package [--bump patch|minor|major] [--force]
//   node scripts/extension.mjs assets           store screenshots and promo tiles (needs Chromium)
//   node scripts/extension.mjs store [--bump …]  package + assets + listing, only if inputs changed
//
// Output goes to dist/extension/ (gitignored). extension/store/build.json is
// committed and records the version and input hash of the last package, so
// a change to the extension without a version bump is caught: the Web Store
// rejects an upload that reuses a version.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXT = path.join(ROOT, "extension");
const STORE = path.join(EXT, "store");
const OUT = path.join(ROOT, "dist", "extension");
const RECORD = path.join(STORE, "build.json");

/** Files that ship in the zip. Anything else under extension/ (README, store/) stays out. */
const RUNTIME = /^(manifest\.json|[a-z-]+\.(js|html|css)|icons\/\d+\.png)$/;
const ALLOWED_PERMISSIONS = ["activeTab", "contextMenus", "storage"];

const args = process.argv.slice(2);
const cmd = args[0] ?? "check";
const flag = (name) => args.includes(`--${name}`);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const log = (s) => console.log(`[extension] ${s}`);
const die = (s) => {
  console.error(`[extension] ${s}`);
  process.exit(1);
};

function walk(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p, base) : [path.relative(base, p).split(path.sep).join("/")];
  });
}

const runtimeFiles = () => walk(EXT).filter((f) => RUNTIME.test(f)).sort();
const manifest = () => JSON.parse(fs.readFileSync(path.join(EXT, "manifest.json"), "utf8"));
const record = () => (fs.existsSync(RECORD) ? JSON.parse(fs.readFileSync(RECORD, "utf8")) : null);

/** Hash of every shipped file except the version line, so a bump alone isn't a "change". */
function inputsHash() {
  const h = createHash("sha256");
  for (const f of runtimeFiles()) {
    let body = fs.readFileSync(path.join(EXT, f));
    if (f === "manifest.json") {
      const m = JSON.parse(body);
      delete m.version;
      body = Buffer.from(JSON.stringify(m));
    }
    h.update(f).update("\0").update(body).update("\0");
  }
  return h.digest("hex");
}

function validate() {
  const m = manifest();
  const problems = [];
  if (m.manifest_version !== 3) problems.push("manifest_version must be 3");
  if (!/^\d+\.\d+\.\d+$/.test(m.version)) problems.push(`version "${m.version}" must be x.y.z`);
  for (const p of m.permissions ?? []) if (!ALLOWED_PERMISSIONS.includes(p)) problems.push(`unexpected permission "${p}" (update the store listing's justifications, then ALLOWED_PERMISSIONS)`);
  if (m.host_permissions?.length) problems.push("host_permissions would need a new store justification");
  if ((m.description ?? "").length > 132) problems.push("description is over 132 characters");
  for (const s of ["16", "32", "48", "128"]) if (!fs.existsSync(path.join(EXT, m.icons?.[s] ?? "-"))) problems.push(`icon ${s} missing`);
  const files = runtimeFiles();
  for (const f of files.filter((x) => x.endsWith(".js"))) {
    const src = fs.readFileSync(path.join(EXT, f), "utf8");
    if (/\beval\(|new Function\(|https?:\/\/[^"'`\s]+\.js\b/.test(src)) problems.push(`${f}: remote or dynamic code is not allowed in MV3`);
  }
  for (const f of files.filter((x) => x.endsWith(".html"))) {
    const src = fs.readFileSync(path.join(EXT, f), "utf8");
    if (/<script(?![^>]*\bsrc=)[^>]*>/.test(src)) problems.push(`${f}: inline scripts break the extension CSP`);
    for (const [, ref] of src.matchAll(/(?:src|href)="([^"#?:]+)"/g)) if (!fs.existsSync(path.join(EXT, ref))) problems.push(`${f}: missing ${ref}`);
  }
  if (problems.length) die("manifest check failed:\n  - " + problems.join("\n  - "));
  return m;
}

function status() {
  const m = validate();
  const r = record();
  const hash = inputsHash();
  if (!r) return { need: true, why: "never packaged", m, hash, bumpNeeded: false };
  if (r.inputsHash === hash && r.version === m.version) return { need: false, why: `up to date (v${m.version})`, m, hash };
  if (r.inputsHash !== hash && r.version === m.version)
    return { need: true, why: `extension changed since v${r.version} was packaged`, m, hash, bumpNeeded: true };
  return { need: true, why: r.inputsHash === hash ? `version bumped to ${m.version}` : `extension changed, now v${m.version}`, m, hash, bumpNeeded: false };
}

function bump(kind) {
  const p = path.join(EXT, "manifest.json");
  const src = fs.readFileSync(p, "utf8");
  const m = JSON.parse(src);
  const [a, b, c] = m.version.split(".").map(Number);
  const next = kind === "major" ? `${a + 1}.0.0` : kind === "minor" ? `${a}.${b + 1}.0` : `${a}.${b}.${c + 1}`;
  fs.writeFileSync(p, src.replace(`"version": "${m.version}"`, `"version": "${next}"`));
  log(`version ${m.version} -> ${next}`);
}

/** Deterministic zip: sorted entries, fixed timestamps, no extra attributes. */
function zip(version) {
  const stage = path.join(OUT, `glyphsig-extension-${version}`);
  fs.rmSync(stage, { recursive: true, force: true });
  for (const f of runtimeFiles()) {
    const to = path.join(stage, f);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(EXT, f), to);
    fs.utimesSync(to, new Date("2026-01-01T00:00:00Z"), new Date("2026-01-01T00:00:00Z"));
  }
  const file = path.join(OUT, `glyphsig-extension-${version}.zip`);
  fs.rmSync(file, { force: true });
  execFileSync("zip", ["-X", "-D", "-q", "-9", file, ...runtimeFiles()], { cwd: stage, env: { ...process.env, TZ: "UTC" } });
  return file;
}

function pack() {
  if (opt("bump")) bump(opt("bump"));
  const s = status();
  if (s.bumpNeeded && !flag("force"))
    die(`${s.why}, but manifest version is still ${s.m.version}. The Web Store rejects a reused version. Re-run with --bump patch (or minor/major).`);
  fs.mkdirSync(OUT, { recursive: true });
  const file = zip(s.m.version);
  const sha = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  fs.writeFileSync(RECORD, JSON.stringify({ version: s.m.version, inputsHash: s.hash, zipSha256: sha }, null, 2) + "\n");
  log(`packaged ${path.relative(ROOT, file)} (${(fs.statSync(file).size / 1024).toFixed(1)} KB, sha256 ${sha.slice(0, 12)}…)`);
  return file;
}

// ---------- store assets ----------

async function chromium() {
  let pw;
  try {
    pw = await import("playwright-core");
  } catch {
    die("store assets need playwright-core: npm install");
  }
  const candidates = [
    process.env.CHROME_PATH,
    (() => {
      try {
        return pw.chromium.executablePath();
      } catch {
        return undefined;
      }
    })(),
  ];
  const cache = path.join(process.env.HOME ?? "", "Library/Caches/ms-playwright");
  if (fs.existsSync(cache))
    for (const d of fs.readdirSync(cache).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse())
      candidates.push(path.join(cache, d, "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"));
  const exe = candidates.find((p) => p && fs.existsSync(p));
  if (!exe) die("no Chromium found. Set CHROME_PATH or run: npx playwright-core install chromium");
  return pw.chromium.launch({ executablePath: exe, headless: true });
}

/** Serve extension/ and store/ over http so ES modules load (file:// blocks them). */
function serve() {
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json" };
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "");
    // Blank secure-context page to draw on: WebCrypto (the popup's local check) needs one.
    if (rel === "__stage") return res.writeHead(200, { "Content-Type": "text/html" }).end("<!doctype html><title>stage</title>");
    const p = path.join(EXT, rel);
    if (!p.startsWith(EXT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": types[path.extname(p)] ?? "application/octet-stream" });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server)));
}

async function fixtures() {
  // Real signatures, so the popup's local check passes exactly as it would live.
  const { generateKeyPairSync, sign } = await import("node:crypto");
  const { statementText } = await import(path.join(EXT, "lib.js"));
  const mk = (signer, url, extra = {}) => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const statement = { signer, kind: "endorse", url, issuedAt: "2026-12-01T15:00:00.000Z", expiresAt: null, sha256: null, note: null, ...extra.statement };
    const text = statementText(statement);
    return {
      id: "x",
      statement,
      text,
      publicKey: publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64"),
      signature: sign(null, Buffer.from(text), privateKey).toString("base64"),
      verdict: "valid",
      key: "current",
      signerStatus: "granted",
      granted: true,
      revokedAt: null,
      ...extra.link,
    };
  };
  return {
    "https://downloads.northwind.example/app-2.4.dmg": {
      statements: [mk("@northwind", "https://downloads.northwind.example/app-2.4.dmg", { statement: { note: "Official macOS build of Northwind 2.4" } })],
      sameHost: 3,
    },
    "https://example.com/spring-offer": {
      statements: [mk("@northwind", "https://example.com/spring-offer", { link: { verdict: "revoked", revokedAt: "2026-12-10T09:00:00.000Z" } })],
      sameHost: 0,
    },
  };
}

const SHOTS = [
  {
    file: "screenshot-1-vouched.png",
    url: "https://downloads.northwind.example/app-2.4.dmg",
    title: "See who vouches for a link",
    body: "Before you download or log in, check that the address was signed by the name you expect. The signature is checked in your browser.",
  },
  {
    file: "screenshot-2-lookalike.png",
    url: "https://xn--pypal-4ve.com/login",
    title: "Catch lookalike addresses",
    body: "Letters from another alphabet can make a fake site look real. Glyphsig points them out.",
  },
  {
    file: "screenshot-3-disguise.png",
    url: "https://paypal.com@account-help.example/verify",
    title: "See where a link really goes",
    body: "Anything before an @ is ignored by your browser. Glyphsig shows the real destination.",
  },
  {
    file: "screenshot-4-withdrawn.png",
    url: "https://example.com/spring-offer",
    title: "Know when a vouch is withdrawn",
    body: "Signers can take back a link. Expired, withdrawn and stolen-key signatures never count.",
  },
  {
    file: "screenshot-5-private.png",
    url: "https://www.paypal.com.secure-login.example/signin",
    title: "Checks only when you ask",
    body: "No browsing history, no tracking. One address is looked up when you click, and nothing is stored.",
  },
];

const STAGE_CSS = `
  * { box-sizing: border-box; margin: 0; }
  body { width: WIDTHpx; height: HEIGHTpx; overflow: hidden; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    background: radial-gradient(1200px 700px at 78% 40%, oklch(0.24 0.04 250), oklch(0.13 0.025 258)); color: oklch(0.95 0.01 240); }
  .stars { position: absolute; inset: 0; }
  .wrap { position: relative; display: flex; align-items: center; height: 100%; padding: 0 96px; gap: 72px; }
  .copy { flex: 1; }
  .brand { display: flex; align-items: center; gap: 12px; font-weight: 600; font-size: 22px; color: oklch(0.82 0.12 178); }
  h1 { font-size: 48px; line-height: 1.08; letter-spacing: -0.02em; margin-top: 28px; font-weight: 650; text-wrap: balance; }
  p { font-size: 22px; line-height: 1.45; margin-top: 20px; color: oklch(0.78 0.03 245); max-width: 30ch; }
  .frame { width: 380px; border-radius: 14px; overflow: hidden; border: 1px solid oklch(0.35 0.035 248);
    box-shadow: 0 30px 80px oklch(0 0 0 / 0.55); transform: scale(1.32); transform-origin: center; flex: none; margin-right: 60px; }
  iframe { display: block; width: 380px; border: 0; background: oklch(0.155 0.028 258); }
`;

function stars(w, h, n, seed = 7) {
  let x = seed;
  const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
  return `<svg class="stars" width="${w}" height="${h}">${Array.from({ length: n }, () => `<circle cx="${(rnd() * w).toFixed(1)}" cy="${(rnd() * h).toFixed(1)}" r="${(rnd() * 1.3 + 0.2).toFixed(2)}" fill="white" opacity="${(rnd() * 0.5 + 0.1).toFixed(2)}"/>`).join("")}</svg>`;
}

async function assets() {
  validate();
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium();
  const data = await fixtures();
  fs.mkdirSync(OUT, { recursive: true });
  const ctx = await browser.newContext({ colorScheme: "dark", deviceScaleFactor: 1 });
  // Stand-ins for the chrome.* APIs and the registry, so the real popup renders.
  await ctx.addInitScript((fx) => {
    const origFetch = window.fetch.bind(window);
    window.chrome = {
      storage: { sync: { get: async () => ({ instance: "https://glyphsig.dev" }), set: async () => {} } },
      runtime: { sendMessage: async () => {}, openOptionsPage: () => {} },
      tabs: { query: async () => [] },
    };
    window.fetch = async (u, init) => {
      const s = String(u);
      if (!s.startsWith("https://glyphsig.dev/api/links/lookup")) return origFetch(u, init);
      const url = new URL(s).searchParams.get("url");
      const hit = fx[url] ?? { statements: [], sameHost: 0 };
      return new Response(JSON.stringify({ url, ...hit }), { headers: { "Content-Type": "application/json" } });
    };
  }, data);
  const page = await ctx.newPage();
  await page.goto(`${base}/__stage`);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  const stage = async (w, h, inner) => {
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(`<html><head><style>${STAGE_CSS.replace("WIDTH", w).replace("HEIGHT", h)}</style></head><body>${stars(w, h, Math.round((w * h) / 5000))}${inner}</body></html>`, { waitUntil: "load" });
  };
  const brand = `<div class="brand"><img src="${base}/icons/48.png" width="36" height="36" alt="">Glyphsig</div>`;

  for (const s of SHOTS) {
    await stage(1280, 800, `<div class="wrap"><div class="copy">${brand}<h1>${s.title}</h1><p>${s.body}</p></div><div class="frame"><iframe id="f" src="${base}/popup.html?url=${encodeURIComponent(s.url)}"></iframe></div></div>`);
    const frame = page.frame({ url: /popup\.html/ });
    await frame.waitForFunction(() => !/Checking…|Asking /.test(document.querySelector("main").innerText), null, { timeout: 10000 });
    if (s.file.includes("vouched") && !(await frame.evaluate(() => document.body.innerText.includes("checked in this browser"))))
      die("the vouched screenshot did not verify its signature locally");
    const hgt = await frame.evaluate(() => document.documentElement.scrollHeight);
    await page.evaluate((x) => (document.getElementById("f").style.height = `${Math.min(x, 540)}px`), hgt);
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(OUT, s.file) });
    log(`wrote ${s.file}`);
  }

  // Promo tiles: small (required) and marquee (optional).
  const tile = (w, h, size, sub) =>
    `<div style="position:relative;height:100%;display:flex;flex-direction:column;justify-content:center;padding:0 ${Math.round(w * 0.08)}px">
      <div class="brand" style="font-size:${size * 0.55}px"><img src="${base}/icons/128.png" width="${size}" height="${size}" alt="">Glyphsig</div>
      <h1 style="font-size:${size * 0.62}px;margin-top:${size * 0.35}px;max-width:16ch">See who vouches for a link</h1>
      ${sub ? `<p style="font-size:${size * 0.32}px;max-width:36ch">${sub}</p>` : ""}</div>`;
  await stage(440, 280, tile(440, 280, 44, ""));
  await page.screenshot({ path: path.join(OUT, "promo-small-440x280.png") });
  await stage(1400, 560, tile(1400, 560, 72, "Signed links, lookalike warnings, and nothing tracked."));
  await page.screenshot({ path: path.join(OUT, "promo-marquee-1400x560.png") });
  fs.copyFileSync(path.join(EXT, "icons/128.png"), path.join(OUT, "store-icon-128.png"));
  log("wrote promo tiles and store icon");

  await browser.close();
  server.close();
  if (errors.length) die("popup errors while rendering:\n  " + errors.join("\n  "));
}

function listing() {
  const m = manifest();
  const src = fs.readFileSync(path.join(STORE, "listing.md"), "utf8").replaceAll("{{version}}", m.version);
  fs.writeFileSync(path.join(OUT, "LISTING.md"), src);
  log("wrote LISTING.md (copy-paste text for the store dashboard)");
}

// ---------- main ----------

if (cmd === "check") {
  const s = status();
  log(`${s.need ? "rebuild needed" : "no rebuild needed"}: ${s.why}${s.bumpNeeded ? " (bump the version first)" : ""}`);
  if (flag("strict") && s.bumpNeeded) process.exit(1);
} else if (cmd === "package") {
  pack();
} else if (cmd === "assets") {
  await assets();
} else if (cmd === "store") {
  const s = status();
  const have = fs.existsSync(path.join(OUT, `glyphsig-extension-${s.m.version}.zip`)) && fs.existsSync(path.join(OUT, "promo-small-440x280.png"));
  if (!s.need && have && !flag("force") && !opt("bump")) {
    log(`${s.why}; dist/extension already has it. Use --force to rebuild anyway.`);
  } else {
    pack();
    await assets();
    listing();
    log(`store package ready in ${path.relative(ROOT, OUT)}/`);
  }
} else {
  die(`unknown command "${cmd}". Use check, package, assets or store.`);
}
