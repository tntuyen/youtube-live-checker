import {
  getChannels, saveChannels, getSettings, normalizeUrl, resolveChannel, addChannel,
  watchUrl, MIN_INTERVAL_SEC,
} from './yt.js';
import { t, loadLang, setLang, getLang, locale, translateDom } from './i18n.js';

const $ = (id) => document.getElementById(id);
const views = { main: $('mainView'), add: $('addView'), settings: $('settingsView'), danmaku: $('danmakuView') };
const list = $('channelList');

let channels = [];
let status = {};
let lastCheck = 0;
let nextCheck = 0;
let editing = false;
let filter = '';
let sortByViewers = false; // temporary view option: not saved, the next popup opens in the edit-mode order

// ---------- icons (Lucide-style line icons, constant markup) ----------

const ICONS = {
  radio: '<path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"/><path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5"/><circle cx="12" cy="12" r="2"/><path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/><path d="M19.1 4.9C23 8.8 23 15.1 19.1 19"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  pencil: '<path d="M21.17 6.81a1 1 0 0 0-3.98-3.98L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/>',
  sliders: '<path d="M20 7h-9"/><path d="M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  back: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  grip: '<circle cx="9" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="18" r="1"/>',
  eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  minus: '<path d="M5 12h14"/>',
  loader: '<path d="M21 12a9 9 0 1 1-6.22-8.56"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  bell: '<path d="M10.27 21a2 2 0 0 0 3.46 0"/><path d="M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  sort: '<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="M11 4h10"/><path d="M11 8h7"/><path d="M11 12h4"/>',
};

const svgMarkup = (name) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
function icon(name) {
  const i = document.createElement('i');
  i.dataset.icon = name;
  i.innerHTML = svgMarkup(name);
  return i;
}
document.querySelectorAll('i[data-icon]').forEach((i) => { i.innerHTML = svgMarkup(i.dataset.icon); });

// ---------- view switching ----------

function show(name) {
  for (const [k, v] of Object.entries(views)) v.hidden = k !== name;
}
document.querySelectorAll('.back').forEach((b) => b.addEventListener('click', () => show(b.dataset.back || 'main')));
$('addBtn').addEventListener('click', async () => {
  show('add');
  const input = $('channelInput');
  // On a YouTube channel/video tab, pre-fill its link; otherwise leave the box for manual entry.
  if (!input.value.trim()) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    if (tab?.url && /^https:\/\/www\.youtube\.com\/(@|channel\/|c\/|user\/|watch\?|live\/|shorts\/)/.test(tab.url)) {
      input.value = normalizeUrl(tab.url);
    }
  }
  input.focus();
  input.select();
});
$('settingsBtn').addEventListener('click', () => { show('settings'); updateChannelCount(); });
$('dmOpenBtn').addEventListener('click', () => show('danmaku'));

// ---------- state ----------

async function load() {
  channels = await getChannels();
  const local = await chrome.storage.local.get(['status', 'lastCheck', 'nextCheck', 'checking', 'collapsed']);
  status = local.status || {};
  collapsed = local.collapsed || {};
  lastCheck = local.lastCheck || 0;
  nextCheck = local.nextCheck || 0;
  setChecking(local.checking);
  render();
}

chrome.storage.onChanged.addListener((c, area) => {
  if (area !== 'local') return;
  if (c.channels) channels = c.channels.newValue || [];
  if (c.status) status = c.status.newValue || {};
  if (c.lastCheck) { lastCheck = c.lastCheck.newValue || 0; updateStatusBar(); }
  if (c.nextCheck) { nextCheck = c.nextCheck.newValue || 0; updateStatusBar(); }
  if (c.checking) setChecking(c.checking.newValue);
  if (c.channels || c.status) render();
});

// Folded list sections ({ secLive: true, ... }), kept across popup openings.
let collapsed = {};
function toggleSection(key) {
  collapsed = { ...collapsed, [key]: !collapsed[key] };
  chrome.storage.local.set({ collapsed });
  render();
}

let checking = false;
function setChecking(on) {
  checking = !!on;
  $('refreshBtn').classList.toggle('spin', checking);
  updateStatusBar();
}

function ago(time) {
  const s = Math.max(0, Math.round((Date.now() - time) / 1000));
  if (s < 10) return t('justNow');
  if (s < 60) return t('secAgo', { n: s });
  if (s < 3600) return t('minAgo', { n: Math.floor(s / 60) });
  return new Date(time).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
}

const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// 'Updated 12s ago · next check in 0:48' — ticks every second, driven by the worker's timer.
function updateStatusBar() {
  $('statusDot').classList.toggle('busy', checking);
  let text = checking ? t('checking') : lastCheck ? t('updated', { t: ago(lastCheck) }) : t('never');
  if (!checking && nextCheck) text += t('nextIn', { t: mmss(nextCheck - Date.now()) });
  $('lastCheck').textContent = text;
}
setInterval(updateStatusBar, 1000);

// If the background worker does not answer, it failed to start (usually: extension not reloaded after an update).
const checkNow = (ids) => chrome.runtime.sendMessage({ action: 'checkNow', ids }).catch(() => toast(t('workerDown'), 6000));
$('refreshBtn').addEventListener('click', () => checkNow());

// ---------- rendering ----------

const fmt = (n) => new Intl.NumberFormat(locale()).format(n);
const fmtCompact = (n) => new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(n);

function duration(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  return m < 60 ? t('durMin', { n: m }) : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

function upcomingText(time) {
  if (!time) return t('soon');
  const diff = time - Date.now();
  if (diff <= 0) return t('startingSoon');
  if (diff < 3600e3) return t('inMin', { n: Math.ceil(diff / 60000) });
  if (diff < 86400e3) return t('atTime', { t: new Date(time).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) });
  return new Date(time).toLocaleString(locale(), { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function avatarImg(ch) {
  const img = el('img', 'avatar');
  img.src = ch.avatar || 'images/icon48.png';
  img.alt = '';
  img.loading = 'lazy';
  img.onerror = () => { img.src = 'images/icon48.png'; };
  return img;
}

function render() {
  const q = filter.toLowerCase();
  const shown = channels.filter((c) => !q || c.name.toLowerCase().includes(q));
  const stateOf = (c) => status[c.id]?.state;
  const live = channels.filter((c) => stateOf(c) === 'live').length;

  // Header summary
  const summary = $('summary');
  summary.replaceChildren();
  if (live) {
    const lc = el('span', 'live-count');
    lc.append(el('span', 'pulse'), t('summaryLive', { n: live }));
    summary.append(lc, t('summaryCount', { n: channels.length }));
  } else {
    summary.textContent = channels.length ? t('summaryNone', { n: channels.length }) : t('summaryEmpty');
  }

  $('empty').hidden = channels.length > 0;
  $('searchBox').hidden = channels.length < 10;
  $('editHint').hidden = !editing;
  $('editBtn').classList.toggle('active', editing);
  document.body.classList.toggle('editing', editing);

  const items = [];
  if (editing) {
    items.push(...shown.map(row));
  } else {
    const liveNow = shown.filter((c) => stateOf(c) === 'live');
    if (sortByViewers) liveNow.sort((a, b) => (status[b.id].viewers || 0) - (status[a.id].viewers || 0));
    const groups = [
      ['secLive', liveNow],
      ['secUpcoming', shown.filter((c) => stateOf(c) === 'upcoming')],
      ['secOffline', shown.filter((c) => !['live', 'upcoming'].includes(stateOf(c)))],
    ];
    const multi = groups.filter(([, g]) => g.length).length > 1;
    for (const [key, group] of groups) {
      if (!group.length) continue;
      const labelled = multi || key !== 'secOffline';
      const folded = labelled && collapsed[key] && !q; // a search always shows every match
      if (labelled) {
        const h = el('li', `section-label${folded ? ' folded' : ''}`);
        const toggle = el('button', 'section-toggle');
        toggle.setAttribute('aria-expanded', String(!folded));
        toggle.append(icon('chevron'), t(key), el('span', 'count', String(group.length)));
        toggle.addEventListener('click', () => toggleSection(key));
        h.append(toggle);
        if (key === 'secLive' && group.length > 1 && !folded) h.append(sortButton());
        items.push(h);
      }
      if (!folded) items.push(...group.map(row));
    }
  }
  const scroll = list.scrollTop;
  list.replaceChildren(...items);
  list.scrollTop = scroll;
}

function row(ch) {
  const s = status[ch.id];
  const state = s?.state || 'pending';
  const li = el('li', `ch ${state}`);
  li.dataset.id = ch.id;

  // One compact line per channel: [grip] avatar · name · stream title … stats
  if (editing) {
    li.draggable = true;
    const handle = el('span', 'handle');
    handle.append(icon('grip'));
    li.append(handle);
  }
  const info = el('div', 'info');
  const name = el('span', 'name', ch.name);
  info.append(name);
  const isStream = !editing && (state === 'live' || state === 'upcoming');
  if (isStream && s.title) info.append(el('span', 'sub', s.title));
  else if (!s) info.append(el('span', 'sub', t('checking')));
  else if (state === 'error') info.append(el('span', 'sub', t('error', { e: t(s.error) })));
  li.append(avatarImg(ch), info);

  if (isStream) {
    const meta = el('span', 'meta');
    if (state === 'live') {
      // Duration · 👁 viewers (icon instead of a word, so it always fits)
      if (s.startedAt) meta.append(duration(Date.now() - s.startedAt));
      if (s.startedAt && s.viewers) meta.append(' · ');
      if (s.viewers) meta.append(icon('eye'), fmtCompact(s.viewers));
    } else {
      meta.textContent = upcomingText(s.startedAt);
    }
    if (meta.textContent) li.append(meta);
  }
  if (s?.error && state !== 'error') li.append(staleNote(s));

  if (editing) {
    name.title = t('renameTip');
    name.addEventListener('click', () => rename(ch, name));
    const del = el('button', 'del');
    del.title = t('deleteTip');
    del.append(icon('trash'));
    del.addEventListener('click', () => removeChannel(ch, del));
    li.append(del);
    addDrag(li);
    return li;
  }
  if (!isStream) {
    const openIcon = el('span', 'open-icon');
    openIcon.append(icon('external'));
    li.append(openIcon);
  }
  li.title = isStream
    ? [ch.name, s.title, s.viewers ? t('viewersLong', { n: fmt(s.viewers) }) : ''].filter(Boolean).join('\n')
    : ch.url;

  // Middle-click or Ctrl+click opens in a background tab and keeps the popup open.
  const open = (e) => {
    if (e.button === 2) return;
    const url = s?.videoId && isStream ? watchUrl(s.videoId) : ch.url;
    chrome.tabs.create({ url, active: !(e.ctrlKey || e.metaKey || e.button === 1) });
  };
  li.addEventListener('click', open);
  li.addEventListener('auxclick', open);
  return li;
}

function sortButton() {
  const b = el('button', `sort-btn${sortByViewers ? ' on' : ''}`);
  b.title = t('sortTip');
  b.append(icon('sort'), el('span', null, t('sortViewers')));
  b.addEventListener('click', () => { sortByViewers = !sortByViewers; render(); });
  return b;
}

function staleNote(s) {
  const w = el('span', 'warn');
  w.title = t('staleTip', { e: t(s.error) });
  w.append(icon('alert'));
  return w;
}

$('editBtn').addEventListener('click', () => { editing = !editing; render(); });
$('search').addEventListener('input', (e) => { filter = e.target.value.trim(); render(); });

// Re-render every 30 s so live durations stay current.
setInterval(() => { if (!editing) render(); }, 30000);

// ---------- channel edits (always re-read storage first, so background writes are not lost) ----------

async function updateChannels(fn) {
  const fresh = await getChannels();
  const next = fn(fresh) || fresh;
  await saveChannels(next);
}

function rename(ch, nameEl) {
  const input = el('input', 'rename');
  input.value = ch.name;
  nameEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (save && v && v !== ch.name) {
      await updateChannels((all) => { const c = all.find((x) => x.id === ch.id); if (c) c.name = v; });
    } else render();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

function removeChannel(ch, btn) {
  // Two-step delete instead of a confirm() dialog.
  if (!btn.classList.contains('confirm')) {
    btn.classList.add('confirm');
    btn.replaceChildren(icon('trash'), t('confirmDelete'));
    setTimeout(() => { btn.classList.remove('confirm'); btn.replaceChildren(icon('trash')); }, 3000);
    return;
  }
  updateChannels((all) => all.filter((c) => c.id !== ch.id));
  toast(t('deleted', { name: ch.name }));
}

let dragId = null;
function addDrag(li) {
  li.addEventListener('dragstart', (e) => {
    dragId = li.dataset.id;
    e.dataTransfer.effectAllowed = 'move';
    li.classList.add('dragging');
  });
  li.addEventListener('dragend', () => { dragId = null; li.classList.remove('dragging'); });
  li.addEventListener('dragover', (e) => {
    if (!dragId || dragId === li.dataset.id) return;
    e.preventDefault();
    const after = e.offsetY > li.offsetHeight / 2;
    li.classList.toggle('drop-after', after);
    li.classList.toggle('drop-before', !after);
  });
  li.addEventListener('dragleave', () => li.classList.remove('drop-after', 'drop-before'));
  li.addEventListener('drop', (e) => {
    e.preventDefault();
    const after = li.classList.contains('drop-after');
    li.classList.remove('drop-after', 'drop-before');
    const from = dragId, to = li.dataset.id;
    if (!from || from === to) return;
    updateChannels((all) => {
      const moved = all.find((c) => c.id === from);
      if (!moved) return;
      const rest = all.filter((c) => c.id !== from);
      const idx = rest.findIndex((c) => c.id === to);
      if (idx < 0) return;
      rest.splice(after ? idx + 1 : idx, 0, moved);
      return rest;
    });
  });
}

// ---------- adding ----------

const LOG_ICON = { ok: 'check', err: 'x', skip: 'minus', pending: 'loader' };
function logLine(text, kind) {
  const li = el('li', kind);
  li.append(icon(LOG_ICON[kind]), el('span', null, text));
  $('addLog').prepend(li);
  return {
    set(txt, k) {
      li.className = k;
      li.replaceChildren(icon(LOG_ICON[k]), el('span', null, txt));
    },
  };
}

$('addChannelBtn').addEventListener('click', addFromInput);
$('channelInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || !e.shiftKey && !e.target.value.includes('\n'))) {
    e.preventDefault();
    addFromInput();
  }
});

async function addFromInput() {
  const lines = $('channelInput').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (!lines.length) return;
  $('channelInput').value = '';
  const btn = $('addChannelBtn');
  btn.disabled = true;
  const added = [];

  for (const line of lines) {
    const log = logLine(line, 'pending');
    try {
      const { added: isNew, channel } = await addChannel(line);
      if (!isNew) { log.set(t('dup', { name: channel.name }), 'skip'); continue; }
      added.push(channel.id);
      log.set(t('added', { name: channel.name }), 'ok');
    } catch (err) {
      log.set(`${line}: ${t(err.message)}`, 'err');
    }
  }
  btn.disabled = false;
  if (added.length) checkNow(added);
}

// Fill in channel id / avatar for channels saved by v1.0 or imported from a file.
async function enrichMissing() {
  const queue = channels.filter((c) => !c.channelId);
  const worker = async () => {
    for (let ch; (ch = queue.shift()); ) {
      const url = normalizeUrl(ch.url);
      if (!url) continue;
      try {
        const info = await resolveChannel(url);
        await updateChannels((all) => {
          const c = all.find((x) => x.id === ch.id);
          if (!c) return;
          const keepName = c.name && c.name !== c.url;
          Object.assign(c, info, keepName ? { name: c.name } : {});
        });
      } catch { /* keep the channel as is; its status row shows any error */ }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}

// ---------- settings ----------

function toast(text, ms = 1800) {
  const box = $('toast');
  box.textContent = text;
  box.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => box.classList.remove('show'), ms);
}

function updateChannelCount() {
  $('channelCount').textContent = t('channelCount', { n: channels.length });
}

async function loadSettings() {
  const s = await getSettings();
  $('intervalInput').value = s.intervalSec;
  $('notifyInput').checked = s.notify;
  applySize(s.size);
  applyCustomSize(s.width);
  const { darkMode } = await chrome.storage.sync.get('darkMode');
  $('darkInput').checked = !!darkMode;
  document.body.classList.toggle('dark', !!darkMode);
}

async function saveSetting(patch, message = t('saved')) {
  const settings = { ...(await getSettings()), ...patch };
  await chrome.storage.local.set({ settings });
  if (message) toast(message);
}

$('intervalInput').addEventListener('change', (e) => {
  const v = Math.max(MIN_INTERVAL_SEC, Math.round(+e.target.value || 0));
  e.target.value = v;
  saveSetting({ intervalSec: v });
});
$('notifyInput').addEventListener('change', (e) =>
  saveSetting({ notify: e.target.checked }, t(e.target.checked ? 'notifyOn' : 'notifyOff')));
$('testNotifyBtn').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ action: 'testNotify' }).catch((err) => ({ error: err.message }));
  if (res?.blocked) toast(t('testBlocked'), 5000);
  else if (res?.error) toast(t('testFailed', { e: res.error }), 5000);
  else toast(t('testSent'), 6000);
});

function applySize(size) {
  document.body.classList.remove('size-s', 'size-l', 'size-xl');
  if (size !== 'm') document.body.classList.add(`size-${size}`);
  $('sizeInput').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.size === size));
}
$('sizeInput').addEventListener('click', (e) => {
  const size = e.target.closest('button')?.dataset.size;
  if (!size) return;
  applySize(size);
  applyCustomSize(null); // a preset replaces any dragged width
  saveSetting({ size, width: null });
});

$('darkInput').addEventListener('change', (e) => {
  document.body.classList.toggle('dark', e.target.checked);
  chrome.storage.sync.set({ darkMode: e.target.checked });
});

// ---------- flying chat (read by danmaku.js on YouTube pages; changes apply live) ----------

const DM_DEFAULTS = { enabled: true, speed: 'm', size: 'm', opacity: 0.9, area: 'q', author: true };

async function getDanmaku() {
  const { danmaku } = await chrome.storage.local.get('danmaku');
  return { ...DM_DEFAULTS, ...danmaku };
}

async function saveDanmaku(patch) {
  await chrome.storage.local.set({ danmaku: { ...(await getDanmaku()), ...patch } });
}

function markSegment(id, value) {
  $(id).querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.value === value));
}

async function loadDanmaku() {
  const d = await getDanmaku();
  $('dmEnabled').checked = d.enabled;
  $('dmAuthor').checked = d.author;
  markSegment('dmArea', d.area);
  markSegment('dmSpeed', d.speed);
  markSegment('dmSize', d.size);
  $('dmOpacity').value = Math.round(d.opacity * 100);
  $('dmOpacityValue').textContent = `${Math.round(d.opacity * 100)}%`;
}

$('dmEnabled').addEventListener('change', (e) => { saveDanmaku({ enabled: e.target.checked }); });
$('dmAuthor').addEventListener('change', (e) => { saveDanmaku({ author: e.target.checked }); });
for (const [id, key] of [['dmSpeed', 'speed'], ['dmSize', 'size'], ['dmArea', 'area']]) {
  $(id).addEventListener('click', (e) => {
    const value = e.target.closest('button')?.dataset.value;
    if (!value) return;
    markSegment(id, value);
    saveDanmaku({ [key]: value });
  });
}
$('dmOpacity').addEventListener('input', (e) => {
  $('dmOpacityValue').textContent = `${e.target.value}%`;
  saveDanmaku({ opacity: e.target.value / 100 });
});

// The player button can toggle it too: keep the switch in sync while the popup is open.
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.danmaku) loadDanmaku(); });

// ---------- language switch ----------

const langSwitch = $('langSwitch');
const SPARK_COLORS = {
  vi: ['#FFDE00', '#DA251D', '#ffb703'], en: ['#ffffff', '#C8102E', '#3d6bff'], 'zh-TW': ['#FFFF00', '#EE1C25', '#ffb703'],
  ko: ['#ffffff', '#CD2E3A', '#0047A0'], ja: ['#ffffff', '#BC002D', '#ffb7c5'], de: ['#FFCE00', '#DD0000', '#3a3a3a'],
};

function markLang(lang) {
  langSwitch.dataset.lang = lang;
  langSwitch.querySelectorAll('button').forEach((b, i) => {
    const on = b.dataset.lang === lang;
    // the thumb slides to the chosen cell of the 3-column grid
    if (on) langSwitch.style.cssText = `--col:${i % 3};--row:${Math.floor(i / 3)}`;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', on);
  });
}

function burst(btn, lang) {
  const box = langSwitch.getBoundingClientRect();
  const flag = btn.querySelector('.flag').getBoundingClientRect();
  const cx = flag.left + flag.width / 2 - box.left;
  const cy = flag.top + flag.height / 2 - box.top;
  for (let i = 0; i < 16; i++) {
    const s = el('span', `spark${i % 3 === 0 ? ' star' : ''}`);
    const angle = (Math.PI * 2 * i) / 16 + Math.random() * 0.4;
    const dist = 28 + Math.random() * 34;
    s.style.cssText = `left:${cx}px;top:${cy}px;--dx:${Math.cos(angle) * dist}px;--dy:${Math.sin(angle) * dist}px;`
      + `--r:${Math.round(Math.random() * 360)}deg;--s:${i % 3 === 0 ? 9 : 4 + Math.random() * 3}px;`
      + `--c:${SPARK_COLORS[lang][i % 3]};animation-delay:${Math.random() * 0.08}s`;
    s.addEventListener('animationend', () => s.remove());
    langSwitch.append(s);
  }
}

function retrigger(node, cls, ms) {
  node.classList.remove(cls);
  void node.offsetWidth; // restart the CSS animation
  node.classList.add(cls);
  clearTimeout(node[`_${cls}`]);
  node[`_${cls}`] = setTimeout(() => node.classList.remove(cls), ms);
}

langSwitch.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-lang]');
  if (!btn || btn.dataset.lang === getLang()) return;
  const lang = btn.dataset.lang;
  setLang(lang);
  markLang(lang);
  retrigger(langSwitch, 'swapped', 1200);
  retrigger(btn, 'pop', 800);
  burst(btn, lang);
  applyTexts();
  retrigger(document.body, 'lang-swap', 600);
  toast(t('langChanged'));
  await chrome.storage.sync.set({ lang });
});

function applyTexts() {
  translateDom();
  updateChannelCount();
  updateStatusBar();
  render();
}

// ---------- drag-to-resize width (left and right edges) ----------

const POPUP_MIN_W = 400, POPUP_MAX_W = 800; // min keeps channel names readable; 800 = Chrome's popup limit

function applyCustomSize(width) {
  const b = document.body.style;
  width ? b.setProperty('--w', `${width}px`) : b.removeProperty('--w');
}

for (const [id, dir] of [['resizeLeft', -1], ['resizeRight', 1]]) {
  const grip = $(id);
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    // Screen coordinates: the popup itself moves while it grows, client coordinates would drift.
    const startX = e.screenX;
    const startW = document.body.offsetWidth;
    let w = startW;
    const move = (ev) => {
      w = Math.round(Math.min(POPUP_MAX_W, Math.max(POPUP_MIN_W, startW + dir * (ev.screenX - startX))));
      applyCustomSize(w);
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      document.body.classList.remove('resizing');
      if (w !== startW) saveSetting({ width: w }, null);
    };
    document.body.classList.add('resizing');
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  });
  grip.addEventListener('dblclick', () => {
    applyCustomSize(null);
    saveSetting({ width: null }, t('widthReset'));
  });
}

// ---------- import / export: one channel per line, "name,url" (same format as v1.0) ----------

$('exportBtn').addEventListener('click', async () => {
  // The worker opens the "Save as" dialog (see exportChannels in background.js).
  const res = await chrome.runtime.sendMessage({ action: 'export' }).catch(() => null);
  if (res?.count != null) toast(t('exported', { n: res.count }));
});

$('importBtn').addEventListener('click', () => $('importFile').click());
$('importFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  toast(t('imported', { n: await importText(await file.text()) }));
});

/** Adds the channels of a "name,url" text (one per line) that are not in the list yet. Returns how many. */
async function importText(text) {
  const all = await getChannels();
  const known = new Set(all.map((c) => c.url));
  const fresh = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const cut = line.lastIndexOf(',');
    const name = cut > 0 ? line.slice(0, cut).trim() : '';
    const url = normalizeUrl(cut > 0 ? line.slice(cut + 1) : line);
    if (!url || url.includes('/watch?v=') || known.has(url)) continue;
    known.add(url);
    fresh.push({ id: crypto.randomUUID(), url, name: name || url });
  }
  if (fresh.length) {
    await saveChannels([...all, ...fresh]);
    channels = await getChannels();
    updateChannelCount();
    enrichMissing().then(() => checkNow(fresh.map((c) => c.id)));
  }
  return fresh.length;
}

// ---------- start ----------

await loadLang();
markLang(getLang());
translateDom();
await loadSettings();
await loadDanmaku();
await load();
if (channels.some((c) => !c.channelId)) enrichMissing();
// Safety net: if the last check is older than two intervals, ask the worker to check now.
if (channels.length && Date.now() - lastCheck > 2 * (await getSettings()).intervalSec * 1000) checkNow();
