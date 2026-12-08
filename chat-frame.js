// Runs inside YouTube's live chat iframe (/live_chat). Watches for new chat items and forwards
// them to the watch page (danmaku.js), which flies them across the player.
(() => {
  'use strict';
  if (window.top === window) return; // pop-out chat window: no player to draw on

  const ORIGIN = 'https://www.youtube.com';
  const WARMUP_MS = 2000;   // ignore the history batch YouTube renders when the chat loads
  const BULK_LIMIT = 25;    // a bigger single batch = chat re-rendered (e.g. Top chat ↔ Live chat): skip it
  const BOTS = new Set(['nightbot']); // chat bots whose messages never fly (name without @, lower case)
  const seen = new Set();
  let startedAt = 0;

  const text = (root, sel) => root.querySelector(sel)?.textContent.trim() || '';

  /** Message body as parts: plain text and emoji images (custom member emoji are images too). */
  function parts(node) {
    const out = [];
    if (!node) return out;
    for (const n of node.childNodes) {
      if (n.nodeType === Node.TEXT_NODE) out.push({ t: n.textContent });
      else if (n.tagName === 'IMG') {
        const src = n.getAttribute('src') || '';
        out.push(src.startsWith('https://') ? { img: src, alt: n.alt || '' } : { t: n.alt || '' });
      } else out.push({ t: n.textContent });
    }
    return out.filter((p) => p.img || p.t);
  }

  const cssVar = (el, name) => getComputedStyle(el).getPropertyValue(name).trim();

  /** Converts one chat renderer element into a plain, serialisable message. */
  function toMessage(el) {
    const author = text(el, '#author-name');
    switch (el.tagName.toLowerCase()) {
      case 'yt-live-chat-text-message-renderer':
        return {
          kind: 'text', author,
          role: el.getAttribute('author-type') || '', // owner | moderator | member | ''
          parts: parts(el.querySelector('#message')),
        };
      case 'yt-live-chat-paid-message-renderer':
        return {
          kind: 'paid', author,
          amount: text(el, '#purchase-amount'),
          color: cssVar(el, '--yt-live-chat-paid-message-primary-color'),
          parts: parts(el.querySelector('#message')),
        };
      case 'yt-live-chat-paid-sticker-renderer':
        return {
          kind: 'paid', author,
          amount: text(el, '#purchase-amount-chip'),
          color: cssVar(el, '--yt-live-chat-paid-sticker-chip-background-color'),
          parts: [{ img: el.querySelector('#sticker img')?.src || '', alt: '' }].filter((p) => p.img),
        };
      case 'yt-live-chat-membership-item-renderer':
        return {
          kind: 'member', author,
          note: text(el, '#header-subtext'),
          parts: parts(el.querySelector('#message')),
        };
      default:
        return null;
    }
  }

  function onMutations(mutations) {
    const added = mutations.flatMap((m) => [...m.addedNodes]).filter((n) => n.nodeType === Node.ELEMENT_NODE);
    const fresh = Date.now() - startedAt > WARMUP_MS && added.length <= BULK_LIMIT;
    const messages = [];
    for (const el of added) {
      const id = el.id || '';
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      if (!fresh) continue;
      const msg = toMessage(el);
      if (!msg || BOTS.has(msg.author.replace(/^@/, '').toLowerCase())) continue;
      if (msg.parts.length || msg.kind !== 'text') messages.push({ id, ...msg });
    }
    if (seen.size > 5000) seen.clear();
    if (messages.length) window.top.postMessage({ type: 'ylc-chat', messages }, ORIGIN);
  }

  // The item list is created asynchronously and can be replaced; keep (re)attaching.
  let observed = null;
  const observer = new MutationObserver(onMutations);
  setInterval(() => {
    const items = document.querySelector('yt-live-chat-item-list-renderer #items');
    if (!items || items === observed) return;
    observer.disconnect();
    observer.observe(items, { childList: true });
    observed = items;
    startedAt = Date.now();
  }, 1000);
})();
