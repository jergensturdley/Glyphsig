import {
  canonicalizeUrl, DEFAULT_INSTANCE, lookup, signHref, splitHost, unicodeHost, verdictText, viewHref, warningsFor,
} from "./lib.js";

const $ = (id) => document.getElementById(id);
const main = $("main");

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else n.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k);
  return n;
}

const TAG_FOR_VERDICT = {
  valid: ["Signed", "good"],
  revoked: ["Withdrawn", "bad"],
  expired: ["Expired", "meh"],
  "key-revoked": ["Key revoked", "bad"],
  "bad-signature": ["Not genuine", "bad"],
  "signer-gone": ["Signer gone", "bad"],
};

function statementItem(l) {
  const s = l.statement;
  const [label] = TAG_FOR_VERDICT[l.verdict] ?? [l.verdict];
  const tags = [
    el("span", { class: `tag ${l.verdict === "valid" ? "good" : "caution"}` }, label),
    s.kind === "snapshot" ? el("span", { class: "tag" }, "snapshot") : null,
    l.signerStatus === "granted" ? el("span", { class: "tag good", title: "The registry has granted this name" }, "granted") : null,
    l.signerStatus === "held" ? el("span", { class: "tag caution", title: "Claimed but not yet granted by the registry" }, "held") : null,
    l.key === "earlier" ? el("span", { class: "tag", title: "Signed with a key the signer has since replaced" }, "earlier key") : null,
  ];
  const meta = [`Signed ${new Date(s.issuedAt).toLocaleDateString()}`];
  if (s.expiresAt) meta.push(`${l.verdict === "expired" ? "expired" : "until"} ${new Date(s.expiresAt).toLocaleDateString()}`);
  if (l.local === true) meta.push("signature checked in this browser");
  if (l.local === null) meta.push("signature not checked locally");
  return el(
    "li",
    { class: "stmt" },
    el("div", {}, el("span", { class: "who mono" }, s.signer), ...tags),
    el("p", { class: "small", style: "color:var(--ink-2)" }, verdictText(l)),
    s.note ? el("p", { class: "note" }, `“${s.note}”`) : null,
    el("p", { class: "small" }, meta.join(" · ")),
  );
}

function hostBlock(c) {
  const shown = unicodeHost(c.host);
  const [sub, own] = splitHost(shown);
  const rest = c.url ? new URL(c.url).pathname + new URL(c.url).search : "";
  return el(
    "div",
    {},
    el("p", { class: "host mono" }, el("span", { class: "sub" }, sub), el("span", { class: "own" }, own)),
    rest && rest !== "/" ? el("p", { class: "path mono", title: c.url }, rest) : null,
  );
}

async function currentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function run() {
  const params = new URLSearchParams(location.search);
  const windowed = params.get("window") === "1";
  if (windowed) document.body.classList.add("windowed");
  const { instance = DEFAULT_INSTANCE } = await chrome.storage.sync.get("instance");
  $("opts").addEventListener("click", (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });

  let tab = null;
  let raw = params.get("url");
  if (!raw) {
    tab = await currentTab();
    raw = tab?.url ?? "";
  }
  const c = canonicalizeUrl(raw);
  const warnings = warningsFor(c);
  const badge = (state, title) => tab && chrome.runtime.sendMessage({ type: "badge", tabId: tab.id, state, title }).catch(() => {});

  if (c.disguise) {
    main.replaceChildren(hostBlock(c), ...warnings.map((w) => el("p", { class: `warn ${w.level === "warn" ? "strong" : ""}` }, w.text)));
    badge("warn", "Disguised link");
    return;
  }
  if (c.error && !c.host) {
    main.replaceChildren(
      el("p", { class: "muted" }, c.scheme ? "Glyphsig checks web links (http and https). This page isn't one." : c.error),
      ...warnings.map((w) => el("p", { class: `warn ${w.level === "warn" ? "strong" : ""}` }, w.text)),
      manualForm(),
    );
    return;
  }

  main.replaceChildren(hostBlock(c), el("p", { class: "muted" }, `Asking ${new URL(instance).host}…`));
  const r = c.error ? { state: "error", error: c.error } : await lookup(instance, c);

  const parts = [hostBlock(c)];
  for (const w of warnings) parts.push(el("p", { class: `warn ${w.level === "warn" ? "strong" : ""}` }, w.text));

  if (r.state === "vouched") {
    const valid = r.statements.filter((l) => l.verdict === "valid");
    const names = [...new Set(valid.map((l) => l.statement.signer))];
    parts.push(
      el(
        "section",
        { class: "verdict good" },
        el("h2", {}, el("span", { class: "dot" }), names.length === 1 ? `Vouched for by ${names[0]}` : `Vouched for by ${names.length} names`),
        el("p", {}, "A Glyphsig name signed this exact address. Trust it as far as you trust them."),
      ),
      el("ul", {}, r.statements.map(statementItem)),
    );
    badge(warnings.some((w) => w.level === "warn") ? "warn" : "vouched", `Vouched for by ${names.join(", ")}`);
  } else if (r.state === "unvouched") {
    parts.push(
      el(
        "section",
        { class: "verdict bad" },
        el("h2", {}, el("span", { class: "dot" }), "No current vouch"),
        el("p", {}, "Someone signed this address before, but that signature no longer counts. Treat the link as unvouched."),
      ),
      el("ul", {}, r.statements.map(statementItem)),
    );
    badge(warnings.some((w) => w.level === "warn") ? "warn" : "none", "No current vouch");
  } else if (r.state === "none") {
    parts.push(
      el(
        "section",
        { class: "verdict" },
        el("h2", {}, "Nobody has vouched for this link"),
        el(
          "p",
          {},
          "That's normal: most links are never signed. It doesn't mean the link is bad.",
          r.sameHost ? ` ${r.sameHost} other signed link${r.sameHost === 1 ? "" : "s"} on this site.` : "",
        ),
      ),
    );
    badge(warnings.some((w) => w.level === "warn") ? "warn" : "none", "Nobody has vouched for this link");
  } else {
    parts.push(el("section", { class: "verdict meh" }, el("h2", {}, "Couldn't check"), el("p", {}, r.error)));
  }
  main.replaceChildren(...parts);

  if (!c.error) {
    $("view").href = viewHref(instance, c.url);
    $("sign").href = signHref(instance, c.url);
    $("foot").hidden = false;
  }
}

function manualForm() {
  const input = el("input", { type: "url", placeholder: "Paste a link to check", "aria-label": "Link to check", required: "" });
  const form = el("form", {}, input, el("button", { class: "btn primary", type: "submit" }, "Check"));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    location.search = `?url=${encodeURIComponent(input.value)}${document.body.classList.contains("windowed") ? "&window=1" : ""}`;
  });
  return form;
}

run().catch((e) => main.replaceChildren(el("p", { class: "warn strong" }, `Something went wrong: ${e.message}`)));
