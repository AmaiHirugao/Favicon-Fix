# Favicon Fix (v2.0.0)

<details open>
<summary>ja</summary>

URL の前方一致・ホスト一致・ドメイン一致ルールに基づいて、動的パラメータやセッション ID を含むブックマークの Favicon を自動追従・維持する Chrome 拡張機能（Manifest V3）です。

## 主な機能

1. **URL 自動正規化とワンクリック候補提案 (`matcher.js` / `popup.js`)**
   - 「現在のタブ」ボタンを押すだけで、`;BV_SessionID=...` などのマトリックスパラメータやクエリを自動除去し、以下のスコープ候補を提案します：
     - **PATH**（このパス以下 / 親ディレクトリ以下）
     - **HOST**（このホスト全体）
     - **DOMAIN**（サブドメインを含むルートドメイン全体）
   - 優先順位は `PATH`（長い一致を優先） > `HOST` > `DOMAIN` です。

2. **誤爆防止ガードとリアルタイムプレビュー**
   - **パス境界の厳格化**: `/app` が `/apple` に誤爆しないよう、直後が終端・`/`・`?`・`#`・`;` の場合のみ一致と判定します。
   - **共有ドメインのガード**: `google.com`, `github.com`, `yahoo.co.jp`, `rakuten.co.jp` などの共有ドメインでは、`DOMAIN` 候補を自動提案から除外します。
   - **一致ブックマークのプレビュー**: ルール追加前に、登録済みブックマークのうち何件・どれに影響するか（最大5件のタイトル）をその場で確認できます。

3. **ブックマーク変更への自動追従 (`chrome.bookmarks`)**
   - ブックマークの追加・URL変更時に、登録済みルールに一致すればバックグラウンドで自動的に Favicon キャッシュを更新します。

4. **定期的なキャッシュ生存確認と自動修復 (`chrome.alarms` + `_favicon`)**
   - 5分ごとに一致ブックマークの Favicon キャッシュを確認し、Chrome のキャッシュ破棄等で消えていた場合は自動で再登録します。

5. **ページ閲覧時の上書き防止 (`content.js`)**
   - 対象ルールに一致するページを開いた際、サイト本来の `<link rel="icon">` による上書きを防ぎ、カスタムアイコンを維持します。

## Chrome での読み込み・使い方

1. Chrome で `chrome://extensions/` を開きます。
2. 右上の **「デベロッパー モード」** をオンにします。
3. 左上の **「パッケージ化されていない拡張機能を読み込む」** をクリックし、この `Drop` フォルダを選択します（更新時は「更新（↻）」ボタンを押してください）。
4. 拡張機能バーの **Favicon Fix** アイコンからポップアップを開きます。
5. **「現在のタブ」** ボタンで候補チップを表示し、適用したいスコープを選択 → **一致するブックマーク** を確認 → **カスタムアイコン画像** を選んで **「ルールを追加」** → **「今すぐ適用」** をクリックします。

</details>

<details>
<summary>en</summary>

A Chrome extension (Manifest V3) that automatically tracks and preserves custom bookmark favicons using URL prefix, host, or domain matching rules, even when URLs contain dynamic parameters or session IDs.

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

1. Open `chrome://extensions/` in Chrome.
2. Enable **Developer mode** in the top-right corner.
3. Click **Load unpacked** in the top-left corner and select this `Drop` folder (click **Reload (↻)** when updating).
4. Click the **Favicon Fix** icon in the toolbar to open the popup.
5. Click **Current Tab** to view rule suggestions, select a scope, check **Matching bookmarks**, choose a **Custom Icon Image**, click **Add Rule**, and then click **Apply Now**.

</details>
