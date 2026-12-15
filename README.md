# Dynamic XSLT

A Chromium browser extension that applies an XSLT polyfill to XML documents, approved by a user or admin.

## Built on mfreed7/xslt_extension

This project is built on Mason Freed's excellent [xslt_extension](https://github.com/mfreed7/xslt_extension) which adds XSLT support to browsers phasing it out. Mason's polyfill (`extension/xslt-extension.js`) is used here unchanged, and all the credit for the XSLT processing goes to him.

## Why this fork exists

The original extension runs on every page. This extension allows it to be scoped to specific domains or pages:

- **Off by default.** The polyfill is only registered for pages that match an allowed pattern. With nothing listed, the extension does nothing.
- **Admin-deployed policy.** Administrators can list allowed sites through managed policy (Group Policy, Intune or any other tool that sets Chrome/Edge extension policy).
- **Optional user sites.** Users can add their own sites from the toolbar popup, unless an administrator turns that off.

## Policy settings

The managed schema is in [`extension/schema.json`](extension/schema.json).

| Setting | Type | Description |
| --- | --- | --- |
| `allowedHosts` | array of strings | Match patterns where the polyfill runs. They can include a path, e.g. `https://example.org/reports/*`, `https://intranet.contoso.com/*` or `*://*.contoso.com/*`. |
| `allowUserSites` | boolean | Defaults to `true`. Set to `false` to restrict the polyfill to `allowedHosts` only. |

### Example (Windows registry)

Replace `<extension-id>` with the extension's ID. For Microsoft Edge, use `Microsoft\Edge` in place of `Google\Chrome`.

```
HKLM\Software\Policies\Google\Chrome\3rdparty\extensions\<extension-id>\policy
    allowUserSites   REG_DWORD   0

HKLM\Software\Policies\Google\Chrome\3rdparty\extensions\<extension-id>\policy\allowedHosts
    1   REG_SZ   https://intranet.contoso.com/*
    2   REG_SZ   *://*.contoso.com/reports/*
```

You can check the policy has applied at `chrome://policy` (or `edge://policy`).

## User sites

When `allowUserSites` is enabled, the toolbar popup lets users add, edit and remove their own match patterns. User patterns must name a specific site; broad wildcards such as `*://*/*` are rejected. Sites added by an administrator appear in the popup and can't be removed by the user.

## Installing for development

1. Open `chrome://extensions` or `edge://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the `extension` folder.

## Tests

```
node --test
```
