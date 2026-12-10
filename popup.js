(() => {
  const enabledToggle = document.getElementById('enabledToggle');
  const pulseWrap = document.getElementById('pulseWrap');
  const statusSub = document.getElementById('statusSub');
  const kwList = document.getElementById('kwList');
  const kwInput = document.getElementById('kwInput');
  const kwAddBtn = document.getElementById('kwAddBtn');
  const checkNowBtn = document.getElementById('checkNowBtn');
  const testNotifBtn = document.getElementById('testNotifBtn');
  const unreadBadge = document.getElementById('unreadBadge');
  const hitList = document.getElementById('hitList');
  const markReadBtn = document.getElementById('markReadBtn');
  const clearHitsBtn = document.getElementById('clearHitsBtn');
  const segBtns = Array.from(document.querySelectorAll('.seg-btn'));

  let state = null;

  function fmtTimeAgo(ts) {
    if (!ts) return '尚未检测';
    const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diff < 60) return '刚刚';
    if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
    return `${Math.floor(diff / 86400)} 天前`;
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function send(msg) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(msg, (resp) => {
        if (resp && resp.ok && resp.state) {
          state = resp.state;
          render();
        }
        resolve(resp);
      });
    });
  }

  function render() {
    if (!state) return;

    enabledToggle.checked = Boolean(state.enabled);
    pulseWrap.classList.toggle('paused', !state.enabled);

    if (state.lastError) {
      statusSub.textContent = `上次检测失败：${state.lastError}`;
    } else if (!state.enabled) {
      statusSub.textContent = '已暂停后台监听';
    } else {
      const iv = Number(state.intervalMin) || 1;
      const ivText = iv < 1 ? `${Math.round(iv * 60)} 秒` : `${iv} 分钟`;
      statusSub.textContent = `每 ${ivText} · 上次 ${fmtTimeAgo(state.lastCheckAt)}`;
    }

    segBtns.forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.min) === Number(state.intervalMin));
    });

    if (!state.keywords || state.keywords.length === 0) {
      kwList.innerHTML = '<span class="kw-empty">请添加至少 1 个关键词开始监听</span>';
    } else {
      kwList.innerHTML = state.keywords.map((kw, i) => `
        <span class="kw-chip">
          <span>${escapeHtml(kw)}</span>
          <button type="button" class="kw-rm" data-idx="${i}" title="删除">×</button>
        </span>
      `).join('');
      kwList.querySelectorAll('.kw-rm').forEach((btn) => {
        btn.addEventListener('click', () => {
          const next = state.keywords.slice();
          next.splice(Number(btn.dataset.idx), 1);
          send({ type: 'UPDATE_CONFIG', keywords: next });
        });
      });
    }

    unreadBadge.textContent = state.unread > 0 ? `${state.unread} 未读` : '';

    if (!state.hits || state.hits.length === 0) {
      hitList.innerHTML = '<div class="empty">暂无命中记录，发现匹配新帖将自动弹出桌面通知</div>';
    } else {
      hitList.innerHTML = state.hits.slice(0, 20).map((h) => `
        <a class="hit-item" href="${escapeHtml(h.url)}" target="_blank" rel="noopener">
          <div class="hit-top">
            ${h.unread ? '<span class="hit-unread-dot"></span>' : ''}
            <span class="hit-kw">${escapeHtml(h.keyword)}</span>
            <span class="hit-title" title="${escapeHtml(h.title)}">${escapeHtml(h.title)}</span>
          </div>
          <div class="hit-meta">${escapeHtml(h.forum || '社区新帖')} · ${fmtTimeAgo(h.foundAt)}</div>
        </a>
      `).join('');
    }
  }

  function addKeyword() {
    if (!state) return;
    const kw = (kwInput.value || '').trim();
    if (!kw) return;
    const exists = state.keywords.some((k) => k.toLowerCase() === kw.toLowerCase());
    if (exists) {
      kwInput.value = '';
      return;
    }
    const next = state.keywords.concat([kw]);
    kwInput.value = '';
    send({ type: 'UPDATE_CONFIG', keywords: next });
  }

  enabledToggle.addEventListener('change', (e) => {
    send({ type: 'UPDATE_CONFIG', enabled: e.target.checked });
  });

  segBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      send({ type: 'UPDATE_CONFIG', intervalMin: Number(btn.dataset.min) });
    });
  });

  kwAddBtn.addEventListener('click', addKeyword);
  kwInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addKeyword();
  });

  checkNowBtn.addEventListener('click', async () => {
    checkNowBtn.disabled = true;
    checkNowBtn.textContent = '检测中…';
    const resp = await send({ type: 'CHECK_NOW' });
    checkNowBtn.disabled = false;
    if (resp && resp.baselineInit) {
      checkNowBtn.textContent = '已建立基线 ✓';
    } else if (resp && resp.newHits > 0) {
      checkNowBtn.textContent = `命中 ${resp.newHits} 条 ✓`;
    } else {
      checkNowBtn.textContent = '暂无新命中 ✓';
    }
    setTimeout(() => { checkNowBtn.textContent = '↻ 立即检测'; }, 1800);
  });

  testNotifBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'TEST_NOTIFICATION' });
    testNotifBtn.textContent = '已发送 ✓';
    setTimeout(() => { testNotifBtn.textContent = '🔔 测试弹窗'; }, 1500);
  });

  markReadBtn.addEventListener('click', () => send({ type: 'MARK_ALL_READ' }));
  clearHitsBtn.addEventListener('click', () => send({ type: 'CLEAR_HITS' }));

  send({ type: 'GET_STATE' });
})();
