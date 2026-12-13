import { DEFAULT_INSTANCE, normalizeInstance } from "./lib.js";

const input = document.getElementById("instance");
const msg = document.getElementById("msg");
const { instance = DEFAULT_INSTANCE } = await chrome.storage.sync.get("instance");
input.value = instance;

async function save(value) {
  const origin = normalizeInstance(value);
  if (!origin) {
    msg.textContent = "Use an https address (http only for localhost).";
    return;
  }
  await chrome.storage.sync.set({ instance: origin });
  input.value = origin;
  msg.textContent = `Saved. Checks go to ${new URL(origin).host}.`;
}

document.getElementById("f").addEventListener("submit", (e) => {
  e.preventDefault();
  void save(input.value);
});
document.getElementById("reset").addEventListener("click", () => void save(DEFAULT_INSTANCE));
