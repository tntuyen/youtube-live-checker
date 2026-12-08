// Fake chrome.* for rendering the real popup with sample data.
// Query: ?lang=en&dark=1&view=main|settings|danmaku&size=m
(() => {
  const q = new URLSearchParams(location.search);
  const now = Date.now();
  const min = 60e3;

  const PALETTE = [['#ff6b6b', '#c92a2a'], ['#4dabf7', '#1864ab'], ['#69db7c', '#2b8a3e'], ['#ffd43b', '#e67700'],
    ['#da77f2', '#862e9c'], ['#ff922b', '#d9480f'], ['#38d9a9', '#087f5b'], ['#748ffc', '#364fc7'], ['#f783ac', '#a61e4d']];
  const avatar = (text, i) => {
    const [a, b] = PALETTE[i % PALETTE.length];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><text x="32" y="42" text-anchor="middle" font-family="Segoe UI, Arial" font-weight="700" font-size="26" fill="#fff">${text}</text></svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  };

  // Sample channels (all names invented)
  const CH = [
    ['Pixel Forge', 'PF', 'live', 'Speedrun night — any% world record attempts', 95, 48200],
    ['Lofi Harbor', 'LH', 'live', 'beats to study and relax to 24/7', 1430, 12600],
    ['Chef Minh', 'CM', 'live', 'Phở from scratch — 12 hour broth, Q&A', 52, 3900],
    ['Aurora Esports', 'AE', 'live', 'Grand Final — Day 3', 188, 156000],
    ['Night Owl Talk', 'NO', 'upcoming', 'Friday late show', 0, 0, 42],
    ['Studio Kumo', 'SK', 'upcoming', 'Acoustic cover session', 0, 0, 180],
    ['Retro Garage', 'RG', 'offline'],
    ['Mountain Diaries', 'MD', 'offline'],
    ['Code & Coffee', 'CC', 'offline'],
    ['Tiny Kitchen', 'TK', 'offline'],
    ['Deep Space Lab', 'DS', 'offline'],
    ['Street Piano', 'SP', 'offline'],
  ];
  // next 20:00 local time (a natural evening slot for the upcoming stream)
  const at20 = () => { const d = new Date(); d.setHours(20, 0, 0, 0); if (d <= new Date()) d.setDate(d.getDate() + 1); return +d; };
  const channels = [];
  const status = {};
  CH.forEach(([name, ini, state, title, startedMin, viewers, inMin], i) => {
    const id = `c${i}`;
    channels.push({ id, url: `https://www.youtube.com/@${name.replace(/\W/g, '').toLowerCase()}`, name, channelId: `UC${i}`, avatar: avatar(ini, i) });
    status[id] = state === 'live'
      ? { state, videoId: `v${i}`, title, startedAt: now - startedMin * min, viewers, checkedAt: now }
      : state === 'upcoming'
        ? { state, videoId: `v${i}`, title, startedAt: inMin > 60 ? at20() : now + inMin * min, checkedAt: now }
        : { state: 'offline', checkedAt: now };
  });

  const local = {
    channels, status, lastCheck: now - 20e3, nextCheck: now + 40e3, checking: false,
    settings: { intervalSec: 60, notify: true, size: q.get('size') || 'm', width: null },
    danmaku: { enabled: true, speed: 'm', size: 'm', opacity: 0.85, area: 't', author: true },
    collapsed: {},
  };
  const sync = { lang: q.get('lang') || 'en', darkMode: q.get('dark') === '1' };

  const area = (store) => ({
    get: async (keys) => {
      if (keys == null) return { ...store };
      const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      return Object.fromEntries(list.filter((k) => k in store).map((k) => [k, structuredClone(store[k])]));
    },
    set: async (obj) => { Object.assign(store, obj); },
  });
  window.chrome = {
    storage: { local: area(local), sync: area(sync), onChanged: { addListener() {} } },
    runtime: { sendMessage: async () => ({}), id: 'mock' },
    tabs: { query: async () => [], create() {} },
    i18n: { getUILanguage: () => 'en-US' },
  };

  // Open the requested view once the popup has rendered
  const view = q.get('view');
  if (view && view !== 'main') {
    setTimeout(() => {
      document.getElementById('settingsBtn').click();
      if (view === 'danmaku') document.getElementById('dmOpenBtn').click();
    }, 300);
  }
})();
