// ==UserScript==
// @name         PureRadar - 烧饼社区关键词雷达
// @namespace    https://github.com/sunshineBoy-code/PureRadar
// @version      1.0.0
// @description  专为烧饼社区 (linux.sb) 打造的极简 Apple 风格关键词雷达：支持 30s/1m/2m 自动检测、桌面弹窗提醒与一键直达新帖。
// @author       sunshineBoy
// @match        https://linux.sb/*
// @icon         https://raw.githubusercontent.com/sunshineBoy-code/PureRadar/main/icons/icon128.png
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_notification
// @grant        GM_openInTab
// @grant        GM_registerMenuCommand
// @grant        GM_addStyle
// @updateURL    https://raw.githubusercontent.com/sunshineBoy-code/PureRadar/main/userscript/PureRadar.user.js
// @downloadURL  https://raw.githubusercontent.com/sunshineBoy-code/PureRadar/main/userscript/PureRadar.user.js
// @run-at       document-idle
// @license      MIT
// ==/UserScript==

(function () {
  'use strict';

  if (window.top !== window.self) return;

  const STATE_KEY = 'pureradar_us_state_v1';
  const LOCK_KEY = 'pureradar_us_poll_lock_v1';
  const FEED_URL = '/index.php?sort=post';
  const ICON_URL = 'https://raw.githubusercontent.com/sunshineBoy-code/PureRadar/main/icons/icon128.png';

  const DEFAULT_STATE = {
    enabled: true,
    intervalSec: 60,
    keywords: ['红包', '体验卡', 'Claude'],
    seenIds: [],
    hits: [],
    unread: 0,
    lastCheckAt: 0,
    lastError: ''
  };

  function loadState() {
    const raw = GM_getValue(STATE_KEY, null);
    const st = Object.assign({}, DEFAULT_STATE, raw && typeof raw === 'object' ? raw : {});
    if (![30, 60, 120].includes(Number(st.intervalSec))) st.intervalSec = 60;
    if (!Array.isArray(st.keywords)) st.keywords = DEFAULT_STATE.keywords.slice();
    if (!Array.isArray(st.seenIds)) st.seenIds = [];
    if (!Array.isArray(st.hits)) st.hits = [];
    return st;
  }

  function saveState(st) {
    GM_setValue(STATE_KEY, st);
  }

  function decodeHtmlEntities(str) {
    return String(str || '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#0?39;|&apos;/g, "'")
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
      .replace(/\s+/g, ' ')
      .trim();
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtTimeAgo(ts) {
    if (!ts) return '尚未检测';
    const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diff < 60) return '刚刚';
    if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
    return `${Math.floor(diff / 86400)} 天前`;
  }

  function parseTopicsFromHtml(html) {
    const topics = [];
    const seenInPage = new Set();
    const chunks = html.split(/<li\s+class="post-item/i);

    for (let i = 1; i < chunks.length; i++) {
      const chunk = chunks[i];
      const endIdx = chunk.indexOf('</li>');
      const block = endIdx !== -1 ? chunk.slice(0, endIdx) : chunk.slice(0, 2500);

      // Skip pinned old topics
      const openClassEnd = block.indexOf('"');
      const classRest = openClassEnd !== -1 ? block.slice(0, openClassEnd) : '';
      if (classRest.includes('topic-pinned')) continue;

      const titleMatch =
        block.match(/<a[^>]*class="[^"]*\bpost-title\b[^"]*"[^>]*href="\/topic\/(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/i) ||
        block.match(/<a[^>]*href="\/topic\/(\d+)[^"]*"[^>]*class="[^"]*\bpost-title\b[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
      if (!titleMatch) continue;

      const id = titleMatch[1];
      if (seenInPage.has(id)) continue;
      seenInPage.add(id);

      const title = decodeHtmlEntities(titleMatch[2].replace(/<[^>]+>/g, ''));
      if (!title) continue;

      const forumMatch = block.match(/<a[^>]*class="[^"]*\bpost-forum-badge\b[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
      const forum = forumMatch ? decodeHtmlEntities(forumMatch[1].replace(/<[^>]+>/g, '')) : '社区新帖';

      topics.push({
        id,
        title,
        forum,
        url: `https://linux.sb/topic/${id}`
      });
    }

    return topics;
  }

  function findMatchedKeyword(title, keywords) {
    const lower = title.toLowerCase();
    for (const kw of keywords) {
      const clean = (kw || '').trim();
      if (!clean) continue;
      if (lower.includes(clean.toLowerCase())) return clean;
    }
    return null;
  }

  function sendDesktopNotification(title, text, url) {
    const openUrl = () => {
      if (!url) return;
      if (typeof GM_openInTab === 'function') {
        GM_openInTab(url, { active: true, insert: true });
      } else {
        window.open(url, '_blank', 'noopener');
      }
    };

    if (typeof GM_notification === 'function') {
      try {
        GM_notification({
          title,
          text,
          image: ICON_URL,
          timeout: 8000,
          onclick: openUrl
        });
        return;
      } catch (_) {}
    }

    if ('Notification' in window && Notification.permission === 'granted') {
      const n = new Notification(title, { body: text, icon: ICON_URL });
      n.onclick = () => {
        window.focus();
        openUrl();
      };
    } else {
      showToast(title, text, url);
    }
  }

  function showToast(title, text, url) {
    const toast = document.createElement('div');
    toast.className = 'pr-toast';
    toast.innerHTML = `
      <div class="pr-toast-title">${escapeHtml(title)}</div>
      <div class="pr-toast-text">${escapeHtml(text)}</div>
    `;
    toast.addEventListener('click', () => {
      if (url) window.open(url, '_blank', 'noopener');
      toast.remove();
    });
    document.body.appendChild(toast);
    setTimeout(() => {
      toast.classList.add('pr-toast-hide');
      setTimeout(() => toast.remove(), 260);
    }, 6500);
  }

  async function pollOnce(isManual) {
    const st = loadState();
    if (!isManual && !st.enabled) return { state: st, newHits: 0, baselineInit: false };

    // Multi-tab deduplication: skip automatic poll if another tab polled recently
    if (!isManual) {
      const now = Date.now();
      const lastLock = Number(GM_getValue(LOCK_KEY, 0)) || 0;
      const minGap = Math.max(22000, st.intervalSec * 1000 - 4000);
      if (now - lastLock < minGap) {
        renderUI();
        return { state: st, newHits: 0, baselineInit: false };
      }
      GM_setValue(LOCK_KEY, now);
    } else {
      GM_setValue(LOCK_KEY, Date.now());
    }

    try {
      const resp = await fetch(FEED_URL, { credentials: 'include', cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const html = await resp.text();
      const topics = parseTopicsFromHtml(html);

      st.lastCheckAt = Date.now();
      st.lastError = '';

      if (topics.length === 0) {
        saveState(st);
        renderUI();
        return { state: st, newHits: 0, baselineInit: false };
      }

      // First run: establish baseline silently without flooding
      if (st.seenIds.length === 0) {
        st.seenIds = topics.map((t) => t.id).slice(0, 120);
        saveState(st);
        renderUI();
        return { state: st, newHits: 0, baselineInit: true };
      }

      const seenSet = new Set(st.seenIds);
      const freshHits = [];

      for (const topic of topics) {
        if (seenSet.has(topic.id)) continue;
        seenSet.add(topic.id);
        const matched = findMatchedKeyword(topic.title, st.keywords);
        if (matched) {
          freshHits.push({
            id: topic.id,
            title: topic.title,
            forum: topic.forum,
            url: topic.url,
            keyword: matched,
            foundAt: Date.now(),
            unread: true
          });
        }
      }

      const mergedIds = topics.map((t) => t.id).concat(st.seenIds);
      st.seenIds = Array.from(new Set(mergedIds)).slice(0, 160);

      if (freshHits.length > 0) {
        st.hits = freshHits.concat(st.hits).slice(0, 50);
        st.unread = (st.unread || 0) + freshHits.length;
      }

      saveState(st);
      renderUI();

      // Fire notifications after persisting seenIds
      if (freshHits.length > 0) {
        if (freshHits.length === 1) {
          const h = freshHits[0];
          sendDesktopNotification(`🔔 命中「${h.keyword}」· ${h.forum}`, h.title, h.url);
        } else {
          const head = freshHits[0];
          sendDesktopNotification(
            `🔔 发现 ${freshHits.length} 条关键词新帖`,
            `[${head.keyword}] ${head.title} 等 ${freshHits.length} 条（点击查看）`,
            head.url
          );
        }
      }

      return { state: st, newHits: freshHits.length, baselineInit: false };
    } catch (err) {
      st.lastCheckAt = Date.now();
      st.lastError = err && err.message ? err.message : '网络异常';
      saveState(st);
      renderUI();
      return { state: st, newHits: 0, baselineInit: false };
    }
  }

  // ---- Inject Scoped Apple-Style CSS ----
  GM_addStyle(`
    #pr-fab {
      position: fixed;
      right: 22px;
      bottom: 24px;
      z-index: 99990;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      height: 36px;
      padding: 0 13px 0 11px;
      border-radius: 999px;
      border: 1px solid rgba(15, 23, 42, 0.12);
      background: rgba(255, 255, 255, 0.88);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12), 0 1px 2px rgba(15, 23, 42, 0.06);
      color: #1d1d1f;
      font: 600 12.5px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Microsoft YaHei", sans-serif;
      cursor: pointer;
      user-select: none;
      transition: transform 0.16s ease, box-shadow 0.16s ease;
    }
    #pr-fab:hover {
      transform: translateY(-1px);
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.16);
    }
    #pr-fab .pr-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #34c759;
      box-shadow: 0 0 0 3px rgba(52, 199, 89, 0.22);
    }
    #pr-fab.paused .pr-dot {
      background: #aeaeb2;
      box-shadow: none;
    }
    #pr-fab .pr-badge {
      display: none;
      min-width: 17px;
      height: 17px;
      padding: 0 5px;
      border-radius: 999px;
      background: #ff3b30;
      color: #fff;
      font-size: 11px;
      font-weight: 700;
      line-height: 17px;
      text-align: center;
    }
    #pr-fab .pr-badge.show { display: inline-block; }

    #pr-panel {
      position: fixed;
      right: 22px;
      bottom: 70px;
      z-index: 99991;
      width: 348px;
      max-height: 520px;
      display: none;
      flex-direction: column;
      gap: 10px;
      padding: 14px;
      border-radius: 18px;
      border: 1px solid rgba(15, 23, 42, 0.1);
      background: rgba(245, 246, 248, 0.96);
      backdrop-filter: blur(22px);
      -webkit-backdrop-filter: blur(22px);
      box-shadow: 0 18px 48px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.06);
      color: #1d1d1f;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Microsoft YaHei", sans-serif;
      box-sizing: border-box;
    }
    #pr-panel.open { display: flex; }
    #pr-panel * { box-sizing: border-box; }

    .pr-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .pr-brand {
      display: flex;
      align-items: center;
      gap: 9px;
    }
    .pr-brand img {
      width: 30px;
      height: 30px;
      border-radius: 8px;
    }
    .pr-title {
      font-size: 14.5px;
      font-weight: 700;
      line-height: 1.2;
      color: #1d1d1f;
    }
    .pr-sub {
      font-size: 11.5px;
      color: #6e6e73;
      margin-top: 2px;
    }
    .pr-switch {
      position: relative;
      display: inline-block;
      width: 40px;
      height: 23px;
      cursor: pointer;
    }
    .pr-switch input { opacity: 0; width: 0; height: 0; }
    .pr-slider {
      position: absolute;
      inset: 0;
      background: #d1d1d6;
      border-radius: 999px;
      transition: 0.2s;
    }
    .pr-slider::before {
      content: "";
      position: absolute;
      width: 19px;
      height: 19px;
      left: 2px;
      top: 2px;
      border-radius: 50%;
      background: #fff;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
      transition: 0.2s;
    }
    .pr-switch input:checked + .pr-slider { background: #34c759; }
    .pr-switch input:checked + .pr-slider::before { transform: translateX(17px); }

    .pr-card {
      background: #fff;
      border-radius: 14px;
      padding: 11px 12px;
      border: 1px solid rgba(15, 23, 42, 0.06);
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .pr-sec-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12px;
      font-weight: 600;
      color: #6e6e73;
    }
    .pr-seg {
      display: inline-flex;
      background: #efeff4;
      padding: 2px;
      border-radius: 8px;
      gap: 2px;
    }
    .pr-seg-btn {
      border: none;
      background: transparent;
      color: #6e6e73;
      font-size: 11px;
      font-weight: 600;
      padding: 3px 8px;
      border-radius: 6px;
      cursor: pointer;
    }
    .pr-seg-btn.active {
      background: #fff;
      color: #1d1d1f;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
    }

    .pr-kw-list {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      max-height: 76px;
      overflow-y: auto;
    }
    .pr-kw-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 8px;
      border-radius: 999px;
      background: rgba(0, 113, 227, 0.1);
      color: #0071e3;
      font-size: 12px;
      font-weight: 600;
    }
    .pr-kw-rm {
      border: none;
      background: transparent;
      color: #0071e3;
      font-size: 13px;
      line-height: 1;
      padding: 0 2px;
      cursor: pointer;
      opacity: 0.7;
    }
    .pr-kw-rm:hover { opacity: 1; }

    .pr-input-row {
      display: flex;
      gap: 6px;
    }
    .pr-input-row input {
      flex: 1;
      height: 30px;
      border-radius: 9px;
      border: 1px solid rgba(15, 23, 42, 0.12);
      background: #f5f5f7;
      padding: 0 10px;
      font-size: 12px;
      color: #1d1d1f;
      outline: none;
    }
    .pr-input-row input:focus {
      border-color: #0071e3;
      background: #fff;
    }
    .pr-btn {
      border: none;
      border-radius: 9px;
      height: 30px;
      padding: 0 11px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      background: #efeff4;
      color: #1d1d1f;
    }
    .pr-btn.primary {
      background: #0071e3;
      color: #fff;
    }
    .pr-actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 7px;
    }

    .pr-hits {
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 170px;
      overflow-y: auto;
    }
    .pr-hit-item {
      display: block;
      text-decoration: none;
      padding: 7px 9px;
      border-radius: 10px;
      background: #f7f7f9;
      color: #1d1d1f;
      transition: background 0.14s;
    }
    .pr-hit-item:hover { background: #efeff4; }
    .pr-hit-top {
      display: flex;
      align-items: center;
      gap: 5px;
      font-size: 12px;
      font-weight: 600;
    }
    .pr-hit-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #ff3b30;
      flex-shrink: 0;
    }
    .pr-hit-kw {
      padding: 1px 6px;
      border-radius: 5px;
      background: rgba(255, 59, 48, 0.12);
      color: #d70015;
      font-size: 10.5px;
      flex-shrink: 0;
    }
    .pr-hit-title {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .pr-hit-meta {
      margin-top: 3px;
      font-size: 11px;
      color: #86868b;
    }
    .pr-empty {
      font-size: 12px;
      color: #86868b;
      text-align: center;
      padding: 12px 6px;
    }
    .pr-mini-links {
      display: flex;
      gap: 8px;
    }
    .pr-link-btn {
      border: none;
      background: transparent;
      color: #0071e3;
      font-size: 11.5px;
      cursor: pointer;
      padding: 0;
    }

    .pr-toast {
      position: fixed;
      top: 20px;
      right: 22px;
      z-index: 99999;
      width: 320px;
      padding: 12px 14px;
      border-radius: 14px;
      background: rgba(255, 255, 255, 0.96);
      border: 1px solid rgba(15, 23, 42, 0.1);
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18);
      cursor: pointer;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif;
      transition: opacity 0.25s, transform 0.25s;
    }
    .pr-toast-hide { opacity: 0; transform: translateY(-8px); }
    .pr-toast-title { font-size: 13px; font-weight: 700; color: #1d1d1f; }
    .pr-toast-text { font-size: 12px; color: #48484a; margin-top: 4px; line-height: 1.4; }
  `);

  // ---- Build Floating Button & Panel ----
  const fab = document.createElement('button');
  fab.id = 'pr-fab';
  fab.type = 'button';
  fab.title = 'PureRadar 关键词雷达';
  fab.innerHTML = `<span class="pr-dot"></span><span>Radar</span><span class="pr-badge" id="pr-fab-badge"></span>`;

  const panel = document.createElement('div');
  panel.id = 'pr-panel';
  panel.innerHTML = `
    <div class="pr-header">
      <div class="pr-brand">
        <img src="${ICON_URL}" alt="PureRadar" />
        <div>
          <div class="pr-title">PureRadar</div>
          <div class="pr-sub" id="pr-sub">监听中</div>
        </div>
      </div>
      <label class="pr-switch" title="开启或暂停监听">
        <input type="checkbox" id="pr-enabled" />
        <span class="pr-slider"></span>
      </label>
    </div>

    <div class="pr-card">
      <div class="pr-sec-head">
        <span>监听关键词</span>
        <div class="pr-seg">
          <button type="button" class="pr-seg-btn" data-sec="30">30s</button>
          <button type="button" class="pr-seg-btn" data-sec="60">1m</button>
          <button type="button" class="pr-seg-btn" data-sec="120">2m</button>
        </div>
      </div>
      <div class="pr-kw-list" id="pr-kw-list"></div>
      <div class="pr-input-row">
        <input type="text" id="pr-kw-input" maxlength="20" placeholder="输入关键词回车添加（如 福利、Gemini）" />
        <button type="button" class="pr-btn primary" id="pr-kw-add">添加</button>
      </div>
      <div class="pr-actions">
        <button type="button" class="pr-btn primary" id="pr-check-now">↻ 立即检测</button>
        <button type="button" class="pr-btn" id="pr-test-notif">🔔 测试弹窗</button>
      </div>
    </div>

    <div class="pr-card">
      <div class="pr-sec-head">
        <span>最近命中新帖</span>
        <div class="pr-mini-links">
          <button type="button" class="pr-link-btn" id="pr-mark-read">全部已读</button>
          <button type="button" class="pr-link-btn" id="pr-clear-hits">清空</button>
        </div>
      </div>
      <div class="pr-hits" id="pr-hits"></div>
    </div>
  `;

  document.body.appendChild(fab);
  document.body.appendChild(panel);

  const fabBadge = document.getElementById('pr-fab-badge');
  const subEl = document.getElementById('pr-sub');
  const enabledEl = document.getElementById('pr-enabled');
  const kwListEl = document.getElementById('pr-kw-list');
  const kwInputEl = document.getElementById('pr-kw-input');
  const kwAddBtn = document.getElementById('pr-kw-add');
  const checkNowBtn = document.getElementById('pr-check-now');
  const testNotifBtn = document.getElementById('pr-test-notif');
  const markReadBtn = document.getElementById('pr-mark-read');
  const clearHitsBtn = document.getElementById('pr-clear-hits');
  const hitsEl = document.getElementById('pr-hits');
  const segBtns = Array.from(panel.querySelectorAll('.pr-seg-btn'));

  let timerId = null;

  function resetTimer() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
    const st = loadState();
    if (st.enabled) {
      timerId = setInterval(() => pollOnce(false), st.intervalSec * 1000);
    }
  }

  function renderUI() {
    const st = loadState();
    fab.classList.toggle('paused', !st.enabled);
    if (st.unread > 0) {
      fabBadge.textContent = st.unread > 99 ? '99+' : String(st.unread);
      fabBadge.classList.add('show');
    } else {
      fabBadge.classList.remove('show');
    }

    enabledEl.checked = Boolean(st.enabled);
    if (st.lastError) {
      subEl.textContent = `上次检测失败：${st.lastError}`;
    } else if (!st.enabled) {
      subEl.textContent = '已暂停关键词监听';
    } else {
      const ivText = st.intervalSec < 60 ? `${st.intervalSec} 秒` : `${st.intervalSec / 60} 分钟`;
      subEl.textContent = `每 ${ivText} · 上次 ${fmtTimeAgo(st.lastCheckAt)}`;
    }

    segBtns.forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.sec) === Number(st.intervalSec));
    });

    if (st.keywords.length === 0) {
      kwListEl.innerHTML = '<span class="pr-empty" style="padding:4px 0">请添加至少 1 个关键词</span>';
    } else {
      kwListEl.innerHTML = st.keywords
        .map(
          (kw, idx) =>
            `<span class="pr-kw-chip"><span>${escapeHtml(kw)}</span><button type="button" class="pr-kw-rm" data-idx="${idx}" title="删除">×</button></span>`
        )
        .join('');
      kwListEl.querySelectorAll('.pr-kw-rm').forEach((btn) => {
        btn.addEventListener('click', () => {
          const cur = loadState();
          cur.keywords.splice(Number(btn.dataset.idx), 1);
          saveState(cur);
          renderUI();
        });
      });
    }

    if (st.hits.length === 0) {
      hitsEl.innerHTML = '<div class="pr-empty">暂无命中记录，发现匹配新帖将自动弹窗提醒</div>';
    } else {
      hitsEl.innerHTML = st.hits
        .slice(0, 20)
        .map(
          (h) => `
        <a class="pr-hit-item" href="${escapeHtml(h.url)}" target="_blank" rel="noopener">
          <div class="pr-hit-top">
            ${h.unread ? '<span class="pr-hit-dot"></span>' : ''}
            <span class="pr-hit-kw">${escapeHtml(h.keyword)}</span>
            <span class="pr-hit-title" title="${escapeHtml(h.title)}">${escapeHtml(h.title)}</span>
          </div>
          <div class="pr-hit-meta">${escapeHtml(h.forum || '社区新帖')} · ${fmtTimeAgo(h.foundAt)}</div>
        </a>`
        )
        .join('');
    }
  }

  function togglePanel() {
    panel.classList.toggle('open');
    if (panel.classList.contains('open')) renderUI();
  }

  fab.addEventListener('click', togglePanel);
  document.addEventListener('click', (e) => {
    if (!panel.classList.contains('open')) return;
    if (!panel.contains(e.target) && !fab.contains(e.target)) {
      panel.classList.remove('open');
    }
  });

  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('📡 打开 / 关闭 PureRadar 面板', togglePanel);
  }

  enabledEl.addEventListener('change', (e) => {
    const st = loadState();
    st.enabled = e.target.checked;
    saveState(st);
    resetTimer();
    renderUI();
  });

  segBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const st = loadState();
      st.intervalSec = Number(btn.dataset.sec);
      saveState(st);
      resetTimer();
      renderUI();
    });
  });

  function addKeyword() {
    const kw = (kwInputEl.value || '').trim();
    if (!kw) return;
    const st = loadState();
    if (!st.keywords.some((k) => k.toLowerCase() === kw.toLowerCase())) {
      st.keywords.push(kw);
      saveState(st);
    }
    kwInputEl.value = '';
    renderUI();
  }

  kwAddBtn.addEventListener('click', addKeyword);
  kwInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addKeyword();
  });

  checkNowBtn.addEventListener('click', async () => {
    checkNowBtn.disabled = true;
    checkNowBtn.textContent = '检测中…';
    const res = await pollOnce(true);
    checkNowBtn.disabled = false;
    if (res.baselineInit) {
      checkNowBtn.textContent = '已建立基线 ✓';
    } else if (res.newHits > 0) {
      checkNowBtn.textContent = `命中 ${res.newHits} 条 ✓`;
    } else {
      checkNowBtn.textContent = '暂无新命中 ✓';
    }
    setTimeout(() => {
      checkNowBtn.textContent = '↻ 立即检测';
    }, 1800);
  });

  testNotifBtn.addEventListener('click', () => {
    sendDesktopNotification(
      '🔔 PureRadar 桌面通知测试成功',
      '当 linux.sb 出现包含你关键词的新帖时，就会第一时间像这样弹窗提醒（点我直达）！',
      'https://linux.sb/'
    );
    testNotifBtn.textContent = '已发送 ✓';
    setTimeout(() => {
      testNotifBtn.textContent = '🔔 测试弹窗';
    }, 1500);
  });

  markReadBtn.addEventListener('click', () => {
    const st = loadState();
    st.unread = 0;
    st.hits = st.hits.map((h) => Object.assign({}, h, { unread: false }));
    saveState(st);
    renderUI();
  });

  clearHitsBtn.addEventListener('click', () => {
    const st = loadState();
    st.unread = 0;
    st.hits = [];
    saveState(st);
    renderUI();
  });

  // Boot
  renderUI();
  resetTimer();
  const initSt = loadState();
  if (initSt.enabled) {
    setTimeout(() => pollOnce(false), 1500);
  }
})();
