const STATE_KEY = 'pureradar_state_v1';
const ALARM_NAME = 'pureradar_poll_topics';
const FEED_URL = 'https://linux.sb/index.php?sort=post';

const DEFAULT_STATE = {
  enabled: true,
  intervalMin: 1,
  keywords: ['红包', '体验卡', 'Claude'],
  seenIds: [],
  hits: [],
  unread: 0,
  lastCheckAt: 0,
  lastScannedCount: 0,
  lastError: ''
};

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

function parseTopicsFromHtml(html) {
  const topics = [];
  const seenInPage = new Set();

  // Split by <li class="post-item
  const chunks = html.split(/<li\s+class="post-item/i);
  for (let i = 1; i < chunks.length; i++) {
    const chunk = chunks[i];
    const endIdx = chunk.indexOf('</li>');
    const block = endIdx !== -1 ? chunk.slice(0, endIdx) : chunk.slice(0, 2500);

    // Skip pinned old topics so they never trigger false new-post alerts
    const openClassEnd = block.indexOf('"');
    const classRest = openClassEnd !== -1 ? block.slice(0, openClassEnd) : '';
    if (classRest.includes('topic-pinned')) continue;

    const titleMatch = block.match(/<a[^>]*class="[^"]*\bpost-title\b[^"]*"[^>]*href="\/topic\/(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/i)
      || block.match(/<a[^>]*href="\/topic\/(\d+)[^"]*"[^>]*class="[^"]*\bpost-title\b[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
    if (!titleMatch) continue;

    const id = titleMatch[1];
    if (seenInPage.has(id)) continue;
    seenInPage.add(id);

    const rawTitle = titleMatch[2].replace(/<[^>]+>/g, '');
    const title = decodeHtmlEntities(rawTitle);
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

async function loadState() {
  const res = await chrome.storage.local.get({ [STATE_KEY]: DEFAULT_STATE });
  const st = Object.assign({}, DEFAULT_STATE, res[STATE_KEY] || {});
  if (![0.5, 1, 2].includes(Number(st.intervalMin))) st.intervalMin = DEFAULT_STATE.intervalMin;
  if (!Array.isArray(st.keywords)) st.keywords = DEFAULT_STATE.keywords.slice();
  if (!Array.isArray(st.seenIds)) st.seenIds = [];
  if (!Array.isArray(st.hits)) st.hits = [];
  return st;
}

async function saveState(st) {
  await chrome.storage.local.set({ [STATE_KEY]: st });
  updateBadge(st);
}

function updateBadge(st) {
  if (!st.enabled) {
    chrome.action.setBadgeText({ text: '' });
    return;
  }
  if (st.unread > 0) {
    chrome.action.setBadgeText({ text: st.unread > 99 ? '99+' : String(st.unread) });
    chrome.action.setBadgeBackgroundColor({ color: '#ff3b30' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

async function syncAlarm(st) {
  await chrome.alarms.clear(ALARM_NAME);
  if (st.enabled) {
    const mins = Math.max(0.5, Number(st.intervalMin) || 1);
    chrome.alarms.create(ALARM_NAME, { periodInMinutes: mins });
  }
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

async function pollOnce(isManual) {
  const st = await loadState();
  if (!isManual && !st.enabled) return { state: st, newHits: 0 };

  try {
    const resp = await fetch(FEED_URL, {
      credentials: 'same-origin',
      cache: 'no-store'
    });
    if (!resp.ok) {
      st.lastError = `HTTP ${resp.status}`;
      st.lastCheckAt = Date.now();
      await saveState(st);
      return { state: st, newHits: 0 };
    }

    const html = await resp.text();
    const topics = parseTopicsFromHtml(html);
    st.lastCheckAt = Date.now();
    st.lastScannedCount = topics.length;
    st.lastError = '';

    if (topics.length === 0) {
      await saveState(st);
      return { state: st, newHits: 0 };
    }

    const isFirstBaseline = st.seenIds.length === 0;
    const seenSet = new Set(st.seenIds);
    const newlyMatched = [];

    for (const topic of topics) {
      if (seenSet.has(topic.id)) continue;
      seenSet.add(topic.id);

      // On very first run, silently record baseline IDs to avoid flooding old posts
      if (isFirstBaseline) continue;

      const matchedKw = findMatchedKeyword(topic.title, st.keywords);
      if (matchedKw) {
        newlyMatched.push({
          id: topic.id,
          title: topic.title,
          forum: topic.forum,
          url: topic.url,
          keyword: matchedKw,
          foundAt: Date.now(),
          unread: true
        });
      }
    }

    // Keep latest 350 seen topic IDs
    const allSeen = Array.from(seenSet);
    st.seenIds = allSeen.slice(-350);

    if (newlyMatched.length > 0) {
      st.hits = newlyMatched.concat(st.hits).slice(0, 40);
      st.unread = (st.unread || 0) + newlyMatched.length;

      // Show up to 3 native desktop notifications per cycle
      newlyMatched.slice(0, 3).forEach((hit) => {
        const notifId = `pureradar:${hit.id}:${Date.now()}`;
        chrome.notifications.create(notifId, {
          type: 'basic',
          iconUrl: 'icons/icon128.png',
          title: `🔔 命中关键词「${hit.keyword}」· ${hit.forum}`,
          message: hit.title,
          priority: 2
        });
      });
    }

    await saveState(st);
    return { state: st, newHits: newlyMatched.length, baselineInit: isFirstBaseline };
  } catch (err) {
    st.lastCheckAt = Date.now();
    st.lastError = err && err.message ? err.message : '网络请求失败';
    await saveState(st);
    return { state: st, newHits: 0 };
  }
}

// Click notification -> open the matched topic directly
chrome.notifications.onClicked.addListener((notifId) => {
  const m = String(notifId || '').match(/^pureradar:(\d+):/);
  if (m) {
    chrome.tabs.create({ url: `https://linux.sb/topic/${m[1]}` });
  } else if (String(notifId || '').startsWith('pureradar-test:')) {
    chrome.tabs.create({ url: 'https://linux.sb/' });
  }
  chrome.notifications.clear(notifId);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    pollOnce(false);
  }
});

chrome.runtime.onInstalled.addListener(async () => {
  const st = await loadState();
  await saveState(st);
  await syncAlarm(st);
  if (st.enabled) pollOnce(false);
});

chrome.runtime.onStartup.addListener(async () => {
  const st = await loadState();
  updateBadge(st);
  await syncAlarm(st);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  (async () => {
    if (msg.type === 'GET_STATE') {
      const st = await loadState();
      sendResponse({ ok: true, state: st });
      return;
    }

    if (msg.type === 'UPDATE_CONFIG') {
      const st = await loadState();
      if (typeof msg.enabled === 'boolean') st.enabled = msg.enabled;
      if (typeof msg.intervalMin === 'number') st.intervalMin = Math.max(0.5, msg.intervalMin);
      if (Array.isArray(msg.keywords)) st.keywords = msg.keywords;
      await saveState(st);
      await syncAlarm(st);
      sendResponse({ ok: true, state: st });
      return;
    }

    if (msg.type === 'CHECK_NOW') {
      const result = await pollOnce(true);
      sendResponse({ ok: true, state: result.state, newHits: result.newHits, baselineInit: result.baselineInit });
      return;
    }

    if (msg.type === 'MARK_ALL_READ') {
      const st = await loadState();
      st.unread = 0;
      st.hits = st.hits.map((h) => Object.assign({}, h, { unread: false }));
      await saveState(st);
      sendResponse({ ok: true, state: st });
      return;
    }

    if (msg.type === 'CLEAR_HITS') {
      const st = await loadState();
      st.unread = 0;
      st.hits = [];
      await saveState(st);
      sendResponse({ ok: true, state: st });
      return;
    }

    if (msg.type === 'TEST_NOTIFICATION') {
      chrome.notifications.create(`pureradar-test:${Date.now()}`, {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: '🔔 PureRadar 桌面通知测试成功',
        message: '当 linux.sb 出现包含你关键词的新帖时，就会像这样第一时间弹窗提醒（点我直达社区）！',
        priority: 2
      });
      sendResponse({ ok: true });
      return;
    }

    sendResponse({ ok: false });
  })();

  return true;
});
