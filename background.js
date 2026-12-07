/**
 * Favicon-Fix Background Service Worker
 * - ブックマークの変更監視（onCreated / onChanged）
 * - 定期的なFaviconキャッシュ生存確認（chrome.alarms + _favicon API）
 * - バックグラウンドでの無音Faviconキャッシュ更新
 */

importScripts('matcher.js');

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
 * URLに最も優先度高く一致する有効なルールを返します。
 * @param {Array} rules
 * @param {string} url
 * @returns {object|null}
 */
function findMatchingRule(rules, url) {
  return FaviconMatcher.findMatchingRule(rules, url);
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

  if (message?.type === 'PREVIEW_MATCH') {
    const tempRule = {
      matchType: message.matchType || 'path',
      pattern: message.pattern || '',
      iconDataUrl: 'dummy',
      enabled: true
    };
    chrome.bookmarks.getTree()
      .then((tree) => {
        const bookmarks = flattenBookmarks(tree);
        const hits = bookmarks.filter((bm) =>
          Boolean(FaviconMatcher.findMatchingRule([tempRule], bm.url))
        );
        sendResponse({
          ok: true,
          count: hits.length,
          samples: hits.slice(0, 5).map((bm) => bm.title || bm.url)
        });
      })
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
});
