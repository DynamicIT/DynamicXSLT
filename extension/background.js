// Registers the XSLT polyfill content script only for pages that a user has
// added in the popup or that an administrator has listed in the extension's
// managed policy (chrome.storage.managed -> allowedHosts).
// With nothing listed, nothing is registered and the extension does nothing.

import {
  SCRIPT_ID,
  USER_KEY,
  getState,
  getUserPatterns,
  isTooBroadForUser,
  isValidPattern,
} from "./patterns.js";

// ---------- content script registration ----------

let queue = Promise.resolve();

function sync() {
  queue = queue.then(doSync, doSync);
  return queue;
}

async function doSync() {
  const { adminPatterns, userPatterns } = await getState();
  const matches = [...new Set([...adminPatterns, ...userPatterns])];

  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  if (existing.length > 0) {
    await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  }
  if (matches.length === 0) {
    return;
  }

  await chrome.scripting.registerContentScripts([
    {
      id: SCRIPT_ID,
      matches,
      js: ["xslt-extension.js"],
      runAt: "document_start",
      allFrames: true,
      world: "MAIN",
      persistAcrossSessions: true,
    },
  ]);
}

// ---------- requests from the popup ----------

async function saveUserPatterns(list) {
  await chrome.storage.local.set({ [USER_KEY]: list });
  await sync();
}

async function handleMessage(msg) {
  const { allowUserSites } = await getState();
  if (!allowUserSites) {
    return { ok: false, error: "Your organisation doesn't allow adding your own sites." };
  }

  const patterns = await getUserPatterns();

  if (msg.type === "addUserPattern") {
    const p = String(msg.pattern ?? "").trim();
    if (!isValidPattern(p)) {
      return { ok: false, error: "That isn't a valid pattern. Example: https://example.org/reports/*" };
    }
    if (isTooBroadForUser(p)) {
      return { ok: false, error: "Patterns must name a specific site, e.g. https://example.org/*" };
    }
    if (patterns.includes(p)) {
      return { ok: false, error: "That pattern is already in your list." };
    }
    await saveUserPatterns([...patterns, p]);
    return { ok: true };
  }

  if (msg.type === "updateUserPattern") {
    const from = String(msg.from ?? "");
    const to = String(msg.to ?? "").trim();
    const index = patterns.indexOf(from);
    if (index === -1) {
      return { ok: false, error: "That pattern is no longer in your list." };
    }
    if (!isValidPattern(to)) {
      return { ok: false, error: "That isn't a valid pattern. Example: https://example.org/reports/*" };
    }
    if (isTooBroadForUser(to)) {
      return { ok: false, error: "Patterns must name a specific site, e.g. https://example.org/*" };
    }
    if (to !== from && patterns.includes(to)) {
      return { ok: false, error: "That pattern is already in your list." };
    }
    const next = [...patterns];
    next[index] = to;
    await saveUserPatterns(next);
    return { ok: true };
  }

  if (msg.type === "removeUserPattern") {
    await saveUserPatterns(patterns.filter((x) => x !== msg.pattern));
    return { ok: true };
  }

  return { ok: false, error: "Unknown request." };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) {
    return false;
  }
  handleMessage(msg).then(sendResponse, (e) => {
    sendResponse({ ok: false, error: String(e?.message ?? e) });
  });
  return true; // async response
});

// ---------- events ----------

chrome.runtime.onInstalled.addListener(() => {
  sync();
});

chrome.runtime.onStartup.addListener(() => {
  sync();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "managed") {
    sync();
  }
});
