/* ==========================================================================
   地球 ONLINE · mobile edition
   A thin, dependency-free control layer for phones. It reuses the exact same
   3D canvas, search index, briefing audio and background playlist as desktop
   through the window.__holoEarth probe; nothing is simulated or duplicated.
   ========================================================================== */
(() => {
  const $ = (id) => document.getElementById(id);
  const text = (id) => { const el = $(id); return el ? el.textContent : ''; };
  let probe = null;
  let booted = false;
  let toastTimer = 0;
  let lastSearch = [];
  let bgmBusy = false;
  const KIND_ICON = { city: '城', country: '国', sea: '海', landmark: '标', district: '区', coord: '纬' };

  const view = () => probe && probe.state ? probe.state : null;

  function showToast(msg, ms = 2100) {
    const el = $('mToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  /* ------------------------------------------------------------ search */
  function renderResults(q, items) {
    const box = $('mSearchResults');
    if (!box) return;
    lastSearch = items || [];
    box.textContent = '';
    const head = document.createElement('div');
    head.className = 'm-res-head';
    head.textContent = q.trim() ? '搜索结果 · RESULTS' : '最近 / 热门地点 · QUICK PICKS';
    box.appendChild(head);
    if (!lastSearch.length) {
      const empty = document.createElement('div');
      empty.className = 'm-res-empty';
      empty.textContent = q.trim()
        ? `没有找到“${q.trim()}”。试试城市名、拼音、省区、国家、地标，或直接输入经纬度（如 30.57N 114.38E）。`
        : '还没有最近搜索。试着输入城市、国家、地标或经纬度。';
      box.appendChild(empty);
    } else {
      for (const item of lastSearch) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mres-item';
        btn.dataset.key = item.key;
        btn.setAttribute('role', 'option');
        const ico = document.createElement('span');
        ico.className = 'mres-ico';
        ico.textContent = KIND_ICON[item.kind] || '纬';
        const main = document.createElement('span');
        main.className = 'mres-main';
        const zh = document.createElement('span');
        zh.className = 'mres-zh';
        zh.textContent = item.zh;
        const sub = document.createElement('span');
        sub.className = 'mres-sub';
        sub.textContent = item.sub || '';
        main.append(zh, sub);
        const en = document.createElement('span');
        en.className = 'mres-en';
        en.textContent = item.en || '';
        btn.append(ico, main, en);
        btn.addEventListener('click', () => chooseResult(item));
        box.appendChild(btn);
      }
    }
    box.hidden = false;
  }

  function runSearch(q) {
    if (!probe) return;
    const items = probe.search(q);
    renderResults(q, items.slice(0, 9));
  }

  function chooseResult(item) {
    if (!probe) return;
    const input = $('mSearchInput');
    const box = $('mSearchResults');
    if (box) box.hidden = true;
    if (input) {
      input.value = item.zh;
      const clear = $('mSearchClear');
      if (clear) clear.hidden = false;
      input.blur();
    }
    probe.searchSelectByKey(item.key);
    showToast(`正在定位 · ${item.zh}`);
    sync();
  }

  /* ------------------------------------------------------------ bottom sheet */
  function syncBrief() {
    if (!probe) return;
    const body = document.body;
    if (!body.classList.contains('vo-on')) return;
    const en = $('mBriefEn');
    const zh = $('mBriefZh');
    const bar = $('mBriefBar');
    if (en && en.textContent !== text('capEn')) en.textContent = text('capEn');
    if (zh && zh.textContent !== text('capZh')) zh.textContent = text('capZh');
    const meta = $('mBriefMeta');
    if (meta && meta.textContent !== text('capMeta')) meta.textContent = text('capMeta');
    if (bar) bar.style.width = $('capBar') ? $('capBar').style.width || '0%' : '0%';
    const lang = body.dataset.lang || 'en';
    document.querySelectorAll('#mBrief .m-lang-btn').forEach((b) => {
      const on = b.dataset.mlang === lang;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const brief = $('mBrief');
    if (brief) brief.setAttribute('aria-hidden', 'false');
  }

  function sync() {
    if (!probe) return;
    const p = probe;
    const st = view();
    if (!st) return;

    // header: theme / voice / background music
    const isMil = st.theme === 'military';
    const themeLabel = $('mThemeLabel');
    if (themeLabel) themeLabel.textContent = isMil ? '写实' : '全息';
    const themeSw = $('mThemeSw');
    if (themeSw) themeSw.className = 'sw ' + (isMil ? 'sw-mil' : 'sw-tech');
    const themeBtn = $('mThemeBtn');
    if (themeBtn) {
      themeBtn.classList.toggle('on', isMil);
      themeBtn.setAttribute('aria-pressed', isMil ? 'true' : 'false');
      themeBtn.title = isMil ? '切换到全息模式' : '切换到写实模式';
    }

    const b = p.briefing;
    const vLabel = $('mVoiceLabel');
    if (vLabel) vLabel.textContent = b.playing ? '暂停' : (b.finished ? '重播' : (b.started ? '继续' : '简报'));
    const vBtn = $('mVoiceBtn');
    if (vBtn) {
      vBtn.classList.toggle('on', !!b.playing);
      vBtn.setAttribute('aria-pressed', b.playing ? 'true' : 'false');
    }

    const running = !!p.ambience.running;
    const sBtn = $('mSoundBtn');
    const sLabel = $('mSoundLabel');
    const bgmText = running ? '背景音 开' : '背景音 关';
    if (sBtn) {
      sBtn.classList.toggle('on', running);
      sBtn.setAttribute('aria-pressed', running ? 'true' : 'false');
    }
    if (sLabel && sLabel.textContent !== bgmText) sLabel.textContent = bgmText;
    // Keep the hidden desktop copy in sync too, so rotating a phone or
    // resizing the window never reveals a stale “背景音 关” button.
    const darkBtn = $('soundBtn'), darkLabel = $('soundLabel');
    if (darkBtn) {
      darkBtn.classList.toggle('on', running);
      darkBtn.setAttribute('aria-pressed', running ? 'true' : 'false');
    }
    if (darkLabel && darkLabel.textContent !== bgmText) darkLabel.textContent = bgmText;

    // view axis + picked readout
    const aLat = $('mAxisLat'); if (aLat) aLat.textContent = text('axisLat');
    const aLon = $('mAxisLon'); if (aLon) aLon.textContent = text('axisLon');
    const aPlace = $('mAxisPlace'); if (aPlace) aPlace.textContent = text('axisPlace');
    const empty = $('mEmpty');
    const pick = $('mPick');
    if (st.picked) {
      if (empty) empty.hidden = true;
      if (pick) pick.hidden = false;
      const set = (id, val) => { const el = $(id); if (el && el.textContent !== val) el.textContent = val; };
      set('mPlace', text('rPlace'));
      set('mPlaceLatin', text('rPlaceLatin'));
      set('mLat', text('rLat'));
      set('mLon', text('rLon'));
      set('mUtm', text('rUtm'));
      set('mMgrs', text('rMgrs'));
      set('mRegion', text('rRegion'));
      set('mTime', text('rTime'));
    } else {
      if (empty) empty.hidden = false;
      if (pick) pick.hidden = true;
    }

    const zoom = $('mZoomVal');
    if (zoom) zoom.textContent = `${st.zoom.toFixed(2)}×`;

    const bgmNow = $('mBgmNow');
    if (bgmNow) {
      const tr = p.ambience.currentTrack();
      bgmNow.textContent = `${p.ambience.index + 1}/${p.ambience.tracks.length} ${tr.short || tr.title}`;
    }
    syncBrief();
  }

  /* ------------------------------------------------------------ boot */
  function finishBoot(p) {
    probe = p;
    booted = true;
    p.layout && p.layout();
    sync();
    const boot = $('mBoot');
    if (boot) {
      boot.classList.add('done');
      setTimeout(() => { boot.hidden = true; }, 520);
    }
    setInterval(sync, 160);
  }

  function waitForApp() {
    if (booted) return;
    const fatal = $('fatal');
    if (fatal && !fatal.hidden) {
      const title = document.querySelector('#mBoot .m-boot-title');
      const sub = $('mBootSub');
      if (title) title.textContent = '地球 ONLINE 未能接入';
      if (sub) sub.textContent = '当前浏览器可能未启用 WebGL 2，或图形资源未能载入。请使用最新版 Chrome / Edge 并确认硬件加速已开启。';
      return;
    }
    const p = window.__holoEarth;
    const sub = $('mBootSub');
    if (sub) {
      const msg = text('loaderMsg');
      if (msg) sub.textContent = msg;
    }
    if (p && typeof p.ready === 'function' && p.ready()) { finishBoot(p); return; }
    setTimeout(waitForApp, 90);
  }

  function bind() {
    const search = $('mSearchInput');
    const results = $('mSearchResults');
    const clear = $('mSearchClear');
    if (search) {
      search.addEventListener('input', () => {
        if (clear) clear.hidden = !search.value;
        runSearch(search.value);
      });
      search.addEventListener('focus', () => runSearch(search.value));
      search.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (lastSearch[0]) chooseResult(lastSearch[0]);
        } else if (e.key === 'Escape') {
          if (results) results.hidden = true;
          search.blur();
        }
      });
    }
    if (clear) {
      clear.addEventListener('click', () => {
        if (!search) return;
        search.value = '';
        clear.hidden = true;
        runSearch('');
        search.focus();
      });
    }
    document.addEventListener('pointerdown', (e) => {
      const wrap = $('mSearchWrap');
      if (wrap && !wrap.contains(e.target) && results) results.hidden = true;
    }, true);

    const themeBtn = $('mThemeBtn');
    if (themeBtn) themeBtn.addEventListener('click', () => {
      if (!probe) return;
      const next = view().theme === 'military' ? 'tech' : 'military';
      probe.setTheme(next);
      sync();
    });

    const voiceBtn = $('mVoiceBtn');
    if (voiceBtn) voiceBtn.addEventListener('click', () => {
      if (!probe) return;
      probe.briefing.toggle();
      sync();
    });

    const soundBtn = $('mSoundBtn');
    if (soundBtn) soundBtn.addEventListener('click', async () => {
      if (!probe || soundBtn.dataset.busy === '1') return;
      soundBtn.dataset.busy = '1';
      try {
        const on = await probe.ambience.toggle();
        sync();
        showToast(on ? '背景音已开启 · BGM ON' : '背景音已关闭 · BGM OFF');
      } catch (err) {
        sync();
        showToast('背景音启动失败 · 请检查音乐文件');
      } finally {
        soundBtn.dataset.busy = '';
      }
    });

    window.addEventListener('bgm-track', (e) => {
      const d = e.detail || {};
      sync();
      if (d.title) showToast(d.playing === false ? `已选 · ${d.short || d.title} · 点击背景音开启` : `背景音 · ${d.title}`);
    });

    const stepBgm = async (dir) => {
      if (!probe || bgmBusy) return;
      bgmBusy = true;
      try {
        await probe.ambience.step(dir);
        sync();
      } catch (err) {
        sync();
        showToast('背景音切换失败 · 请检查音乐文件');
      } finally {
        bgmBusy = false;
      }
    };
    const prev = $('mBgmPrev'); if (prev) prev.addEventListener('click', () => stepBgm(-1));
    const next = $('mBgmNext'); if (next) next.addEventListener('click', () => stepBgm(1));

    const zoomIn = $('mZoomIn'); if (zoomIn) zoomIn.addEventListener('click', () => { const b = $('zoomIn'); if (b) b.click(); });
    const zoomOut = $('mZoomOut'); if (zoomOut) zoomOut.addEventListener('click', () => { const b = $('zoomOut'); if (b) b.click(); });
    const reset = $('mReset'); if (reset) reset.addEventListener('click', () => { if (probe) { probe.reset(); sync(); } });
    const mClear = $('mClear'); if (mClear) mClear.addEventListener('click', () => { if (probe) { probe.clear(); sync(); } });

    const skip = $('mBriefSkip');
    if (skip) skip.addEventListener('click', () => { if (!probe) return; probe.briefing.skip(); sync(); });
    document.querySelectorAll('#mBrief .m-lang-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!probe) return;
        probe.briefing.setLanguage(btn.dataset.mlang);
        sync();
      });
    });
  }

  // The mobile stylesheet is media-query scoped; these nodes still exist on
  // desktop but are display:none, so bindings are harmless there.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
  waitForApp();
})();
