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
