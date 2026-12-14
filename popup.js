/**
 * Favicon-Fix Popup UI Script
 */

(() => {
  'use strict';

  const prefixInput = document.getElementById('prefixInput');
  const useCurrentTabBtn = document.getElementById('useCurrentTabBtn');
  const suggestChips = document.getElementById('suggestChips');
  const matchPreview = document.getElementById('matchPreview');
  const iconFileInput = document.getElementById('iconFileInput');
  const iconPreview = document.getElementById('iconPreview');
  const addRuleBtn = document.getElementById('addRuleBtn');
  const applyAllBtn = document.getElementById('applyAllBtn');
  const ruleList = document.getElementById('ruleList');
  const ruleCount = document.getElementById('ruleCount');
  const emptyState = document.getElementById('emptyState');
  const statusMessage = document.getElementById('statusMessage');

  let selectedIconDataUrl = '';
  let selectedMatchType = 'path';

  const t = (key, subs) => chrome?.i18n?.getMessage(key, subs) || '';

  /**
   * HTML内の data-i18n 属性にロケール文字列を適用します。
   * 取得できない場合はHTMLの元のテキストを維持します。
   */
  function applyI18n() {
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const msg = t(el.getAttribute('data-i18n'));
      if (msg) el.textContent = msg;
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const msg = t(el.getAttribute('data-i18n-placeholder'));
      if (msg) el.placeholder = msg;
    });
    document.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const msg = t(el.getAttribute('data-i18n-title'));
      if (msg) el.title = msg;
    });
  }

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
   * 入力中のルールに一致するブックマーク件数・サンプルをプレビュー表示します。
   */
  async function updateMatchPreview() {
    const pattern = prefixInput.value.trim();
    if (!pattern) {
      matchPreview.classList.add('hidden');
      matchPreview.textContent = '';
      return;
    }

    try {
      const res = await chrome.runtime.sendMessage({
        type: 'PREVIEW_MATCH',
        matchType: selectedMatchType,
        pattern
      });
      if (!res?.ok) return;

      matchPreview.classList.remove('hidden');
      if (res.count === 0) {
        matchPreview.textContent = t('previewZero');
      } else {
        const listText = res.samples.map((s) => `・${s}`).join('\n');
        const more = res.count > res.samples.length ? `\n${t('previewMore', [String(res.count - res.samples.length)])}` : '';
        matchPreview.textContent = `${t('previewCount', [String(res.count)])}\n${listText}${more}`;
        matchPreview.style.whiteSpace = 'pre-line';
      }
    } catch {
      // プレビュー失敗時は非表示
    }
  }

  /**
   * 現在のアクティブタブのURLから候補チップを生成して表示します。
   */
  useCurrentTabBtn.addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.url && (tab.url.startsWith('http://') || tab.url.startsWith('https://'))) {
        const suggestions = globalThis.FaviconMatcher?.suggestRules(tab.url) || [];
        suggestChips.innerHTML = '';

        if (suggestions.length > 0) {
          suggestions.forEach((item, idx) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `chip${idx === 0 ? ' active' : ''}`;
            btn.textContent = item.label;
            btn.title = item.pattern;
            btn.addEventListener('click', () => {
              suggestChips.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
              btn.classList.add('active');
              selectedMatchType = item.matchType;
              prefixInput.value = item.pattern;
              updateMatchPreview();
            });
            suggestChips.appendChild(btn);
          });
          suggestChips.classList.remove('hidden');

          // 初期選択（最も安全なクリーンパス）
          selectedMatchType = suggestions[0].matchType;
          prefixInput.value = suggestions[0].pattern;
          updateMatchPreview();
        }
      } else {
        showStatus(t('errHttpTab'), true);
      }
    } catch (err) {
      showStatus(t('errTabFetch', [err.message]), true);
    }
  });

  prefixInput.addEventListener('input', () => {
    selectedMatchType = 'path';
    suggestChips.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
    updateMatchPreview();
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

      const badge = document.createElement('span');
      badge.className = 'rule-badge';
      const mType = rule.matchType || 'path';
      badge.textContent = mType.toUpperCase();

      const span = document.createElement('span');
      span.className = 'rule-prefix';
      const displayPattern = rule.pattern || rule.prefix || '';
      span.textContent = displayPattern;
      span.title = displayPattern;

      const actions = document.createElement('div');
      actions.className = 'rule-actions';

      const toggle = document.createElement('input');
      toggle.type = 'checkbox';
      toggle.checked = rule.enabled !== false;
      toggle.title = t('toggleTitle');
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
      delBtn.textContent = t('deleteBtn');
      delBtn.addEventListener('click', async () => {
        const { rules: latest = [] } = await chrome.storage.local.get(['rules']);
        const filtered = latest.filter((r) => r.id !== rule.id);
        await chrome.storage.local.set({ rules: filtered });
        loadRules();
      });

      actions.appendChild(toggle);
      actions.appendChild(delBtn);

      li.appendChild(img);
      li.appendChild(badge);
      li.appendChild(span);
      li.appendChild(actions);
      ruleList.appendChild(li);
    }
  }

  /**
   * 新規ルールを保存します。
   */
  addRuleBtn.addEventListener('click', async () => {
    const pattern = prefixInput.value.trim();
    if (!pattern) {
      showStatus(t('errEmptyPattern'), true);
      return;
    }
    if (selectedMatchType === 'path' && !pattern.startsWith('http://') && !pattern.startsWith('https://')) {
      showStatus(t('errInvalidUrl'), true);
      return;
    }
    if (!selectedIconDataUrl) {
      showStatus(t('errNoIcon'), true);
      return;
    }

    const { rules = [] } = await chrome.storage.local.get(['rules']);
    rules.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      matchType: selectedMatchType,
      pattern,
      iconDataUrl: selectedIconDataUrl,
      enabled: true
    });

    await chrome.storage.local.set({ rules });
    prefixInput.value = '';
    selectedMatchType = 'path';
    suggestChips.classList.add('hidden');
    matchPreview.classList.add('hidden');
    iconFileInput.value = '';
    selectedIconDataUrl = '';
    iconPreview.classList.add('hidden');
    showStatus(t('statusRuleAdded'));
    loadRules();
  });

  /**
   * 一致する全ブックマークに対して即時キャッシュ更新を実行します。
   */
  applyAllBtn.addEventListener('click', async () => {
    applyAllBtn.disabled = true;
    applyAllBtn.textContent = t('applyingBtn');
    showStatus(t('statusApplying'));

    try {
      const response = await chrome.runtime.sendMessage({ type: 'APPLY_ALL' });
      if (response?.ok) {
        showStatus(t('statusApplyDone', [String(response.checked), String(response.refreshed)]));
      } else {
        showStatus(t('errApplyFailed', [response?.error || t('unknownError')]), true);
      }
    } catch (err) {
      showStatus(t('errComm', [err.message]), true);
    } finally {
      applyAllBtn.disabled = false;
      applyAllBtn.textContent = t('applyAllBtn');
    }
  });

  // 初期表示
  applyI18n();
  loadRules();
})();
