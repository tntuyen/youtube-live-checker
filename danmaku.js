// Runs on YouTube watch pages. Receives chat messages from chat-frame.js and flies them
// right-to-left over the player ("danmaku"), in lanes so they never overlap.
(() => {
  'use strict';

  const DEFAULTS = { enabled: true, speed: 'm', size: 'm', opacity: 0.9, area: 'q', author: true };
  const CROSS_SEC = { s: 12, m: 8, l: 5 };          // seconds to cross the full player width
  const FONT_RATIO = { s: 0.04, m: 0.05, l: 0.065 }; // font size relative to player height
  const AREA = { q: 0.25, t: 1 / 3, h: 0.5, f: 1 };          // share of the player height (from the top) used for lanes
  const LANE_GAP = 1.45;          // lane height = font size × this
  const GAP_PX = 24;              // min horizontal gap between two messages in one lane
  const TOP_PAD = 10;             // space above the first lane so it does not touch the player edge
  const BOTTOM_RESERVE = 64;      // keep the player controls readable
  const MAX_ON_SCREEN = 90;
  const MAX_QUEUE = 40;
  const STALE_MS = 3000;          // a message that waited longer than this is dropped
  const TEXT = {
    vi: { toggle: 'Bật/tắt chat bay (Live Checker)', member: 'Thành viên mới' },
    en: { toggle: 'Toggle flying chat (Live Checker)', member: 'New member' },
    'zh-TW': { toggle: '開關彈幕 (Live Checker)', member: '新會員' },
    ko: { toggle: '플라잉 채팅 켜기/끄기 (Live Checker)', member: '새 멤버' },
    ja: { toggle: '弾幕のオン/オフ (Live Checker)', member: '新規メンバー' },
    de: { toggle: 'Fliegenden Chat ein/aus (Live Checker)', member: 'Neues Mitglied' },
  };
  // stored choice, else the browser language (same rule as i18n.js detectLang)
  const pickLang = (l) => {
    if (TEXT[l]) return l;
    const ui = chrome.i18n.getUILanguage().toLowerCase();
    if (ui.startsWith('zh')) return 'zh-TW';
    return TEXT[ui.split('-')[0]] ? ui.split('-')[0] : 'en';
  };

  let settings = { ...DEFAULTS };
  let lang = 'vi';
  let player = null;
  let layer = null;
  let lanes = [];  // per lane: time (ms) when a new message may enter
  let queue = [];
  let size = { w: 0, h: 0, font: 20, laneH: 29, speed: 100 };
  let recent = new Set(); // message ids already shown (YouTube's chat and our hidden one can overlap)

  // ---------- settings ----------

  chrome.storage.local.get('danmaku').then(({ danmaku }) => { settings = { ...DEFAULTS, ...danmaku }; apply(); });
  chrome.storage.sync.get('lang').then((r) => { lang = pickLang(r.lang); });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area === 'local' && c.danmaku) {
      const old = settings;
      settings = { ...DEFAULTS, ...c.danmaku.newValue };
      // Messages already flying were laid out for the old speed / size / area: restart cleanly so
      // the change shows at once (opacity, names and on/off apply to them directly).
      if (['speed', 'size', 'area'].some((k) => old[k] !== settings[k])) clear();
      apply();
    }
    if (area === 'sync' && c.lang) { lang = pickLang(c.lang.newValue); updateButton(); }
  });

  function apply() {
    if (layer) {
      layer.style.opacity = settings.opacity;
      layer.hidden = !settings.enabled;
      if (!settings.enabled) clear();
    }
    measure();
    updateButton();
  }

  // ---------- player layer ----------

  function ensureLayer() {
    const p = document.getElementById('movie_player');
    if (!p) return false;
    if (p !== player || !layer?.isConnected) {
      player = p;
      layer?.remove();
      layer = document.createElement('div');
      layer.className = 'ylc-dm-layer';
      player.appendChild(layer);
      new ResizeObserver(measure).observe(player);
      apply();
    }
    ensureButton();
    return true;
  }

  function measure() {
    if (!player) return;
    const w = player.clientWidth;
    const h = player.clientHeight;
    const font = Math.max(14, Math.round(h * FONT_RATIO[settings.size]));
    const laneH = Math.round(font * LANE_GAP);
    const usable = Math.min(h * (AREA[settings.area] || AREA.q), h - BOTTOM_RESERVE) - TOP_PAD;
    const count = Math.max(1, Math.floor(usable / laneH));
    size = { w, h, font, laneH, speed: w / CROSS_SEC[settings.speed] };
    if (layer) layer.style.setProperty('--ylc-font', `${font}px`);
    lanes = Array.from({ length: count }, (_, i) => lanes[i] || 0);
    layer?.classList.toggle('ylc-dm-noauthor', !settings.author);
  }

  function clear() {
    queue = [];
    layer?.replaceChildren();
    lanes = lanes.map(() => 0);
  }

  // ---------- rendering ----------

  function el(tag, cls, txt) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt) e.textContent = txt;
    return e;
  }

  function body(parts) {
    const span = el('span', 'ylc-dm-text');
    for (const p of parts) {
      if (p.img) {
        const img = el('img', 'ylc-dm-emoji');
        img.src = p.img;
        img.alt = p.alt;
        span.append(img);
      } else span.append(p.t);
    }
    return span;
  }

  function build(msg) {
    const item = el('div', `ylc-dm-item ylc-dm-${msg.kind}`);
    if (msg.kind === 'paid') {
      item.style.setProperty('--ylc-paid', msg.color || '#ffca28');
      item.append(el('span', 'ylc-dm-author', `${msg.author} · ${msg.amount}`));
    } else if (msg.kind === 'member') {
      item.append(el('span', 'ylc-dm-author', `${msg.author} · ${msg.note || TEXT[lang].member}`));
    } else {
      if (msg.role) item.classList.add(`ylc-dm-role-${msg.role}`);
      item.append(el('span', 'ylc-dm-author', msg.author));
    }
    if (msg.parts.length) item.append(body(msg.parts));
    return item;
  }

  /** Places waiting messages into free lanes; anything that cannot fit soon is dropped. */
  function pump() {
    if (!queue.length || !layer || layer.hidden) return;
    const now = performance.now();
    queue = queue.filter((q) => now - q.at < STALE_MS);
    while (queue.length && layer.childElementCount < MAX_ON_SCREEN) {
      const lane = lanes.findIndex((free) => free <= now);
      if (lane < 0) return;
      launch(queue.shift().msg, lane, now);
    }
  }

  function launch(msg, lane, now) {
    const item = build(msg);
    item.style.top = `${TOP_PAD + lane * size.laneH}px`;
    layer.append(item);
    const w = item.offsetWidth;
    const distance = size.w + w;
    const duration = (distance / size.speed) * 1000;
    // The lane frees up once this message has fully entered, plus a gap. Constant px/s speed
    // means a later message can never catch up with this one.
    lanes[lane] = now + ((w + GAP_PX) / size.speed) * 1000;
    item.animate(
      [{ transform: `translateX(${size.w}px)` }, { transform: `translateX(${-w}px)` }],
      { duration, easing: 'linear' },
    ).onfinish = () => item.remove();
  }

  setInterval(pump, 100);

  // ---------- messages from the chat iframe ----------

  window.addEventListener('message', (e) => {
    if (e.origin !== 'https://www.youtube.com' || e.source === window || e.data?.type !== 'ylc-chat') return;
    if (!ensureLayer() || !settings.enabled) return;
    const at = performance.now();
    for (const msg of e.data.messages) {
      if (msg.id && recent.has(msg.id)) continue;
      if (msg.id) recent.add(msg.id);
      queue.push({ msg, at });
    }
    if (recent.size > 3000) recent = new Set([...recent].slice(-1000));
    if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE); // keep the newest
    pump();
  });

  // YouTube is a single-page app: drop everything when the video changes.
  document.addEventListener('yt-navigate-finish', () => { clear(); syncSource(); });

  // ---------- hidden chat source ----------
  // When the user closes the chat panel, YouTube unloads its chat iframe (about:blank) and the
  // messages stop. While that happens on a live stream, load the chat in a hidden iframe of our
  // own; chat-frame.js runs there too. Removed again as soon as YouTube's chat is back.

  let source = null;

  function nativeChatOpen() {
    const frame = document.querySelector('ytd-live-chat-frame');
    if (!frame || frame.hasAttribute('collapsed')) return false;
    try { return /\/live_chat\?/.test(frame.querySelector('iframe')?.contentWindow.location.href || ''); } catch { return false; }
  }

  function syncSource() {
    const onWatch = location.pathname === '/watch' || location.pathname.startsWith('/live/');
    const videoId = onWatch && document.querySelector('ytd-watch-flexy')?.getAttribute('video-id');
    const live = !!document.querySelector('#movie_player .ytp-time-display.ytp-live');
    const want = settings.enabled && live && videoId && !nativeChatOpen() ? videoId : null;
    if (source && source.dataset.video === want) return;
    source?.remove();
    source = null;
    if (!want) return;
    source = document.createElement('iframe');
    source.className = 'ylc-dm-source';
    source.dataset.video = want;
    source.src = `https://www.youtube.com/live_chat?v=${encodeURIComponent(want)}`;
    source.tabIndex = -1;
    source.setAttribute('aria-hidden', 'true');
    document.body.append(source);
  }

  setInterval(syncSource, 2000);

  // ---------- toggle button in the player controls ----------

  const SVG_NS = 'http://www.w3.org/2000/svg';
  function ensureButton() {
    const controls = player?.querySelector('.ytp-right-controls');
    if (!controls || controls.querySelector('.ylc-dm-toggle')) return;
    const btn = document.createElement('button');
    btn.className = 'ytp-button ylc-dm-toggle';
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 36 36');
    // speech bubble with two "flying" lines
    for (const d of ['M9 11h18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9l-5 4v-4H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z', 'M12 16h12', 'M12 20h8']) {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      svg.append(path);
    }
    // red "on" bar like the CC button (own element: YouTube hides ::after on its pressed buttons)
    btn.append(svg, Object.assign(document.createElement('span'), { className: 'ylc-dm-bar' }));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      chrome.storage.local.set({ danmaku: { ...settings, enabled: !settings.enabled } });
    });
    controls.prepend(btn);
    updateButton();
  }

  function updateButton() {
    const btn = player?.querySelector('.ylc-dm-toggle');
    if (!btn) return;
    btn.setAttribute('aria-pressed', String(settings.enabled));
    btn.title = TEXT[lang].toggle;
    btn.setAttribute('aria-label', TEXT[lang].toggle);
  }
})();
