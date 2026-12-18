<div align="center">

# Favicon Fix (v2.0.0)

A Chrome extension (Manifest V3) that automatically tracks and preserves custom bookmark favicons using URL prefix, host, or domain matching rules, even when URLs contain dynamic parameters or session IDs.

</div>

## Key Features

1. **Auto-Normalization & One-Click Rule Suggestions (`matcher.js` / `popup.js`)**
   - Simply click **"Current Tab"** to automatically strip matrix parameters (such as `;BV_SessionID=...`) and query strings, and generate scope suggestions:
     - **PATH** (This path / Parent folder)
     - **HOST** (This host)
     - **DOMAIN** (Include subdomains)
   - Priority order: `PATH` (longest match first) > `HOST` > `DOMAIN`.

2. **False-Positive Guards & Live Preview**
   - **Strict Path Boundary Check**: Prevents `/app` from matching `/apple` by requiring the next character to be end-of-string, `/`, `?`, `#`, or `;`.
   - **Shared Domain Guard**: Excludes `DOMAIN` suggestions for multi-service domains such as `google.com`, `github.com`, `yahoo.co.jp`, and `rakuten.co.jp`.
   - **Live Bookmark Preview**: Displays the count and up to 5 matching bookmark titles before saving a rule so you can verify affected bookmarks in advance.

3. **Automatic Bookmark Sync (`chrome.bookmarks`)**
   - Listens for bookmark creation and URL changes, automatically refreshing the favicon cache in the background when a bookmark matches a saved rule.

4. **Periodic Cache Verification & Auto-Repair (`chrome.alarms` + `_favicon`)**
   - Checks matching bookmarks every 5 minutes and automatically restores custom favicons if Chrome's internal cache is cleared.

5. **Page-Load Overwrite Protection (`content.js`)**
   - Prevents websites from overriding your custom `<link rel="icon">` when you visit matching pages.

## How to Load & Use in Chrome

> **Note:** Publishing to the Chrome Web Store is currently under review. Until it is approved, you can load the extension locally using the steps below.

1. Open `chrome://extensions/` in Chrome.
2. Enable **Developer mode** in the top-right corner.
3. Click **Load unpacked** in the top-left corner and select this `Drop` folder (click **Reload (↻)** when updating).
4. Click the **Favicon Fix** icon in the toolbar to open the popup.
5. Click **Current Tab** to view rule suggestions, select a scope, check **Matching bookmarks**, choose a **Custom Icon Image**, click **Add Rule**, and then click **Apply Now**.
