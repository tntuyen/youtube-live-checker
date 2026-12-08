// Shared helpers: storage access, URL normalisation and YouTube page parsing.
// Used by both the service worker (background.js) and the popup (popup.js).

export const DEFAULT_SETTINGS = { intervalSec: 60, notify: true, size: 'm' };
export const MIN_INTERVAL_SEC = 30; // Chrome alarms cannot fire more often than every 30 s

const YT = 'https://www.youtube.com';

// ---------- storage ----------

export async function getChannels() {
  const { channels = [] } = await chrome.storage.local.get('channels');
  // Migrate v1.0 entries ({url, name, live}) to the new shape. The id is derived from the
  // old url so popup and background produce the same id if both migrate at once.
  let changed = false;
  const out = channels.map((c) => {
    if (c.id) return c;
    changed = true;
    return { id: `v1:${c.url}`, url: normalizeUrl(c.url) || c.url, name: cleanName(c.name || c.url) };
  });
  if (changed) await chrome.storage.local.set({ channels: out });
  return out;
}

export const saveChannels = (channels) => chrome.storage.local.set({ channels });

export async function getSettings() {
  const { settings = {} } = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...settings };
}

// ---------- URLs ----------

/**
 * Turns user input into a channel URL, or a video URL that still has to be resolved.
 * Accepts: @handle, UC… channel id, channel/handle/c/user URLs, watch/youtu.be/live/shorts links.
 * Returns '' when the input is not recognisable.
 */
export function normalizeUrl(input) {
  let s = (input || '').trim();
  if (!s) return '';
  if (/^@[\w.\-]+$/.test(s)) return `${YT}/${s}`;
  if (/^UC[\w-]{22}$/.test(s)) return `${YT}/channel/${s}`;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;

  let u;
  try { u = new URL(s); } catch { return ''; }
  const host = u.hostname.replace(/^(www\.|m\.)/, '');
  if (host === 'youtu.be') {
    const id = u.pathname.slice(1, 12);
    return id ? `${YT}/watch?v=${id}` : '';
  }
  if (host !== 'youtube.com') return '';

  const parts = u.pathname.split('/').filter(Boolean);
  if (!parts.length) return '';
  if (parts[0] === 'watch' && u.searchParams.get('v')) return `${YT}/watch?v=${u.searchParams.get('v')}`;
  if ((parts[0] === 'live' || parts[0] === 'shorts') && parts[1]) return `${YT}/watch?v=${parts[1]}`;
  if (parts[0].startsWith('@')) return `${YT}/${parts[0]}`;
  if (['channel', 'c', 'user'].includes(parts[0]) && parts[1]) return `${YT}/${parts[0]}/${parts[1]}`;
  return `${YT}/${parts[0]}`; // legacy custom URL (youtube.com/name)
}

export const watchUrl = (videoId) => `${YT}/watch?v=${videoId}`;

// ---------- fetching & parsing ----------

async function fetchHtml(url) {
  // Timeout: one hung request must never block all later checks.
  const res = await fetch(url, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(20000) });
  // EU visitors can be redirected to YouTube's cookie consent page (see CONSENT_RULE in background.js).
  // Report it instead of misreading that page as "offline".
  if (new URL(res.url).hostname.startsWith('consent.')) throw new Error('ERR_CONSENT');
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  return res.text();
}

/**
 * Resolves any channel/video link and appends the channel to the list.
 * Returns { added: true, channel } or { added: false, channel: existing } for a duplicate.
 */
export async function addChannel(input) {
  const url = normalizeUrl(input);
  if (!url) throw new Error('ERR_BAD_LINK');
  const info = await resolveChannel(url);
  const all = await getChannels();
  const dup = all.find((c) => c.channelId === info.channelId || c.url === info.url);
  if (dup) return { added: false, channel: dup };
  const channel = { id: crypto.randomUUID(), ...info };
  await saveChannels([...all, channel]);
  return { added: true, channel };
}

const decode = (s) =>
  (s || '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

export const cleanName = (s) => decode(s).replace(/\s*-\s*YouTube\s*$/, '').trim();

const meta = (html, attr, key) =>
  decode(html.match(new RegExp(`<meta ${attr}="${key}" content="([^"]*)"`))?.[1]);

const canonicalOf = (html) => html.match(/<link rel="canonical" href="([^"]+)"/)?.[1] || '';

/** The head of the player's videoDetails JSON (videoId … channelId), where isLive / isUpcoming sit. */
function videoDetails(html, videoId = '') {
  const from = html.indexOf(`"videoDetails":{"videoId":"${videoId}`);
  if (from < 0) return '';
  const to = html.indexOf('"channelId":"', from);
  return to < 0 ? '' : html.slice(from, to + 40);
}

/** Fetches a channel (or one of its videos) and returns { url, channelId, name, avatar }. */
export async function resolveChannel(inputUrl) {
  let url = inputUrl;
  if (url.includes('/watch?v=')) {
    const html = await fetchHtml(url);
    const id = videoDetails(html).match(/"channelId":"(UC[\w-]{22})"/)?.[1];
    if (!id) throw new Error('ERR_NO_CHANNEL'); // error codes are translated in the popup
    url = `${YT}/channel/${id}`;
  }
  const html = await fetchHtml(url);
  const channelId = canonicalOf(html).match(/\/channel\/(UC[\w-]{22})/)?.[1];
  if (!channelId) throw new Error('ERR_NOT_CHANNEL');
  const handle = html.match(/"vanityChannelUrl":"https?:\/\/www\.youtube\.com\/(@[^"]+)"/)?.[1];
  return {
    url: handle ? `${YT}/${handle}` : (url.includes('/@') ? url : `${YT}/channel/${channelId}`),
    channelId,
    name: cleanName(meta(html, 'property', 'og:title')) || channelId,
    avatar: meta(html, 'property', 'og:image') || '',
  };
}

/**
 * Checks /live of a channel.
 * Returns { state: 'live' | 'upcoming' | 'offline', videoId, title, startedAt, viewers }.
 */
export async function checkChannel(ch) {
  // The handle URL gives the richer page (with start time); the channel id URL survives handle renames.
  let html;
  try {
    html = await fetchHtml(`${ch.url}/live`);
  } catch (err) {
    if (err.status !== 404 || !ch.channelId || ch.url.includes(ch.channelId)) throw err;
    html = await fetchHtml(`${YT}/channel/${ch.channelId}/live`);
  }
  const videoId = canonicalOf(html).match(/[?&]v=([\w-]{11})/)?.[1];
  // No live/scheduled stream: YouTube serves the channel page instead of a watch page.
  if (!videoId) return { state: 'offline' };

  const details = videoDetails(html, videoId);
  const isLive = details.includes('"isLive":true');
  const isUpcoming = !isLive && details.includes('"isUpcoming":true');
  if (!isLive && !isUpcoming) return { state: 'offline' }; // finished stream still linked from /live

  const start = html.match(/"startTimestamp":"([^"]+)"/)?.[1];
  const scheduled = html.match(/"scheduledStartTime":"(\d+)"/)?.[1];
  const viewers = isLive ? +(html.match(/"originalViewCount":"(\d+)"/)?.[1] || 0) : 0;
  return {
    state: isLive ? 'live' : 'upcoming',
    videoId,
    title: meta(html, 'name', 'title'),
    startedAt: scheduled ? +scheduled * 1000 : start ? Date.parse(start) : null,
    viewers,
  };
}
