// Unit tests for the match-pattern logic in patterns.js.
// Run from the extension folder with:  node --test
// Needs Node 22 or later. No packages to install.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isTooBroadForUser,
  isValidPattern,
  patternToRegExp,
  statusFor,
  urlMatches,
} from "../extension/patterns.js";

const matchCases = [
  // [pattern, url, expected]
  // Paths
  ["https://example.org/reports/*", "https://example.org/reports/q1.xml", true],
  ["https://example.org/reports/*", "https://example.org/reports/2026/q1.xml?v=2#top", true],
  ["https://example.org/reports/*", "https://example.org/reports", false],
  ["https://example.org/reports/*", "https://example.org/reportsX/a", false],
  ["https://example.org/reports/*", "https://example.org/other/x.xml", false],

  // Exact pages, fragments and query strings
  ["https://example.org/reports/q1.xml", "https://example.org/reports/q1.xml", true],
  ["https://example.org/reports/q1.xml", "https://example.org/reports/q1.xml#x", true],
  ["https://example.org/reports/q1.xml", "https://example.org/reports/q1.xml?v=2", false],
  ["https://example.org/reports/q1.xml?*", "https://example.org/reports/q1.xml?v=2", true],
  ["https://example.org/a.xml?id=*", "https://example.org/a.xml?id=5", true],

  // Schemes
  ["https://example.org/*", "http://example.org/", false],
  ["*://example.org/*", "http://example.org/", true],
  ["*://example.org/*", "https://example.org/", true],
  ["*://example.org/*", "ftp://example.org/", false],

  // Subdomain wildcards
  ["*://*.contoso.com/*", "https://a.b.contoso.com/x.xml", true],
  ["*://*.contoso.com/*", "http://contoso.com/", true],
  ["*://*.contoso.com/*", "https://evilcontoso.com/", false],
  ["*://*.contoso.com/*", "https://contoso.com.evil.net/", false],

  // Ports
  ["https://example.com/*", "https://example.com:8443/a", true],
  ["https://example.com:8443/*", "https://example.com:8443/a", true],
  ["https://example.com:8443/*", "https://example.com/a", false],

  // Any host, all URLs
  ["https://*/*", "https://anything.test/x", true],
  ["<all_urls>", "https://example.org/", true],
  ["<all_urls>", "file:///C:/x.xml", true],
  ["<all_urls>", "edge://settings", false],
];

for (const [pattern, url, expected] of matchCases) {
  test(`${pattern}  vs  ${url}  -> ${expected}`, () => {
    assert.equal(urlMatches(url, pattern), expected);
  });
}

test("rejects invalid patterns", () => {
  for (const p of [
    "bad",
    "example.org/*",
    "https://example.org",
    "https://*foo.com/*",
    "https://a.*.com/*",
    "chrome://settings/*",
  ]) {
    assert.equal(patternToRegExp(p), null, p);
    assert.equal(isValidPattern(p), false, p);
  }
});

test("users can't add patterns that match every site", () => {
  assert.equal(isTooBroadForUser("<all_urls>"), true);
  assert.equal(isTooBroadForUser("*://*/*"), true);
  assert.equal(isTooBroadForUser("https://*/*"), true);
  assert.equal(isTooBroadForUser("https://example.org/*"), false);
  assert.equal(isTooBroadForUser("*://*.contoso.com/*"), false);
});

test("statusFor: admin patterns take priority over user patterns", () => {
  const state = {
    adminPatterns: ["https://example.org/reports/*"],
    userPatterns: ["https://example.org/*"],
  };
  assert.equal(statusFor("https://example.org/reports/q1.xml", state).kind, "admin");
  assert.equal(statusFor("https://example.org/other.xml", state).kind, "user");
  assert.equal(statusFor("https://other.test/", state).kind, "off");
  assert.equal(statusFor("edge://extensions", state).kind, "unavailable");
  assert.equal(statusFor("", state).kind, "unavailable");
});
