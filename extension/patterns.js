// Shared logic for the background service worker and the popup.

export const SCRIPT_ID = "xslt-polyfill";
export const USER_KEY = "userPatterns"; // array of match patterns

// ---------- match patterns ----------

// Splits a Chromium match pattern into parts, or returns null if invalid.
export function parseMatchPattern(pattern) {
  const m = /^(\*|https?|file|ftp):\/\/([^/]*)(\/.*)$/.exec(pattern);
  if (!m) {
    return null;
  }
  const [, scheme, hostPort, fullPath] = m;

  let host = hostPort;
  let port = null;
  const portMatch = /^(.*):(\d+)$/.exec(hostPort);
  if (portMatch) {
    host = portMatch[1];
    port = portMatch[2];
  }

  if (host !== "*" && host.slice(host.startsWith("*.") ? 2 : 0).includes("*")) {
    return null;
  }
  return { scheme, host, port, fullPath };
}

function escapeRe(s) {
  return s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
}

// Converts a match pattern (the format registerContentScripts needs) to a
// RegExp, or returns null if invalid.
export function patternToRegExp(pattern) {
  if (pattern === "<all_urls>") {
    return /^(https?|file|ftp):\/\//;
  }
  const m = /^(\*|https?|file|ftp):\/\/([^/]*)(\/.*)$/.exec(pattern);
  if (!m) {
    return null;
  }
  const [, scheme, host, path] = m;

  const schemeRe = scheme === "*" ? "https?" : escapeRe(scheme);

  let hostRe;
  if (host === "*") {
    hostRe = "[^/]*";
  } else if (host.startsWith("*.")) {
    const rest = host.slice(2);
    if (rest.includes("*")) {
      return null;
    }
    // *.contoso.com matches contoso.com and any subdomain depth.
    hostRe = "(?:[^/]*\\.)?" + escapeRe(rest);
  } else if (host.includes("*")) {
    return null;
  } else {
    hostRe = escapeRe(host);
  }

  const pathRe = path.split("*").map(escapeRe).join(".*");
  return new RegExp(`^${schemeRe}://${hostRe}${host.includes(":") ? "" : "(?::\\d+)?"}${pathRe}$`);
}

export function isValidPattern(p) {
  return typeof p === "string" && patternToRegExp(p.trim()) !== null;
}

// Users must name a specific site; only admins can enable everywhere.
export function isTooBroadForUser(p) {
  if (p === "<all_urls>") {
    return true;
  }
  const parts = parseMatchPattern(p);
  return parts !== null && parts.host === "*";
}

export function urlMatches(url, pattern) {
  // Match patterns compare against path + query, never the #fragment.
  const re = patternToRegExp(pattern);
  return re !== null && re.test(url.split("#")[0]);
}

export function urlMatchesAny(url, patterns) {
  return patterns.some((p) => urlMatches(url, p));
}

// ---------- settings ----------

export async function getManaged() {
  try {
    const { allowedHosts, allowUserSites } = await chrome.storage.managed.get([
      "allowedHosts",
      "allowUserSites",
    ]);
    return {
      adminPatterns: Array.isArray(allowedHosts)
        ? allowedHosts.map((p) => String(p).trim()).filter(isValidPattern)
        : [],
      allowUserSites: allowUserSites !== false,
    };
  } catch (e) {
    // No managed storage (e.g. loaded unpacked with no policy).
    return { adminPatterns: [], allowUserSites: true };
  }
}

export async function getUserPatterns() {
  const { [USER_KEY]: patterns = [] } = await chrome.storage.local.get(USER_KEY);
  return Array.isArray(patterns) ? patterns.filter(isValidPattern) : [];
}

// userPatterns is what actually applies (empty when users aren't allowed);
// storedUserPatterns is what the user has saved.
export async function getState() {
  const { adminPatterns, allowUserSites } = await getManaged();
  const storedUserPatterns = await getUserPatterns();
  return {
    adminPatterns,
    allowUserSites,
    storedUserPatterns,
    userPatterns: allowUserSites ? storedUserPatterns : [],
  };
}

// kind: "admin" | "user" | "off" | "unavailable"
export function statusFor(url, state) {
  let protocol;
  try {
    protocol = new URL(url).protocol;
  } catch (e) {
    return { kind: "unavailable" };
  }
  if (!["http:", "https:", "file:", "ftp:"].includes(protocol)) {
    return { kind: "unavailable" };
  }
  if (urlMatchesAny(url, state.adminPatterns)) {
    return { kind: "admin" };
  }
  if (urlMatchesAny(url, state.userPatterns)) {
    return { kind: "user" };
  }
  return { kind: "off" };
}
