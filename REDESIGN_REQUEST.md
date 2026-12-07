# Favicon-Fix 再設計依頼ドキュメント

## 1. 依頼の背景・現状の課題

現在、URL の前方一致（プレフィックス）ルールを用いてブックマークの Favicon を自動追従・維持する Chrome 拡張機能（Manifest V3）`Favicon-Fix` を実装し、**前方一致ルールに基づく Favicon の適用・維持機能自体は期待通りに動作することを確認済み**です。

一方で、実運用・検証を通じて以下の設計上の課題が明確になりました。

### 課題：一致させる「前方（プレフィックス）」の決め方が決まっていない
現状の仕様では、「後ろの動的パラメータが変わっても追従する」部分は自動化できていますが、**「どこまでを共通部分（前方）とみなすか」の線引き自体はユーザーが手動で決めて入力する設計**になっています。

具体的には以下のケースで課題があります：
1. **動的パラメータ・セッション ID の自動切り分け**
   - 例：`https://member.rakuten-sec.co.jp/app/home.do;BV_SessionID=88E3737...&eventType=init`
   - 「現在のタブ」ボタンで URL を取得しても、`;BV_SessionID=...` などのマトリックスパラメータや動的トークンをどこまで削るべきかのルール・自動提案がないため、ユーザーが手動で削る必要がある。
2. **サブドメインが切り替わるサイトへの対応**
   - 例：ログイン前／セッション切れ時は `www.rakuten-sec.co.jp`、ログイン後は `member.rakuten-sec.co.jp` に遷移するサイト。
   - 単純な前方一致（`startsWith`）のみでは別サイト扱いになるため、ルートドメイン単位での一致や、複数プレフィックスのグルーピング、あるいはどのような抽象度で「一致させる前方」を決めるべきかの設計が定まっていない。

### 再設計で提案してほしいこと
- ユーザーが迷わず設定でき、かつ誤爆（関係ないページまでアイコンが変わる）を防げる **「一致させる前方の決め方（URL 正規化・自動提案アルゴリズム・マッチングルール）」** の再設計案。
- 既存の `Favicon-Fix` の構造（`background.js`, `content.js`, `popup.js`）に自然に組み込める具体的な仕様・データ構造案。

---

## 2. 現在の実装コード一覧

### `manifest.json`

```json
{
  "manifest_version": 3,
  "name": "Favicon Fix",
  "version": "1.0.0",
  "description": "URLの前方一致（プレフィックス）ルールでブックマークのFaviconを自動追従・維持するChrome拡張機能",
  "icons": {
    "16": "icons/icon16.png",
    "48": "icons/icon48.png",
    "128": "icons/icon128.png"
  },
  "permissions": [
    "bookmarks",
    "storage",
    "tabs",
    "alarms",
    "favicon"
  ],
  "host_permissions": [
    "<all_urls>"
  ],
  "background": {
    "service_worker": "background.js"
  },
  "action": {
    "default_popup": "popup.html",
    "default_icon": {
      "16": "icons/icon16.png",
      "48": "icons/icon48.png",
      "128": "icons/icon128.png"
    }
  },
  "content_scripts": [
    {
      "matches": ["<all_urls>"],
      "js": ["content.js"],
      "run_at": "document_start",
      "all_frames": false
    }
  ]
}
```

### `background.js`

```javascript
/**
 * Favicon-Fix Background Service Worker
 * - ブックマークの変更監視（onCreated / onChanged）
 * - 定期的なFaviconキャッシュ生存確認（chrome.alarms + _favicon API）
 * - バックグラウンドでの無音Faviconキャッシュ更新
 */

const ALARM_NAME = 'favicon-fix-periodic-check';
const CHECK_INTERVAL_MINUTES = 5;

// 多重実行防止用の処理中URLセット
const refreshingUrls = new Set();

/**
 * インストール時・起動時に定期チェック用アラームを設定します。
 */
chrome.runtime.onInstalled.addListener(() => {
  setupAlarm();
});

chrome.runtime.onStartup.addListener(() => {
  setupAlarm();
});

/**
 * 定期チェック用アラームを登録します。
 */
function setupAlarm() {
  chrome.alarms.get(ALARM_NAME, (alarm) => {
    if (!alarm) {
      chrome.alarms.create(ALARM_NAME, {
        periodInMinutes: CHECK_INTERVAL_MINUTES
      });
    }
  });
}

/**
 * ストレージから有効なルール一覧を取得します。
 * @returns {Promise<Array>}
 */
async function getRules() {
  const result = await chrome.storage.local.get(['rules']);
  return Array.isArray(result.rules) ? result.rules : [];
}

/**
 * URLに最も長く前方一致する有効なルールを返します。
 * @param {Array} rules
 * @param {string} url
 * @returns {object|null}
 */
function findMatchingRule(rules, url) {
  if (!url) return null;
  let best = null;
  for (const rule of rules) {
    if (!rule || rule.enabled === false || !rule.prefix || !rule.iconDataUrl) {
      continue;
    }
    if (url.startsWith(rule.prefix)) {
      if (!best || rule.prefix.length > best.prefix.length) {
        best = rule;
      }
    }
  }
  return best;
}

/**
 * ブックマークツリーを再帰的に走査し、URLを持つ全ブックマークを返します。
 * @param {Array} nodes
 * @param {Array} list
 * @returns {Array<{id: string, title: string, url: string}>}
 */
function flattenBookmarks(nodes, list = []) {
  for (const node of nodes) {
    if (node.url) {
      list.push({ id: node.id, title: node.title || '', url: node.url });
    }
    if (node.children) {
      flattenBookmarks(node.children, list);
    }
  }
  return list;
}

/**
 * 登録済みルールに一致するすべてのブックマークを取得します。
 * @returns {Promise<Array<{bookmark: object, rule: object}>>}
 */
async function getMatchedBookmarks() {
  const rules = await getRules();
  if (rules.length === 0) return [];

  const tree = await chrome.bookmarks.getTree();
  const bookmarks = flattenBookmarks(tree);
  const matched = [];

  for (const bm of bookmarks) {
    const rule = findMatchingRule(rules, bm.url);
    if (rule) {
      matched.push({ bookmark: bm, rule });
    }
  }
  return matched;
}

/**
 * ArrayBufferから簡易ハッシュ文字列を生成します。
 * @param {ArrayBuffer} buffer
 * @returns {string}
 */
function computeSimpleHash(buffer) {
  const bytes = new Uint8Array(buffer);
  let hash = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 16777619);
  }
  return `${bytes.length}:${(hash >>> 0).toString(16)}`;
}

/**
 * Chromeの _favicon API を使って現在のキャッシュ済みFaviconハッシュを取得します。
 * @param {string} pageUrl
 * @returns {Promise<string|null>}
 */
async function getCachedFaviconHash(pageUrl) {
  try {
    const faviconUrl = new URL(chrome.runtime.getURL('/_favicon/'));
    faviconUrl.searchParams.set('pageUrl', pageUrl);
    faviconUrl.searchParams.set('size', '16');

    const response = await fetch(faviconUrl.toString());
    if (!response.ok) return null;
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength === 0) return null;
    return computeSimpleHash(buffer);
  } catch {
    return null;
  }
}

/**
 * バックグラウンドタブを一瞬だけ開き、content.js 経由でFaviconキャッシュを更新して閉じます。
 * @param {string} targetUrl
 * @returns {Promise<boolean>}
 */
async function refreshFaviconCache(targetUrl) {
  if (!targetUrl || refreshingUrls.has(targetUrl)) return false;
  refreshingUrls.add(targetUrl);

  let tabId = null;
  try {
    const tab = await chrome.tabs.create({
      url: targetUrl,
      active: false
    });
    tabId = tab.id;

    // ページの読み込み完了（またはタイムアウト）を待機
    await new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        chrome.tabs.onUpdated.removeListener(onUpdated);
        clearTimeout(timer);
        resolve();
      };

      const onUpdated = (updatedTabId, changeInfo) => {
        if (updatedTabId === tabId && changeInfo.status === 'complete') {
          // ChromeがFaviconをDBに書き込むための短い猶予
          setTimeout(finish, 600);
        }
      };

      chrome.tabs.onUpdated.addListener(onUpdated);
      // リダイレクトや重いページでも最大5秒で切り上げる
      const timer = setTimeout(finish, 5000);
    });

    return true;
  } catch (err) {
    console.warn('[Favicon-Fix] キャッシュ更新エラー:', targetUrl, err);
    return false;
  } finally {
    if (tabId !== null) {
      try {
        await chrome.tabs.remove(tabId);
      } catch {
        // 既に閉じられている場合は無視
      }
    }
    refreshingUrls.delete(targetUrl);
  }
}

/**
 * 全一致ブックマークのキャッシュ状態を確認し、必要に応じて修復します。
 * @param {boolean} forceRefresh trueの場合はハッシュに関わらず強制再登録
 * @returns {Promise<{checked: number, refreshed: number}>}
 */
async function checkAndRepairAll(forceRefresh = false) {
  const matched = await getMatchedBookmarks();
  const { faviconHashes = {} } = await chrome.storage.local.get(['faviconHashes']);
  let refreshed = 0;

  for (const { bookmark } of matched) {
    const currentHash = await getCachedFaviconHash(bookmark.url);
    const expectedHash = faviconHashes[bookmark.url];

    const needsRefresh =
      forceRefresh ||
      !currentHash ||
      !expectedHash ||
      currentHash !== expectedHash;

    if (needsRefresh) {
      const ok = await refreshFaviconCache(bookmark.url);
      if (ok) {
        refreshed++;
        // 更新後のハッシュを記録
        const newHash = await getCachedFaviconHash(bookmark.url);
        if (newHash) {
          faviconHashes[bookmark.url] = newHash;
        }
      }
    }
  }

  await chrome.storage.local.set({
    faviconHashes,
    lastCheckAt: Date.now()
  });

  return { checked: matched.length, refreshed };
}

/**
 * ブックマーク追加・変更イベントの監視
 */
chrome.bookmarks.onCreated.addListener(async (_id, bookmark) => {
  if (!bookmark?.url) return;
  const rules = await getRules();
  const rule = findMatchingRule(rules, bookmark.url);
  if (rule) {
    await refreshFaviconCache(bookmark.url);
    const newHash = await getCachedFaviconHash(bookmark.url);
    if (newHash) {
      const { faviconHashes = {} } = await chrome.storage.local.get(['faviconHashes']);
      faviconHashes[bookmark.url] = newHash;
      await chrome.storage.local.set({ faviconHashes });
    }
  }
});

chrome.bookmarks.onChanged.addListener(async (id, changeInfo) => {
  if (!changeInfo?.url) return;
  const rules = await getRules();
  const rule = findMatchingRule(rules, changeInfo.url);
  if (rule) {
    await refreshFaviconCache(changeInfo.url);
    const newHash = await getCachedFaviconHash(changeInfo.url);
    if (newHash) {
      const { faviconHashes = {} } = await chrome.storage.local.get(['faviconHashes']);
      faviconHashes[changeInfo.url] = newHash;
      await chrome.storage.local.set({ faviconHashes });
    }
  }
});

/**
 * 定期アラーム発火時の処理
 */
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    checkAndRepairAll(false);
  }
});

/**
 * Popup UI からのメッセージハンドラ
 */
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'APPLY_ALL') {
    checkAndRepairAll(true)
      .then((res) => sendResponse({ ok: true, ...res }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message?.type === 'GET_MATCHED_COUNT') {
    getMatchedBookmarks()
      .then((matched) => sendResponse({ ok: true, count: matched.length }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
});
```

### `content.js`

```javascript
/**
 * Favicon-Fix Content Script
 * 対象プレフィックスに一致するページを開いた際、本来のFaviconによる上書きを防ぎ、
 * カスタムアイコンを強制的に維持します。
 */

(() => {
  'use strict';

  const CUSTOM_ICON_ATTR = 'data-favicon-fix';
  let currentIconDataUrl = null;
  let observer = null;

  /**
   * 現在のURLに最も長く前方一致する有効なルールを検索します。
   * @param {Array<{id: string, prefix: string, iconDataUrl: string, enabled: boolean}>} rules
   * @param {string} url
   * @returns {object|null}
   */
  function findMatchingRule(rules, url) {
    if (!Array.isArray(rules) || !url) return null;
    let bestMatch = null;
    for (const rule of rules) {
      if (!rule || rule.enabled === false || !rule.prefix || !rule.iconDataUrl) {
        continue;
      }
      if (url.startsWith(rule.prefix)) {
        if (!bestMatch || rule.prefix.length > bestMatch.prefix.length) {
          bestMatch = rule;
        }
      }
    }
    return bestMatch;
  }

  /**
   * ページ内のFavicon用link要素をカスタムアイコンに差し替えます。
   * @param {string} iconDataUrl
   */
  function applyCustomFavicon(iconDataUrl) {
    if (!iconDataUrl) return;
    const head = document.head || document.documentElement;
    if (!head) return;

    // 既存のFavicon link要素を削除（自身が作成した正しいものは残す）
    const existingLinks = document.querySelectorAll('link[rel*="icon"]');
    let hasValidCustom = false;

    for (const link of existingLinks) {
      if (
        link.getAttribute(CUSTOM_ICON_ATTR) === 'true' &&
        link.getAttribute('href') === iconDataUrl
      ) {
        hasValidCustom = true;
      } else {
        link.remove();
      }
    }

    if (!hasValidCustom) {
      const link = document.createElement('link');
      link.rel = 'icon';
      link.href = iconDataUrl;
      link.setAttribute(CUSTOM_ICON_ATTR, 'true');
      head.appendChild(link);
    }
  }

  /**
   * DOMの変更を監視し、サイト側がFaviconを上書きしようとしたら即座に差し戻します。
   */
  function startObserver() {
    if (observer) return;
    const target = document.head || document.documentElement;
    if (!target) return;

    observer = new MutationObserver(() => {
      if (currentIconDataUrl) {
        applyCustomFavicon(currentIconDataUrl);
      }
    });

    observer.observe(target, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['href', 'rel']
    });
  }

  /**
   * ルールを読み込み、現在のURLに一致すれば適用と監視を開始します。
   */
  function initOrUpdate() {
    if (!chrome?.storage?.local) return;
    chrome.storage.local.get(['rules'], (result) => {
      if (chrome.runtime.lastError) return;
      const rule = findMatchingRule(result.rules, window.location.href);
      if (rule) {
        currentIconDataUrl = rule.iconDataUrl;
        applyCustomFavicon(currentIconDataUrl);
        startObserver();
      } else {
        currentIconDataUrl = null;
        if (observer) {
          observer.disconnect();
          observer = null;
        }
      }
    });
  }

  // 初回実行（document_start時点）
  initOrUpdate();

  // DOM構築完了時にも念のため再適用
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      if (currentIconDataUrl) {
        applyCustomFavicon(currentIconDataUrl);
        startObserver();
      }
    });
  }

  // ストレージのルール変更をリアルタイムに反映
  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes.rules) {
        initOrUpdate();
      }
    });
  }
})();
```

### `popup.html`

```html
<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Favicon-Fix</title>
  <link rel="stylesheet" href="popup.css" />
</head>
<body>
  <div class="container">
    <header class="header">
      <div class="title-row">
        <img src="icons/icon48.png" alt="Favicon-Fix" class="logo" />
        <h1>Favicon-Fix</h1>
      </div>
      <p class="subtitle">URL前方一致でブックマークのFaviconを自動維持</p>
    </header>

    <section class="card">
      <h2>新規ルール追加</h2>
      <div class="form-group">
        <label for="prefixInput">URL プレフィックス（前方一致）</label>
        <div class="input-row">
          <input
            type="url"
            id="prefixInput"
            placeholder="https://example.com/app/"
            autocomplete="off"
          />
          <button type="button" id="useCurrentTabBtn" class="btn btn-secondary" title="現在のタブのURLを入力">
            現在のタブ
          </button>
        </div>
      </div>

      <div class="form-group">
        <label for="iconFileInput">カスタムアイコン画像（PNG / ICO / SVG）</label>
        <div class="file-row">
          <input type="file" id="iconFileInput" accept="image/png,image/x-icon,image/svg+xml,image/jpeg,image/webp" />
          <img id="iconPreview" class="icon-preview hidden" alt="プレビュー" />
        </div>
      </div>

      <button type="button" id="addRuleBtn" class="btn btn-primary btn-full">
        ルールを追加
      </button>
    </section>

    <section class="card">
      <div class="section-header">
        <h2>登録済みルール (<span id="ruleCount">0</span>)</h2>
        <button type="button" id="applyAllBtn" class="btn btn-accent">
          今すぐ適用
        </button>
      </div>
      <div id="statusMessage" class="status-message hidden"></div>
      <ul id="ruleList" class="rule-list"></ul>
      <p id="emptyState" class="empty-state">ルールがまだ登録されていません。</p>
    </section>
  </div>
  <script src="popup.js"></script>
</body>
</html>
```

### `popup.js`

```javascript
/**
 * Favicon-Fix Popup UI Script
 */

(() => {
  'use strict';

  const prefixInput = document.getElementById('prefixInput');
  const useCurrentTabBtn = document.getElementById('useCurrentTabBtn');
  const iconFileInput = document.getElementById('iconFileInput');
  const iconPreview = document.getElementById('iconPreview');
  const addRuleBtn = document.getElementById('addRuleBtn');
  const applyAllBtn = document.getElementById('applyAllBtn');
  const ruleList = document.getElementById('ruleList');
  const ruleCount = document.getElementById('ruleCount');
  const emptyState = document.getElementById('emptyState');
  const statusMessage = document.getElementById('statusMessage');

  let selectedIconDataUrl = '';

  /**
   * ステータスメッセージを表示します。
   * @param {string} text
   * @param {boolean} isError
   */
  function showStatus(text, isError = false) {
    statusMessage.textContent = text;
    statusMessage.classList.remove('hidden', 'error');
    if (isError) {
      statusMessage.classList.add('error');
    }
  }

  /**
   * 現在のアクティブタブのURLを取得して入力欄にセットします。
   */
  useCurrentTabBtn.addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.url && (tab.url.startsWith('http://') || tab.url.startsWith('https://'))) {
        // クエリやセッションIDを除いたベース部分を提案
        const urlObj = new URL(tab.url);
        prefixInput.value = `${urlObj.origin}${urlObj.pathname}`;
      } else {
        showStatus('HTTP/HTTPSのタブを開いた状態で実行してください。', true);
      }
    } catch (err) {
      showStatus(`タブ情報の取得に失敗しました: ${err.message}`, true);
    }
  });

  /**
   * 選択された画像ファイルをData URLに変換してプレビュー表示します。
   */
  iconFileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) {
      selectedIconDataUrl = '';
      iconPreview.classList.add('hidden');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      selectedIconDataUrl = String(reader.result || '');
      iconPreview.src = selectedIconDataUrl;
      iconPreview.classList.remove('hidden');
    };
    reader.readAsDataURL(file);
  });

  /**
   * ルール一覧をストレージから読み込んで描画します。
   */
  async function loadRules() {
    const { rules = [] } = await chrome.storage.local.get(['rules']);
    ruleCount.textContent = String(rules.length);
    ruleList.innerHTML = '';

    if (rules.length === 0) {
      emptyState.classList.remove('hidden');
      return;
    }
    emptyState.classList.add('hidden');

    for (const rule of rules) {
      const li = document.createElement('li');
      li.className = 'rule-item';

      const img = document.createElement('img');
      img.className = 'rule-icon';
      img.src = rule.iconDataUrl;
      img.alt = 'icon';

      const span = document.createElement('span');
      span.className = 'rule-prefix';
      span.textContent = rule.prefix;
      span.title = rule.prefix;

      const actions = document.createElement('div');
      actions.className = 'rule-actions';

      const toggle = document.createElement('input');
      toggle.type = 'checkbox';
      toggle.checked = rule.enabled !== false;
      toggle.title = '有効/無効';
      toggle.addEventListener('change', async () => {
        const { rules: latest = [] } = await chrome.storage.local.get(['rules']);
        const target = latest.find((r) => r.id === rule.id);
        if (target) {
          target.enabled = toggle.checked;
          await chrome.storage.local.set({ rules: latest });
        }
      });

      const delBtn = document.createElement('button');
      delBtn.className = 'btn-delete';
      delBtn.textContent = '削除';
      delBtn.addEventListener('click', async () => {
        const { rules: latest = [] } = await chrome.storage.local.get(['rules']);
        const filtered = latest.filter((r) => r.id !== rule.id);
        await chrome.storage.local.set({ rules: filtered });
        loadRules();
      });

      actions.appendChild(toggle);
      actions.appendChild(delBtn);

      li.appendChild(img);
      li.appendChild(span);
      li.appendChild(actions);
      ruleList.appendChild(li);
    }
  }

  /**
   * 新規ルールを保存します。
   */
  addRuleBtn.addEventListener('click', async () => {
    const prefix = prefixInput.value.trim();
    if (!prefix || (!prefix.startsWith('http://') && !prefix.startsWith('https://'))) {
      showStatus('有効な http:// または https:// のURLプレフィックスを入力してください。', true);
      return;
    }
    if (!selectedIconDataUrl) {
      showStatus('カスタムアイコン画像を選択してください。', true);
      return;
    }

    const { rules = [] } = await chrome.storage.local.get(['rules']);
    rules.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      prefix,
      iconDataUrl: selectedIconDataUrl,
      enabled: true
    });

    await chrome.storage.local.set({ rules });
    prefixInput.value = '';
    iconFileInput.value = '';
    selectedIconDataUrl = '';
    iconPreview.classList.add('hidden');
    showStatus('ルールを追加しました。「今すぐ適用」でブックマークに反映できます。');
    loadRules();
  });

  /**
   * 一致する全ブックマークに対して即時キャッシュ更新を実行します。
   */
  applyAllBtn.addEventListener('click', async () => {
    applyAllBtn.disabled = true;
    applyAllBtn.textContent = '適用中...';
    showStatus('一致するブックマークのFaviconを更新しています...');

    try {
      const response = await chrome.runtime.sendMessage({ type: 'APPLY_ALL' });
      if (response?.ok) {
        showStatus(`完了: ${response.checked}件の一致ブックマークを確認し、${response.refreshed}件を更新しました。`);
      } else {
        showStatus(`更新に失敗しました: ${response?.error || '不明なエラー'}`, true);
      }
    } catch (err) {
      showStatus(`通信エラー: ${err.message}`, true);
    } finally {
      applyAllBtn.disabled = false;
      applyAllBtn.textContent = '今すぐ適用';
    }
  });

  // 初期表示
  loadRules();
})();
```

### `popup.css`

```css
* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

body {
  width: 380px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Hiragino Sans", "Noto Sans JP", sans-serif;
  font-size: 13px;
  color: #1f2937;
  background-color: #f3f4f6;
}

.container {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.header {
  padding: 4px 2px;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.logo {
  width: 22px;
  height: 22px;
}

h1 {
  font-size: 16px;
  font-weight: 700;
  color: #111827;
}

.subtitle {
  font-size: 11px;
  color: #6b7280;
  margin-top: 2px;
}

.card {
  background: #ffffff;
  border-radius: 8px;
  padding: 12px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
  border: 1px solid #e5e7eb;
}

h2 {
  font-size: 13px;
  font-weight: 600;
  color: #374151;
  margin-bottom: 8px;
}

.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.section-header h2 {
  margin-bottom: 0;
}

.form-group {
  margin-bottom: 10px;
}

label {
  display: block;
  font-size: 11px;
  font-weight: 500;
  color: #4b5563;
  margin-bottom: 4px;
}

.input-row {
  display: flex;
  gap: 6px;
}

input[type="url"] {
  flex: 1;
  padding: 6px 8px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  font-size: 12px;
  outline: none;
}

input[type="url"]:focus {
  border-color: #2563eb;
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.15);
}

.file-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

input[type="file"] {
  font-size: 11px;
  flex: 1;
}

.icon-preview {
  width: 24px;
  height: 24px;
  object-fit: contain;
  border-radius: 4px;
  border: 1px solid #e5e7eb;
  background: #f9fafb;
}

.btn {
  padding: 6px 10px;
  border: none;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.15s ease;
  white-space: nowrap;
}

.btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn-primary {
  background-color: #2563eb;
  color: #ffffff;
}

.btn-primary:hover:not(:disabled) {
  background-color: #1d4ed8;
}

.btn-secondary {
  background-color: #e5e7eb;
  color: #374151;
}

.btn-secondary:hover:not(:disabled) {
  background-color: #d1d5db;
}

.btn-accent {
  background-color: #059669;
  color: #ffffff;
  font-size: 11px;
  padding: 4px 10px;
}

.btn-accent:hover:not(:disabled) {
  background-color: #047857;
}

.btn-full {
  width: 100%;
}

.status-message {
  font-size: 11px;
  padding: 6px 8px;
  border-radius: 6px;
  margin-bottom: 8px;
  background-color: #eff6ff;
  color: #1e40af;
  border: 1px solid #bfdbfe;
}

.status-message.error {
  background-color: #fef2f2;
  color: #991b1b;
  border-color: #fecaca;
}

.rule-list {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 220px;
  overflow-y: auto;
}

.rule-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
  background-color: #f9fafb;
}

.rule-icon {
  width: 20px;
  height: 20px;
  object-fit: contain;
  flex-shrink: 0;
}

.rule-prefix {
  flex: 1;
  font-size: 12px;
  color: #111827;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rule-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.btn-delete {
  background: transparent;
  border: none;
  color: #ef4444;
  cursor: pointer;
  font-size: 12px;
  padding: 2px 4px;
  border-radius: 4px;
}

.btn-delete:hover {
  background-color: #fee2e2;
}

.empty-state {
  text-align: center;
  color: #9ca3af;
  font-size: 12px;
  padding: 12px 0;
}

.hidden {
  display: none !important;
}
```

