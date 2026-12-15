import { getState, isTooBroadForUser, isValidPattern, statusFor, urlMatches } from "./patterns.js";

const $ = (id) => document.getElementById(id);

const ICONS = {
  check: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg>',
  off: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 8h8"/></svg>',
  na: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="8" cy="8" r="5"/><path d="M4.5 11.5l7-7"/></svg>',
  x: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
  edit: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M10.5 3.5l2 2L6 12H4v-2z"/><path d="M9.5 4.5l2 2"/></svg>',
  save: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg>',
  lock: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2"/></svg>',
};

let tab = null;
let initialKind = null;
let editing = null; // the user pattern being edited, if any

// ---------- helpers ----------

function parseUrl(url) {
  try {
    return new URL(url);
  } catch (e) {
    return null;
  }
}

// Patterns for the quick-enable buttons, or null on pages they don't apply to.
function shortcutsFor(url) {
  const u = parseUrl(url);
  if (!u || (u.protocol !== "http:" && u.protocol !== "https:")) {
    return null;
  }
  return {
    // A page with a query string gets ?* so it still matches when the query changes.
    page: u.origin + u.pathname + (u.search ? "?*" : ""),
    site: `${u.origin}/*`,
  };
}

function hostLabel(url) {
  const u = parseUrl(url);
  if (!u) {
    return "";
  }
  if (u.protocol === "http:" || u.protocol === "https:") {
    return u.host;
  }
  if (u.protocol === "file:") {
    return "Local file";
  }
  return "Browser page";
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function iconButton(className, icon, label, onClick) {
  const btn = el("button", { type: "button", className, title: label });
  btn.setAttribute("aria-label", label);
  btn.innerHTML = icon;
  btn.addEventListener("click", onClick);
  return btn;
}

function textButton(text, className, onClick) {
  const btn = el("button", { type: "button", className, textContent: text });
  btn.addEventListener("click", onClick);
  return btn;
}

// ---------- toast ----------

let toastTimer = null;
let toastUndo = null;

function showToast(text, { error = false, undo = null } = {}) {
  clearTimeout(toastTimer);
  toastUndo = undo;
  $("toast-text").textContent = text;
  $("toast-action").hidden = !undo;
  $("toast").className = `show${error ? " error" : ""}`;
  document.body.classList.add("has-toast");
  toastTimer = setTimeout(hideToast, undo ? 6000 : 3500);
}

function hideToast() {
  $("toast").className = "";
  document.body.classList.remove("has-toast");
  toastUndo = null;
}

$("toast-action").addEventListener("click", () => {
  const undo = toastUndo;
  hideToast();
  undo?.();
});

// ---------- requests to the background worker ----------

async function send(msg) {
  try {
    return (await chrome.runtime.sendMessage(msg)) ?? { ok: false, error: "No response." };
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e) };
  }
}

// Returns an error message, or null if the pattern was added.
async function addPattern(pattern) {
  const p = pattern.trim();
  if (!isValidPattern(p)) {
    return "That isn't a valid pattern. Example: https://example.org/reports/*";
  }
  if (isTooBroadForUser(p)) {
    return "Patterns must name a specific site, e.g. https://example.org/*";
  }
  const res = await send({ type: "addUserPattern", pattern: p });
  return res.ok ? null : res.error ?? "Something went wrong.";
}

async function addAndReport(pattern) {
  const error = await addPattern(pattern);
  showToast(error ?? `Added ${pattern}`, { error: Boolean(error) });
  await render();
}

async function removePatterns(patterns) {
  for (const p of patterns) {
    const res = await send({ type: "removeUserPattern", pattern: p });
    if (!res.ok) {
      showToast(res.error ?? "Something went wrong.", { error: true });
      await render();
      return;
    }
  }
  const label = patterns.length === 1 ? patterns[0] : `${patterns.length} patterns`;
  showToast(`Removed ${label}`, {
    undo: async () => {
      for (const p of patterns) {
        await send({ type: "addUserPattern", pattern: p });
      }
      showToast(`Restored ${label}`);
      await render();
    },
  });
  await render();
}

// ---------- rendering ----------

function renderStatus(kind, state) {
  const url = tab?.url ?? "";
  const host = hostLabel(url);
  const shortcuts = shortcutsFor(url);
  const canEdit = state.allowUserSites;

  const active = kind === "admin" || kind === "user";
  const wasActive = initialKind === "admin" || initialKind === "user";
  const changed = initialKind !== null && active !== wasActive;

  const view = {
    admin: {
      icon: ICONS.check,
      title: "Running on this page",
      detail: "Turned on here by your organisation.",
    },
    user: {
      icon: ICONS.check,
      title: "Running on this page",
      detail: "Turned on by your sites list.",
    },
    off: {
      icon: ICONS.off,
      title: "Not running on this page",
      detail: !canEdit
        ? "Your organisation hasn't turned it on here."
        : shortcuts
          ? "Turn it on to render XSLT stylesheets on this site."
          : "Add a custom pattern below to turn it on here.",
    },
    unavailable: {
      icon: ICONS.na,
      title: "Not available here",
      detail: "It only works on web pages and local files.",
    },
  }[kind];

  $("status").className = `card ${kind}`;
  $("status-icon").innerHTML = view.icon;
  $("status-title").textContent = view.title;
  $("status-detail").textContent = view.detail;

  const actions = [];
  if (canEdit && kind === "off" && shortcuts) {
    actions.push(textButton(`Turn on for ${host}`, "primary", () => addAndReport(shortcuts.site)));
    actions.push(textButton("Only this page", "ghost", () => addAndReport(shortcuts.page)));
  }
  $("actions").replaceChildren(...actions);
  $("reload-bar").hidden = !changed;
}

function renderList(listEl, patterns, { removable }) {
  const url = tab?.url ?? "";

  if (patterns.length === 0) {
    listEl.replaceChildren(el("li", {
      className: "empty",
      textContent: "No sites yet. Turn it on for a site above, or add a custom pattern.",
    }));
    return;
  }

  listEl.replaceChildren(...patterns.map((p) => {
    if (removable && p === editing) {
      return editRow(p);
    }
    const li = el("li", {}, el("code", { textContent: p, title: p }));
    if (url && urlMatches(url, p)) {
      li.classList.add("match");
      li.append(el("span", { className: "tag", textContent: "matching", title: "Matches the current page" }));
    }
    if (removable) {
      li.append(
        iconButton("row-btn", ICONS.edit, `Edit ${p}`, () => startEdit(p)),
        iconButton("row-btn remove", ICONS.x, `Remove ${p}`, () => removePatterns([p])),
      );
    } else {
      const lock = el("span", { className: "lock", title: "Set by your organisation" });
      lock.innerHTML = ICONS.lock;
      li.append(lock);
    }
    return li;
  }));
}

// ---------- editing ----------

function startEdit(p) {
  editing = p;
  render();
}

function cancelEdit() {
  editing = null;
  render();
}

async function saveEdit(from, to) {
  to = to.trim();
  if (to === from) {
    cancelEdit();
    return;
  }
  let error = !isValidPattern(to)
    ? "That isn't a valid pattern. Example: https://example.org/reports/*"
    : isTooBroadForUser(to)
      ? "Patterns must name a specific site, e.g. https://example.org/*"
      : null;
  if (!error) {
    const res = await send({ type: "updateUserPattern", from, to });
    error = res.ok ? null : res.error ?? "Something went wrong.";
  }
  if (error) {
    showToast(error, { error: true });
    const input = document.querySelector(".edit-row input");
    input?.setAttribute("aria-invalid", "true");
    input?.focus();
    return;
  }
  editing = null;
  showToast(`Saved ${to}`, {
    undo: async () => {
      await send({ type: "updateUserPattern", from: to, to: from });
      showToast(`Restored ${from}`);
      await render();
    },
  });
  await render();
}

function editRow(p) {
  const input = el("input", { type: "text", value: p, spellcheck: false, autocomplete: "off" });
  input.setAttribute("aria-label", `Edit ${p}`);
  input.addEventListener("input", () => input.removeAttribute("aria-invalid"));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      saveEdit(p, input.value);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation(); // don't close the popup
      cancelEdit();
    }
  });
  const li = el("li", { className: "edit-row" }, input,
    iconButton("row-btn save", ICONS.save, "Save", () => saveEdit(p, input.value)),
    iconButton("row-btn", ICONS.x, "Cancel", cancelEdit),
  );
  requestAnimationFrame(() => {
    input.focus();
    input.select();
  });
  return li;
}

async function render() {
  const state = await getState();
  const url = tab?.url ?? "";
  const { kind } = statusFor(url, state);
  if (initialKind === null) {
    initialKind = kind;
  }

  $("host").textContent = hostLabel(url);
  $("host").title = url;

  renderStatus(kind, state);

  $("admin-section").hidden = state.adminPatterns.length === 0;
  $("admin-count").textContent = state.adminPatterns.length;
  renderList($("admin-list"), state.adminPatterns, { removable: false });

  $("user-section").hidden = !state.allowUserSites;
  $("user-disabled").hidden = state.allowUserSites;
  if (state.allowUserSites) {
    $("user-count").textContent = state.storedUserPatterns.length;
    renderList($("user-list"), state.storedUserPatterns, { removable: true });
  }
}

// ---------- custom pattern form ----------

function setFormError(text) {
  $("form-error").textContent = text ?? "";
  $("form-error").hidden = !text;
  $("pattern").setAttribute("aria-invalid", text ? "true" : "false");
}

$("add-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const value = $("pattern").value.trim();
  if (!value) {
    $("pattern").focus();
    return;
  }
  const error = await addPattern(value);
  setFormError(error);
  if (!error) {
    $("pattern").value = "";
    showToast(`Added ${value}`);
  }
  await render();
});

$("pattern").addEventListener("input", () => setFormError(null));

$("custom").addEventListener("toggle", () => {
  if ($("custom").open) {
    $("pattern").focus();
  }
});

$("reload").addEventListener("click", () => {
  if (tab) {
    chrome.tabs.reload(tab.id);
  }
  window.close();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "managed") {
    render();
  }
});

// ---------- start ----------

[tab] = await chrome.tabs.query({ active: true, currentWindow: true });
await render();

// On pages the quick buttons can't handle (e.g. local files), open the form.
const startState = await getState();
if (startState.allowUserSites && initialKind === "off" && !shortcutsFor(tab?.url ?? "")) {
  $("custom").open = true;
}
