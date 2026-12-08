import { getChannels, getSettings, checkChannel, addChannel, watchUrl, MIN_INTERVAL_SEC } from './yt.js';
import { t, loadLang } from './i18n.js';

const ALARM = 'checkLive';
const CONCURRENCY = 4;
let running = null; // promise of the check in progress, so runs never overlap

// ---------- scheduling ----------

/**
 * (Re)starts the timer so the next automatic check runs exactly one interval from now.
 * Called after every full check (automatic or "Check now"), so the countdown always restarts
 * from the latest "Updated" time. The period is a fallback if a run is ever lost.
 */
async function schedule() {
  const { intervalSec } = await getSettings();
  const minutes = Math.max(intervalSec, MIN_INTERVAL_SEC) / 60;
  await chrome.alarms.create(ALARM, { delayInMinutes: minutes, periodInMinutes: minutes });
  const alarm = await chrome.alarms.get(ALARM);
  await chrome.storage.local.set({ nextCheck: alarm?.scheduledTime || 0 });
}

chrome.runtime.onInstalled.addListener(() => { setupConsentRule(); setupContextMenu(); schedule(); checkAll(); });
chrome.runtime.onStartup.addListener(() => { schedule(); checkAll(); });
// Every time the worker wakes up, make sure the alarm still exists.
chrome.alarms.get(ALARM).then((a) => { if (!a) schedule(); });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) checkAll(); });

// Only a changed interval restarts the timer (size, width, notify… do not).
chrome.storage.onChanged.addListener((changes, area) => {
  const c = area === 'local' && changes.settings;
  if (c && c.oldValue?.intervalSec !== c.newValue?.intervalSec) schedule();
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.action === 'checkNow') {
    checkAll(msg.ids).then(() => sendResponse({ ok: true }));
    return true; // keep the channel open for the async reply
  }
  if (msg.action === 'testNotify') {
    sendTestNotification().then(sendResponse, (err) => sendResponse({ error: String(err.message || err) }));
    return true;
  }
  if (msg.action === 'export') {
    exportChannels().then(sendResponse, (err) => sendResponse({ error: String(err.message || err) }));
    return true;
  }
});

// Export runs here, not in the popup: the 'Save as' dialog would close the popup and cancel the save.
async function exportChannels() {
  const channels = await getChannels();
  const readable = (url) => { try { return decodeURI(url); } catch { return url; } }; // @TUIT%C3%8AN… → @TUITÊN…
  const text = channels.map((c) => `${c.name},${readable(c.url)}`).join('\r\n'); // CRLF: opens cleanly in Notepad
  await chrome.downloads.download({
    url: 'data:text/plain;charset=utf-8,' + encodeURIComponent(text),
    filename: 'ListURL.txt',
    saveAs: true, // always ask where to save
  });
  return { count: channels.length };
}

// ---------- EU cookie consent ----------

// In the EU, YouTube redirects cookie-less requests to consent.youtube.com. Sending the
// "reject all" consent cookie (SOCS=CAI) on this extension's own requests skips that page.
// Scoped by initiator, so the user's own browsing and other extensions are untouched.
const CONSENT_RULE = 1;
function setupConsentRule() {
  chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [CONSENT_RULE],
    addRules: [{
      id: CONSENT_RULE,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [{ header: 'cookie', operation: 'set', value: 'SOCS=CAI' }],
      },
      condition: {
        initiatorDomains: [chrome.runtime.id],
        requestDomains: ['youtube.com'],
        resourceTypes: ['xmlhttprequest', 'other'],
      },
    }],
  });
}

// ---------- right-click "Add to Live Checker" on YouTube ----------

const MENU = 'addChannel';
async function setupContextMenu() {
  await loadLang();
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU,
      title: t('ctxAdd'),
      contexts: ['page', 'link'], // the page itself (channel / video) or a link to one
      documentUrlPatterns: ['https://www.youtube.com/*'],
    });
  });
}

// Keep the menu title in the chosen language.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area === 'sync' && changes.lang) {
    await loadLang();
    chrome.contextMenus.update(MENU, { title: t('ctxAdd') });
  }
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== MENU) return;
  await loadLang();
  const target = info.linkUrl || info.pageUrl;
  let title, message = '';
  try {
    const { added, channel } = await addChannel(target);
    title = added ? t('ctxAdded') : t('ctxDup');
    message = channel.name;
    if (added) checkAll([channel.id]);
  } catch (err) {
    title = t('ctxFailed');
    message = t(err.message);
  }
  chrome.notifications.create(`added|${Date.now()}`, {
    type: 'basic', iconUrl: 'images/icon128.png', title, message, priority: 0,
  });
});

// ---------- checking ----------

function checkAll(ids) {
  if (running) return running.then(() => checkAll(ids));
  running = runCheck(ids).finally(() => { running = null; });
  return running;
}

async function runCheck(ids) {
  const channels = (await getChannels()).filter((c) => !ids || ids.includes(c.id));
  const full = !ids; // a full run (timer or 'Check now'); a partial run only checks newly added channels
  if (!channels.length) {
    if (full) await schedule();
    return updateBadge();
  }
  if (full) await chrome.storage.local.set({ checking: true });

  const results = {};
  const queue = [...channels];
  const worker = async () => {
    for (let ch; (ch = queue.shift()); ) {
      try {
        results[ch.id] = { ...(await checkChannel(ch)), checkedAt: Date.now() };
      } catch (err) {
        results[ch.id] = { state: 'error', error: String(err.message || err), checkedAt: Date.now() };
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  } catch (err) {
    if (full) await chrome.storage.local.set({ checking: false });
    throw err;
  }

  // Merge with the latest stored status (channels may have changed meanwhile).
  const { status: prev = {} } = await chrome.storage.local.get('status');
  const current = new Set((await getChannels()).map((c) => c.id));
  const status = Object.fromEntries(Object.entries(prev).filter(([id]) => current.has(id)));
  const { notify } = await getSettings();

  for (const ch of channels) {
    if (!current.has(ch.id)) continue;
    const r = results[ch.id];
    const old = prev[ch.id];
    // A failed request keeps the last known state; it just gets flagged.
    status[ch.id] = r.state === 'error' && old && old.state !== 'error' ? { ...old, error: r.error, checkedAt: r.checkedAt } : r;
    if (notify && r.state === 'live' && old && old.state !== 'live' && old.state !== 'error') {
      await loadLang();
      showNotification(ch, r);
    }
  }

  // Status, 'Updated' time and the next timer are written together, so the popup always shows
  // a consistent picture: Updated = just now, next check = exactly one interval later.
  await chrome.storage.local.set(full ? { status, lastCheck: Date.now(), checking: false } : { status });
  if (full) await schedule();
  await updateBadge(status);
}

async function updateBadge(status) {
  if (!status) ({ status = {} } = await chrome.storage.local.get('status'));
  const live = Object.values(status).filter((s) => s.state === 'live').length;
  await chrome.action.setBadgeBackgroundColor({ color: '#e00' });
  await chrome.action.setBadgeText({ text: live ? String(live) : '' });
}

// ---------- notifications ----------

function showNotification(ch, r) {
  chrome.notifications.create(`live|${r.videoId}|${Date.now()}`, {
    type: 'basic',
    iconUrl: 'images/icon128.png',
    title: t('notifTitle', { name: ch.name }),
    message: r.title || '',
    priority: 2,
  });
}

/**
 * Settings → Test: shows a notification right away. Uses a channel that is live now when there is one,
 * so clicking it opens the stream exactly like a real alert.
 */
async function sendTestNotification() {
  await loadLang();
  const level = await new Promise((resolve) => chrome.notifications.getPermissionLevel(resolve));
  if (level !== 'granted') return { blocked: true };
  const [channels, { status = {} }] = await Promise.all([getChannels(), chrome.storage.local.get('status')]);
  const live = channels.find((c) => status[c.id]?.state === 'live');
  await chrome.notifications.create(live ? `live|${status[live.id].videoId}|${Date.now()}` : `test|${Date.now()}`, {
    type: 'basic',
    iconUrl: 'images/icon128.png',
    title: t('testTitle'),
    message: live ? `${t('notifTitle', { name: live.name })} — ${status[live.id].title || ''}` : t('testMsg'),
    priority: 2,
  });
  return { ok: true };
}

chrome.notifications.onClicked.addListener((id) => {
  const [kind, videoId] = id.split('|');
  if (kind === 'live' && videoId) chrome.tabs.create({ url: watchUrl(videoId) });
  chrome.notifications.clear(id);
});
