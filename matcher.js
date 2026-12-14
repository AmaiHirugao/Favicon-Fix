/**
 * Favicon-Fix 共通マッチング＆URL正規化モジュール
 * background.js (importScripts) / content.js / popup.js で共有
 */
(() => {
  'use strict';

  // 2階層 Public Suffix の代表例
  const MULTI_PART_TLDS = new Set([
    'co.jp', 'ne.jp', 'or.jp', 'go.jp', 'ac.jp', 'ed.jp', 'gr.jp', 'lg.jp',
    'co.uk', 'org.uk', 'ac.uk', 'com.au', 'net.au', 'org.au', 'co.kr', 'com.tw'
  ]);

  // サブドメインやパスごとに別サービス・別持ち主になる共有ドメイン（domain候補を自動提案しない）
  const MULTI_SERVICE_DOMAINS = new Set([
    'google.com', 'yahoo.co.jp', 'rakuten.co.jp', 'microsoft.com', 'live.com',
    'github.com', 'github.io', 'notion.site', 'vercel.app', 'pages.dev', 'netlify.app',
    'amazon.co.jp', 'amazon.com', 'herokuapp.com', 'appspot.com'
  ]);

  /**
   * マトリックスパラメータ(;以降)を除去したクリーンな pathname を返します。
   * @param {string} pathname
   * @returns {string}
   */
  function cleanPathname(pathname) {
    const semiIdx = pathname.indexOf(';');
    return semiIdx >= 0 ? pathname.slice(0, semiIdx) : pathname;
  }

  /**
   * ホスト名からルートドメイン（eTLD+1）を抽出します。
   * 例: member.rakuten-sec.co.jp -> rakuten-sec.co.jp
   * @param {string} hostname
   * @returns {string}
   */
  function extractRootDomain(hostname) {
    const host = hostname.toLowerCase();
    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(host) || !host.includes('.')) {
      return host;
    }
    const parts = host.split('.');
    if (parts.length <= 2) return host;

    const lastTwo = parts.slice(-2).join('.');
    if (MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3) {
      return parts.slice(-3).join('.');
    }
    return lastTwo;
  }

  /**
   * パス境界を厳格にチェックする前方一致判定。
   * 例: /app が /apple に誤爆するのを防ぎます。
   * @param {string} targetUrl
   * @param {string} pattern
   * @returns {boolean}
   */
  function isPathPrefixMatch(targetUrl, pattern) {
    if (!targetUrl.startsWith(pattern)) return false;
    if (pattern.endsWith('/')) return true;
    const nextChar = targetUrl[pattern.length];
    return nextChar === undefined || ['/', '?', '#', ';'].includes(nextChar);
  }

  /**
   * URLからユーザーに提示するルール候補リストを自動生成します。
   * @param {string} rawUrl
   * @returns {Array<{matchType: string, pattern: string, label: string}>}
   */
  function suggestRules(rawUrl) {
    let urlObj;
    try {
      urlObj = new URL(rawUrl);
    } catch {
      return [];
    }
    if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
      return [];
    }

    const suggestions = [];
    const seen = new Set();
    const add = (matchType, pattern, label) => {
      const key = `${matchType}:${pattern}`;
      if (!seen.has(key)) {
        seen.add(key);
        suggestions.push({ matchType, pattern, label });
      }
    };

    const cleanPath = cleanPathname(urlObj.pathname);
    const fullCleanPath = `${urlObj.origin}${cleanPath}`;

    const t = (key, subs) => chrome?.i18n?.getMessage(key, subs) || key;

    // 1. クリーンなパス前方一致（最も安全）
    add('path', fullCleanPath, t('suggestPath'));

    // 2. 親ディレクトリ
    const segments = cleanPath.split('/').filter(Boolean);
    if (segments.length >= 2) {
      const parentPath = `${urlObj.origin}/${segments.slice(0, -1).join('/')}/`;
      add('path', parentPath, t('suggestParent'));
    }

    // 3. ホスト一致（サブドメイン固定）
    add('host', urlObj.hostname.toLowerCase(), t('suggestHost'));

    // 4. ルートドメイン一致（共有ドメインは誤爆防止のため除外）
    const rootDomain = extractRootDomain(urlObj.hostname);
    if (!MULTI_SERVICE_DOMAINS.has(rootDomain)) {
      add('domain', rootDomain, t('suggestDomain', [rootDomain]));
    }

    return suggestions;
  }

  /**
   * 単一ルールが対象URLに一致するか判定し、一致スコアを返します（不一致は -1）。
   * @param {object} rule
   * @param {URL} urlObj
   * @param {string} cleanFullUrl
   * @returns {number}
   */
  function matchScore(rule, urlObj, cleanFullUrl) {
    if (!rule || rule.enabled === false || !rule.iconDataUrl) return -1;

    // 後方互換: 旧スキーマ(prefix)を path として扱う
    const matchType = rule.matchType || 'path';
    const pattern = (rule.pattern || rule.prefix || '').trim();
    if (!pattern) return -1;

    const hostname = urlObj.hostname.toLowerCase();

    if (matchType === 'path') {
      if (isPathPrefixMatch(cleanFullUrl, pattern) || isPathPrefixMatch(urlObj.href, pattern)) {
        return 3000 + pattern.length;
      }
      return -1;
    }

    if (matchType === 'host') {
      return hostname === pattern.toLowerCase() ? 2000 : -1;
    }

    if (matchType === 'domain') {
      const domain = pattern.toLowerCase().replace(/^\*\./, '');
      if (hostname === domain || hostname.endsWith(`.${domain}`)) {
        return 1000 + domain.length;
      }
      return -1;
    }

    return -1;
  }

  /**
   * URLに最も優先度高く一致する有効なルールを返します。
   * @param {Array} rules
   * @param {string} rawUrl
   * @returns {object|null}
   */
  function findMatchingRule(rules, rawUrl) {
    if (!Array.isArray(rules) || !rawUrl) return null;
    let urlObj;
    try {
      urlObj = new URL(rawUrl);
    } catch {
      return null;
    }

    const cleanFullUrl = `${urlObj.origin}${cleanPathname(urlObj.pathname)}`;
    let bestRule = null;
    let bestScore = -1;

    for (const rule of rules) {
      const score = matchScore(rule, urlObj, cleanFullUrl);
      if (score > bestScore) {
        bestScore = score;
        bestRule = rule;
      }
    }
    return bestRule;
  }

  globalThis.FaviconMatcher = {
    cleanPathname,
    extractRootDomain,
    isPathPrefixMatch,
    suggestRules,
    findMatchingRule
  };
})();
