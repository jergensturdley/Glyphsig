// Right-click "Check link with Glyphsig", and the toolbar badge after a check.
// Nothing runs on pages and nothing is looked up unless you ask.

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "check-link", title: "Check link with Glyphsig", contexts: ["link"] });
  chrome.contextMenus.create({ id: "check-page", title: "Check this page with Glyphsig", contexts: ["page"] });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const url = info.menuItemId === "check-link" ? info.linkUrl : info.pageUrl;
  if (!url) return;
  const page = chrome.runtime.getURL(`popup.html?url=${encodeURIComponent(url)}&window=1`);
  const w = await chrome.windows.getCurrent().catch(() => null);
  const width = 400, height = 560;
  await chrome.windows.create({
    url: page,
    type: "popup",
    width,
    height,
    ...(w && w.left != null ? { left: Math.max(0, w.left + w.width - width - 24), top: w.top + 72 } : {}),
  });
  void tab;
});

// The popup reports what it found for the current tab.
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type !== "badge" || typeof msg.tabId !== "number") return;
  const vouched = msg.state === "vouched";
  chrome.action.setBadgeText({ tabId: msg.tabId, text: vouched ? "\u2713" : msg.state === "warn" ? "!" : "" });
  chrome.action.setBadgeBackgroundColor({ tabId: msg.tabId, color: vouched ? "#2bb5a0" : "#d9a23a" });
  chrome.action.setTitle({ tabId: msg.tabId, title: msg.title || "Check this page with Glyphsig" });
});

// A badge is about one address: clear it when the tab goes somewhere else.
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === "loading") {
    chrome.action.setBadgeText({ tabId, text: "" });
    chrome.action.setTitle({ tabId, title: "Check this page with Glyphsig" });
  }
});
