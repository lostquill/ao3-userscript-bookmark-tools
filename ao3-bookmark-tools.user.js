// ==UserScript==
// @name         AO3 Bookmark Tools
// @namespace    https://github.com/lostquill
// @version      1.12
// @description  Sort your AO3 bookmarks between two collections (e.g. "WIP" and "TBR") from your lists or from a work's page, and make several bookmarks private or public at once
// @author       LostQuill
// @license      MIT
// @homepageURL  https://github.com/lostquill/ao3-userscript-bookmark-tools
// @supportURL   https://github.com/lostquill/ao3-userscript-bookmark-tools/issues
// @downloadURL  https://raw.githubusercontent.com/lostquill/ao3-userscript-bookmark-tools/main/ao3-bookmark-tools.user.js
// @updateURL    https://raw.githubusercontent.com/lostquill/ao3-userscript-bookmark-tools/main/ao3-bookmark-tools.user.js
// @match        https://archiveofourown.org/*
// @grant        GM_registerMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

/* eslint-disable no-multi-spaces */ // the spaces line up the comments

(function () {
  'use strict';

  const BASE = 'https://archiveofourown.org';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const parser = new DOMParser();
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();

  // --- Staying within AO3's limits ------------------------------------------
  // AO3 limits how many requests an account may send, and blocks those who insist.
  // The script stays far below: one request at a time, never two together, a pause
  // between them, a maximum number of bookmarks per run, and it stops by itself as
  // soon as AO3 shows any sign of refusing.
  const DELAY_MS = 6000;       // between two requests; changing a bookmark takes two (read, save)
  const SLOW_DELAY_MS = 15000; // once AO3 has answered "too many requests", until the page is reloaded
  const MAX_PER_RUN = 100;     // bookmarks changed per run, unless you type another number…
  const HARD_MAX = 300;        // …up to this one
  const minutes = bookmarks => Math.max(1, Math.ceil(bookmarks * 2 * DELAY_MS / 60000));

  // AO3 refuses to go on: whatever is running stops at once instead of insisting
  class Blocked extends Error {}

  let delay = DELAY_MS;
  let lastRequest = 0;
  async function pace() {
    const wait = lastRequest + delay - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
  }

  // Every request of the script goes through here, so every one of them is paced
  // (paced = false: sent right away, for the second request of a single click)
  async function request(url, options = {}, paced = true) {
    for (let refusals = 1; ; refusals++) {
      if (paced) await pace(); else lastRequest = Date.now();
      const res = await fetch(url, { credentials: 'include', ...options });
      if (res.status === 429) {
        delay = SLOW_DELAY_MS;
        if (refusals >= 3) throw new Blocked('AO3 keeps answering "too many requests"');
        const retryAfter = parseInt(res.headers.get('Retry-After'), 10);
        const pause = Number.isFinite(retryAfter) ? retryAfter * 1000 : refusals * 120000;
        console.warn(`Too many requests (429): waiting ${Math.round(pause / 1000)} s, then going on more slowly…`);
        await sleep(pause);
        continue;
      }
      if (/\/users\/login/.test(res.url || '')) throw new Blocked('You are logged out of AO3');
      if (res.status === 403 || res.status >= 500) throw new Blocked(`AO3 refused the request (error ${res.status})`);
      if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
      return parser.parseFromString(await res.text(), 'text/html');
    }
  }

  // What to tell the user when something went wrong
  function explain(e) {
    return e instanceof Blocked
      ? `Stopped: ${e.message}. Nothing more was sent.\n\nWait before trying again: an hour is a safe bet.`
      : 'Error: ' + e.message;
  }

  // --- Saved settings -------------------------------------------------------
  // Tampermonkey's storage when it is there. Some userscript managers, such as
  // Userscripts for Safari on iPhone, have no GM_getValue / GM_setValue: the settings
  // then go in the browser's own storage for AO3. They are not shared between the
  // two, nor between devices.
  const hasGMStorage = typeof GM_getValue === 'function' && typeof GM_setValue === 'function';
  const STORAGE_PREFIX = 'ao3-bookmark-tools:';

  function getValue(key, fallback) {
    if (hasGMStorage) return GM_getValue(key, fallback);
    try {
      const raw = localStorage.getItem(STORAGE_PREFIX + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function setValue(key, value) {
    if (hasGMStorage) { GM_setValue(key, value); return; }
    try {
      localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
    } catch (e) {
      console.warn('AO3 Bookmark Tools: this setting could not be saved', e);
    }
  }

  // --- Where we are ---------------------------------------------------------

  // true on a list of bookmarks that can be read page after page
  const onBookmarkList = () => /\/bookmarks$/.test(location.pathname);

  // Short name of the collection this page belongs to, or null: its bookmarks, or its
  // home page with its recent bookmarks. The script only works there: never on
  // "all my bookmarks" or other lists.
  function pageCollection() {
    const fromPath = location.pathname.match(/^\/collections\/([^/]+)(\/bookmarks)?\/?$/);
    if (fromPath) return decodeURIComponent(fromPath[1]);
    return onBookmarkList() ? new URLSearchParams(location.search).get('collection_id') : null;
  }

  // --- Settings -------------------------------------------------------------
  // target: the collection works are moved to (required)
  // wip:    the collection they are removed from when they move (optional)

  function savedCollections() {
    const target = getValue('target', '');
    return target ? { target, wip: getValue('source', '') || '' } : null;
  }

  const targetLabel = () => getValue('label', '') || 'TBR';
  const wipLabel = () => getValue('wipLabel', '') || 'WIP';

  // --- Dialogs --------------------------------------------------------------
  // The script's own dialogs, built with AO3's markup so the site skin styles them.

  // Small DOM builder: h('a', { href: '#', textContent: 'Cancel' }, ...children)
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    Object.assign(el, props);
    el.append(...children.filter(c => c !== null && c !== false && c !== undefined));
    return el;
  }

  const STYLE = `
    .abt-overlay { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 9999; display: flex;
      align-items: center; justify-content: center; padding: 1em; background: rgba(0, 0, 0, 0.5); }
    .abt-box { box-sizing: border-box; width: 36em; max-width: 100%; max-height: 90vh; overflow: auto;
      padding: 1em 1.5em; border: 1px solid; border-radius: 0.5em; text-align: left;
      box-shadow: 0 0.25em 1.5em rgba(0, 0, 0, 0.4); }
    .abt-box h3 { margin: 0 0 0.75em; }
    .abt-box h4 { margin: 1em 0 0.4em; }
    .abt-box p { margin: 0.6em 0; }
    .abt-box label { display: block; }
    .abt-box input[type="text"] { box-sizing: border-box; width: 100%; margin: 0; }
    .abt-row { display: grid; grid-template-columns: 6em 1fr 7em 6em; gap: 0.5em; align-items: center; margin: 0.4em 0; }
    .abt-box ol.abt-list { max-height: 11em; overflow: auto; margin: 0.5em 0 1.25em !important; padding: 0 0 0 2.5em !important; }
    .abt-box ol.abt-list li { display: list-item !important; list-style: decimal outside !important; margin: 0; padding: 0.1em 0; }
    .abt-hint { font-size: 0.875em; opacity: 0.8; }
    .abt-nowrap { white-space: nowrap; }
    .abt-error { font-weight: bold; }
    .abt-box details { margin: 0.8em 0; }
    .abt-box summary { cursor: pointer; }
    .abt-box p.submit.actions { display: block !important; float: none !important; width: auto !important; margin: 1em 0 0 !important; text-align: right !important; }
    .abt-box p.submit.actions a { margin-right: 0.5em; }
    .abt-bar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 9000; display: flex; flex-wrap: wrap;
      gap: 0.5em 1em; align-items: center; padding: 0.6em 1.5em; border-top: 1px solid;
      box-shadow: 0 -0.25em 1em rgba(0, 0, 0, 0.3); }
    .abt-bar ul.actions { float: none !important; margin: 0 0 0 auto !important; }
    .abt-pick label { white-space: nowrap; cursor: pointer; }
    .abt-pick input { margin: 0 0.3em 0 0; vertical-align: middle; }
    @media (max-width: 42em) { .abt-row { grid-template-columns: 1fr; } }
  `;

  // The first solid background behind the page's content: the skin's own colour
  function skinBackground() {
    for (let node = document.querySelector('#main') || document.body; node; node = node.parentElement) {
      const colour = getComputedStyle(node).backgroundColor;
      if (colour && colour !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(colour)) return colour;
    }
    return '#fff';
  }

  // Opens a dialog and resolves with what build() passes to close(), or null when the
  // dialog is dismissed (Escape, or a click outside). build(form, close) fills the form
  // and may return the element to focus.
  function ensureStyle() {
    if (!document.getElementById('abt-style')) {
      document.head.append(h('style', { id: 'abt-style', textContent: STYLE }));
    }
  }

  function openDialog(title, build) {
    ensureStyle();
    return new Promise(resolve => {
      const form = h('form', {}, h('h3', { className: 'heading', textContent: title }));
      const box = h('div', { className: 'abt-box' }, form);
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      box.style.background = skinBackground();
      const overlay = h('div', { className: 'abt-overlay' }, box);

      const onKey = e => { if (e.key === 'Escape') close(null); };
      function close(value) {
        document.removeEventListener('keydown', onKey);
        overlay.remove();
        resolve(value);
      }
      document.addEventListener('keydown', onKey);
      overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(null); });

      const focus = build(form, close);
      // Inside #main, so the dialog gets the same text and form styles as the page
      (document.querySelector('#main') || document.body).append(overlay);
      (focus || form.querySelector('input[type="submit"]')).focus();
    });
  }

  // The row of buttons at the bottom of a dialog; "Cancel" is left out when cancel is null
  function dialogActions(submitText, cancel) {
    const submit = h('input', { type: 'submit', value: submitText });
    const link = cancel && h('a', { href: '#', textContent: 'Cancel' });
    if (link) link.addEventListener('click', e => { e.preventDefault(); cancel(); });
    return { submit, row: h('p', { className: 'submit actions' }, link, submit) };
  }

  // A message with an OK button, instead of the browser's alert()
  function say(text) {
    return openDialog('AO3 Bookmark Tools', (form, close) => {
      text.split('\n\n').forEach(part => form.append(h('p', { textContent: part })));
      form.append(dialogActions('OK', null).row);
      form.addEventListener('submit', e => { e.preventDefault(); close(true); });
    });
  }

  const HINT = () => h('p', { className: 'abt-hint' },
    "Use a collection's short name: the part after ",
    h('span', { className: 'abt-nowrap', textContent: '/collections/' }),
    ' in its URL.');

  // The settings, on any page. Resolves with the saved collections, or null when cancelled.
  function settingsDialog() {
    return openDialog('Bookmark Tools settings', (form, close) => {
      const field = (id, value) => h('input', { type: 'text', id, value });
      const target = field('abt-target', getValue('target', ''));
      const label = field('abt-label', targetLabel());
      const wip = field('abt-wip', getValue('source', '') || '');
      const wipName = field('abt-wip-label', wipLabel());
      const isPrivate = h('input', { type: 'checkbox', checked: !!getValue('private', false) });
      const error = h('p', { className: 'abt-error' });
      const row = (input, name) => h('div', { className: 'abt-row' },
        h('label', { htmlFor: input.id, textContent: 'Collection' }), input,
        h('label', { htmlFor: name.id, textContent: 'Button name' }), name);

      form.append(
        h('h4', { className: 'heading', textContent: 'Completed works go to' }),
        row(target, label),
        h('h4', { className: 'heading', textContent: 'Works in progress go to (optional)' }),
        row(wip, wipName),
        HINT(),
        h('h4', { className: 'heading', textContent: "Bookmarks created from a work's page" }),
        h('label', {}, isPrivate, ' Private'),
        error,
        dialogActions('Save', () => close(null)).row
      );

      form.addEventListener('submit', e => {
        e.preventDefault();
        const names = { target: target.value.trim(), wip: wip.value.trim() };
        if (!names.target) { error.textContent = 'The collection for completed works is required.'; target.focus(); return; }
        if (same(names.target, names.wip)) { error.textContent = 'The two collections must be different.'; wip.focus(); return; }
        setValue('target', names.target);
        setValue('source', names.wip);
        setValue('label', label.value.trim() || 'TBR');
        setValue('wipLabel', wipName.value.trim() || 'WIP');
        setValue('private', isPrivate.checked);
        refreshLabels();
        close(names);
      });
      return target;
    });
  }

  // The "maximum for this run" field of a dialog, with the time the run will take.
  //   found: how many bookmarks the list holds; exact: false when that is only an estimate
  // Returns { rows, value() → number or null when invalid, shown() → bookmarks of this run }
  function limitField(found, exact) {
    const input = h('input', { type: 'text', id: 'abt-limit', value: String(MAX_PER_RUN) });
    const estimate = h('p', { className: 'abt-hint' });
    const value = () => {
      const max = input.value.trim() ? Number(input.value) : MAX_PER_RUN;
      return Number.isInteger(max) && max > 0 && max <= HARD_MAX ? max : null;
    };
    const shown = () => Math.min(found, value() || MAX_PER_RUN);
    const refresh = () => {
      estimate.textContent = `About ${minutes(shown())} minute(s) for this run: the script waits between requests so that AO3 is not overloaded.` +
        (found > shown() ? ' The rest is for another run: launch it again later.' : '') +
        (exact ? '' : ' Bookmarks that are already up to date are skipped.');
    };
    input.addEventListener('input', refresh);
    refresh();
    return {
      rows: [h('label', { htmlFor: input.id, textContent: `Maximum for this run (${HARD_MAX} at most)` }), input, estimate],
      value, shown, input,
      problem: `The maximum must be a whole number between 1 and ${HARD_MAX}.`,
    };
  }

  // What to do with a whole list, asked once the list has been checked.
  //   first: the first page of results; plan: what the button offers (see listPlan)
  // Resolves with the configuration of the run, or null when cancelled.
  function bulkDialog(complete, first, plan) {
    const page = pageCollection();
    const kind = complete ? 'completed' : 'in-progress';
    const exact = !first.next; // a single page: what is listed is all there is
    const found = exact ? first.works.length : Math.max(first.total, first.works.length);
    return openDialog(`${complete ? 'Completed works' : 'Works in progress'} in ${page}`, (form, close) => {
      const dest = h('input', { type: 'text', id: 'abt-dest', value: plan.add || '' });
      const remove = h('input', { type: 'checkbox', checked: !!plan.remove });
      const limit = limitField(found, exact);
      const dryRun = h('input', { type: 'checkbox' });
      const error = h('p', { className: 'abt-error' });
      const actions = dialogActions('', () => close(null));
      const refresh = () => {
        const n = limit.shown();
        actions.submit.value = `${remove.checked ? 'Move' : 'Add'} ${exact && n === found ? '' : 'up to '}${n} bookmark${n === 1 ? '' : 's'}`;
      };
      remove.addEventListener('change', refresh);
      limit.input.addEventListener('input', refresh);
      refresh();

      form.append(
        h('p', {},
          h('strong', { textContent: String(found) }),
          ` ${kind} bookmark${found === 1 ? '' : 's'} found in this list` +
          (exact ? ':' : '. Only the first page is listed here:')),
        h('ol', { className: 'abt-list' }, ...first.works.map(work =>
          h('li', {}, work.url ? h('a', { href: work.url, target: '_blank', textContent: work.title }) : work.title))),
        h('label', { htmlFor: dest.id, textContent: 'Add them to' }),
        dest,
        HINT(),
        h('label', {}, remove, ` Remove them from ${page} (this collection)`),
        ...limit.rows,
        h('details', {},
          h('summary', { textContent: 'More options' }),
          h('label', {}, dryRun, ' Dry run: change nothing, list in the console (F12) what would be done')),
        error,
        actions.row
      );

      form.addEventListener('submit', e => {
        e.preventDefault();
        const name = dest.value.trim();
        const now = savedCollections();
        const other = now && (complete ? now.wip : now.target); // the saved collection for the other kind of works
        let problem = '';
        if (!name) problem = 'Type the name of a collection.';
        else if (same(name, page)) problem = `These bookmarks are already in ${page}.`;
        else if (other && same(name, other)) problem = `${other} is your collection for ${complete ? 'works in progress' : 'completed works'}.`;
        else if (limit.value() === null) problem = limit.problem;
        if (problem) { error.textContent = problem; return; }

        // What is typed here becomes the saved collection for this kind of works
        setValue(complete ? 'target' : 'source', name);
        refreshLabels();
        close({ add: name, remove: remove.checked ? page : '', complete, limit: limit.value(), dryRun: dryRun.checked });
      });
      return plan.add ? actions.submit : dest;
    });
  }

  // --- Moving bookmarks -----------------------------------------------------

  // Edits one bookmark through its own edit form, so that every field the script
  // doesn't touch (notes, tags, token…) is sent back as it is.
  //   change(data, form): changes the form's data and returns what it did (for the
  //   console), or returns null when the bookmark is already as wanted.
  //   quick: save without the usual pause (one bookmark, clicked by hand).
  // Returns 'ok', 'planned' (dry run), 'skipped' or 'fail'.
  async function editBookmark(id, label, dryRun, change, quick = false) {
    try {
      const doc = await request(`${BASE}/bookmarks/${id}/edit`);
      const input = doc.querySelector('[name="bookmark[collection_names]"]');
      if (!input) { console.warn(label, '→ bookmark form not found'); return 'fail'; }

      const form = input.closest('form');
      const data = new FormData(form);
      const done = change(data, form);
      if (!done) {
        console.log(label, '→ already up to date');
        return 'skipped';
      }
      if (dryRun) {
        console.log(label, '→ (dry run)', done);
        return 'planned';
      }

      const after = await request(new URL(form.getAttribute('action'), BASE).href, {
        method: 'POST',
        body: data,
      }, !quick); // a single click saves right away; a run pauses before every request
      const error = after.querySelector('#error, .error');
      if (error) {
        console.error(label, '→ error:', error.textContent.trim());
        return 'fail';
      }
      console.log(label, '→ OK', done);
      return 'ok';
    } catch (e) {
      if (e instanceof Blocked) throw e; // AO3 refuses: the whole run must stop
      console.error(label, '→', e.message);
      return 'fail';
    }
  }

  // Adds a bookmark to the collection config.add and, when config.remove is set,
  // removes it from that one. Its other collections are never touched.
  function moveOne(id, config, label) {
    const NAMES = 'bookmark[collection_names]';
    return editBookmark(id, label, config.dryRun, data => {
      const current = (data.get(NAMES) || '').split(',').map(s => s.trim()).filter(Boolean);
      let updated = current.some(c => same(c, config.add)) ? [...current] : [...current, config.add];
      if (config.remove) updated = updated.filter(c => !same(c, config.remove));
      if (updated.join(',') === current.join(',')) return null;
      data.set(NAMES, updated.join(', '));
      return updated;
    }, config.quick);
  }

  // Makes a bookmark private or public. Nothing else is changed.
  function setPrivacy(id, makePrivate, label) {
    const PRIVATE = 'bookmark[private]';
    return editBookmark(id, label, false, (data, form) => {
      const box = form.querySelector(`input[type="checkbox"][name="${PRIVATE}"]`);
      if (!box) throw new Error('private checkbox not found');
      if (box.checked === makePrivate) return null;
      data.set(PRIVATE, makePrivate ? '1' : '0'); // replaces both the hidden field and the checkbox
      return makePrivate ? 'private' : 'public';
    });
  }

  // First page to read: the list on screen, filters included, narrowed down to the
  // bookmarks we want so that fewer pages have to be read.
  //   complete: true (completed works only), false (works in progress only) or null
  //   isPrivate: true (private bookmarks only), false (public only) or null
  function listUrl({ complete = null, isPrivate = null } = {}) {
    const start = new URL(location.href);
    start.hash = '';
    start.searchParams.delete('page'); // always start from page 1 of the results

    // Adds "field:value" to one of AO3's search boxes, unless it already mentions that field
    const narrow = (box, field, value) => {
      const query = (start.searchParams.get(box) || '').trim();
      if (!new RegExp(`\\b${field}\\s*:`, 'i').test(query)) start.searchParams.set(box, `${query} ${field}:${value}`.trim());
    };
    if (complete !== null) narrow('bookmark_search[bookmarkable_query]', 'complete', complete);
    if (isPrivate !== null) narrow('bookmark_search[bookmark_query]', 'private', isPrivate);
    return start.href;
  }

  // What a list says about one bookmark, or null when it isn't yours (only your own
  // bookmarks have an "Edit" link): { id, title, url, private, collections }. Title
  // and URL are the work's; private is true, false, or null when the list doesn't say.
  function blurbInfo(li) {
    const edit = li.querySelector('a[href*="/bookmarks/"][href$="/edit"]');
    const m = edit && edit.getAttribute('href').match(/bookmarks\/(\d+)\/edit/);
    if (!m) return null;
    const heading = li.querySelector('.header .heading a');
    return {
      id: m[1],
      title: heading ? heading.textContent.trim() : `Bookmark ${m[1]}`,
      url: heading ? new URL(heading.getAttribute('href'), BASE).href : '',
      private: li.querySelector('p.status .private') ? true : (li.querySelector('p.status .public') ? false : null),
      // ".own" is a <li> in a list of bookmarks, a <div> in a collection's recent bookmarks
      collections: [...li.querySelectorAll('.own a[href*="/collections/"]')]
        .map(link => link.getAttribute('href').match(/\/collections\/([^/?#]+)/))
        .filter(Boolean)
        .map(name => decodeURIComponent(name[1])),
    };
  }

  // Reads one page of results: YOUR bookmarks, the URL of the next page, and how
  // many bookmarks AO3 says the whole list holds.
  //   complete: true for completed works only, false for works in progress only,
  //   null for every bookmark
  async function readPage(url, complete = null) {
    const doc = await request(url);
    const works = [];
    doc.querySelectorAll('li.bookmark').forEach(li => {
      const info = blurbInfo(li);
      if (!info) return;
      if (complete !== null && !li.querySelector(complete ? '.required-tags .complete-yes' : '.required-tags .complete-no')) return;
      works.push(info);
    });
    const next = doc.querySelector('ol.pagination li.next a');
    // "1 - 20 of 294 Bookmarked Items", or "15 Bookmarked Items" on a single page
    const heading = doc.querySelector('#main h2.heading');
    const text = heading ? heading.textContent.replace(/,/g, '') : '';
    const total = text.match(/\bof\s+(\d+)/) || text.match(/(\d+)/);
    return {
      works,
      next: next ? new URL(next.getAttribute('href'), BASE).href : null,
      total: total ? Number(total[1]) : works.length,
    };
  }

  // Goes through the list page after page, only as far as needed to find `limit`
  // bookmarks that need a change. wanted(work) says whether one does, from what the
  // list shows: the others cost no request.
  // Returns { todo, skipped, more }; more: the list may hold others, for another run.
  async function collect(first, complete, limit, wanted, onProgress) {
    const todo = new Map();
    let skipped = 0;
    let page = first;
    for (let n = 2; ; n++) {
      for (const work of page.works) {
        if (todo.has(work.id)) continue;
        if (!wanted(work)) { skipped++; continue; }
        if (todo.size >= limit) return { todo: [...todo.values()], skipped, more: true };
        todo.set(work.id, work);
      }
      const more = !!page.next;
      if (!more || todo.size >= limit || stopRequested) return { todo: [...todo.values()], skipped, more };
      console.log(`Reading page ${n}:`, page.next);
      onProgress(`Reading page ${n}…`);
      page = await readPage(page.next, complete);
    }
  }

  // Changes the bookmarks one at a time with edit(work, label). Stops when asked to,
  // or as soon as AO3 refuses a request.
  async function processAll(todo, edit, onProgress) {
    const count = { ok: 0, planned: 0, skipped: 0, fail: 0 };
    const result = { count, stopped: '', blocked: false, left: todo.length };
    for (const [i, work] of todo.entries()) {
      if (stopRequested) { result.stopped = 'You stopped the run'; break; }
      onProgress(i + 1, todo.length);
      try {
        count[await edit(work, `[${i + 1}/${todo.length}] bookmark ${work.id}`)]++;
        result.left--;
      } catch (e) {
        if (!(e instanceof Blocked)) throw e;
        result.stopped = e.message;
        result.blocked = true;
        break;
      }
    }
    return result;
  }

  // The summary of a run.
  //   done: 'changed', 'made private'…; already: bookmarks skipped without a request;
  //   more: the list holds other bookmarks that this run did not reach
  function report(done, result, already, more, dryRun) {
    const { count, stopped, blocked, left } = result;
    const parts = [
      (dryRun ? `Dry run done: ${count.planned} to change` : `Done: ${count.ok} ${done}`) +
      `, ${count.skipped + already} already up to date, ${count.fail} failed.`,
    ];
    if (stopped) {
      parts.push(`${stopped}: ${left} bookmark(s) of this run were left as they were.` +
        (blocked ? ' Wait before trying again: an hour is a safe bet.' : ''));
    }
    if (stopped || more) parts.push('To continue, launch it again: what is done stays done, and the script goes on with the rest.');
    parts.push('Details in the console (F12).');
    console.log(parts.join(' '));
    return parts.join('\n\n');
  }

  // --- Starting a run -------------------------------------------------------

  let running = false;       // a whole-list run is in progress
  let stopRequested = false; // the user asked the run to stop
  let pending = 0;           // single moves queued or in progress
  let queue = Promise.resolve();

  function busy() {
    if (running || pending) say('A run is already in progress in this tab.');
    return running || pending > 0;
  }

  // --- Settings entries -----------------------------------------------------

  async function openSettings() {
    if (busy()) return;
    // Buttons depend on the settings: reload so that they all match the new ones
    if (await settingsDialog()) location.reload();
  }

  // In the Tampermonkey menu…
  if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand('Bookmark Tools settings…', openSettings);

  // …and in the "Userscripts" menu of AO3's navigation bar. That menu is a convention
  // shared by AO3 userscripts: the first script that needs it creates it.
  function addToUserscriptsMenu() {
    let menu = document.querySelector('#scriptconfig .dropdown-menu');
    if (!menu) {
      const nav = document.querySelector('#header ul.primary.navigation.actions');
      if (!nav) return;
      const toggle = h('a', { className: 'dropdown-toggle', href: '/', textContent: 'Userscripts' });
      toggle.setAttribute('data-toggle', 'dropdown');
      toggle.setAttribute('data-target', '#');
      toggle.addEventListener('click', e => e.preventDefault());
      menu = h('ul', { className: 'menu dropdown-menu' });
      nav.insertBefore(h('li', { className: 'dropdown', id: 'scriptconfig' }, toggle, menu), nav.querySelector('li.search'));
    }
    const entry = h('a', { href: '#', textContent: 'Bookmark Tools' });
    entry.addEventListener('click', e => { e.preventDefault(); openSettings(); });
    menu.append(h('li', { className: 'abt-menu' }, entry));
  }
  addToUserscriptsMenu();

  // --- Buttons on the page --------------------------------------------------

  const labelled = []; // buttons whose text depends on the saved target name

  function refreshLabels() {
    labelled.forEach(({ a, text }) => { if (!a.dataset.state) a.textContent = text(); });
  }

  // Same markup as AO3's own action buttons, so the site skin styles it
  function addButton(ul, before, text, onClick) {
    const li = document.createElement('li');
    li.className = 'abm-button';
    const a = document.createElement('a');
    a.href = '#';
    a.textContent = text();
    a.addEventListener('click', e => { e.preventDefault(); onClick(a); });
    li.appendChild(a);
    ul.insertBefore(li, before);
    labelled.push({ a, text });
  }

  // Whole list: every completed work of the list, or every work in progress.
  // A second click on the button while it runs stops the run.
  async function onMoveAllClick(a, complete) {
    if (a.dataset.state === 'running') {
      stopRequested = true;
      a.textContent = 'Stopping…';
      return;
    }
    if (busy()) return;
    running = true;
    stopRequested = false;
    a.dataset.state = 'running';
    const progress = text => { if (!stopRequested) a.textContent = `${text} (click to stop)`; };
    try {
      // Look first: no question is asked when there is nothing to move
      a.textContent = 'Checking…';
      const first = await readPage(listUrl({ complete }), complete);
      if (!first.works.length && !first.next) {
        say(`No ${complete ? 'completed work' : 'work in progress'} of yours in this list: nothing to do.`);
        return;
      }

      const plan = listPlan(complete, () => false);
      if (!plan || !onBookmarkList()) {
        say('Nothing to do: with these collections, these works are already where they belong.');
        return;
      }

      a.textContent = 'Waiting for you…';
      const config = await bulkDialog(complete, first, plan);
      if (!config) return;
      console.log('Configuration:', config);

      // A bookmark that is already as wanted, as far as the list shows, costs no request
      const has = (work, name) => work.collections.some(c => same(c, name));
      const wanted = work => !has(work, config.add) || (!!config.remove && has(work, config.remove));
      const { todo, skipped, more } = await collect(first, complete, config.limit, wanted, progress);
      if (!todo.length) {
        say(`Nothing to do: the ${skipped} bookmark(s) read are already up to date.`);
        return;
      }

      const verb = config.remove ? 'Moving' : 'Adding';
      const result = await processAll(todo,
        (work, label) => moveOne(work.id, config, label),
        (i, n) => progress(`${verb} ${i}/${n}…`));
      say(report('changed', result, skipped, more, config.dryRun));
    } catch (e) {
      console.error(e);
      say(explain(e));
    } finally {
      running = false;
      delete a.dataset.state;
      refreshLabels();
    }
  }

  // What the button of one bookmark in a list would do right now, or null when there
  // is nothing to do. A completed work belongs in the target, a work in progress in
  // the optional collection.
  //   complete: is the work completed?   has(name): is the bookmark in that collection?
  function listPlan(complete, has) {
    const now = savedCollections();
    // Nothing set up yet: offer the script's main use, the first click asks for the settings
    if (!now) return complete ? { verb: 'Add', label: targetLabel() } : null;

    const page = pageCollection();
    const dest = complete ? now.target : now.wip;
    const other = complete ? now.wip : now.target;
    if (!dest || (page && same(page, dest)) || has(dest)) return null;

    // A real move when the work leaves the other collection: on that collection's own
    // page, or, in a list that belongs to no collection, when the bookmark is in it.
    // Everywhere else the work is only added.
    const moving = !!other && (page ? same(page, other) : has(other));
    return {
      verb: moving ? 'Move' : 'Add',
      label: complete ? targetLabel() : wipLabel(),
      add: dest,
      remove: moving ? other : '',
    };
  }

  let halted = false; // AO3 refused a request: what is still queued is not sent

  async function onMoveOneClick(a, id, getPlan) {
    if (a.dataset.state) return; // already queued, moving or moved
    if (running) { say('A run is already in progress in this tab.'); return; }
    if (!savedCollections() && !(await settingsDialog())) return;
    const plan = getPlan();
    if (!plan) {
      say('Nothing to do: this work is already where it belongs, or no collection is set for it.');
      return;
    }

    a.dataset.state = 'queued';
    a.textContent = 'Queued…';
    pending++;
    queue = queue.then(async () => {
      let result = 'fail';
      if (!halted) {
        a.textContent = plan.verb === 'Move' ? 'Moving…' : 'Adding…';
        try {
          result = await moveOne(id, { add: plan.add, remove: plan.remove, dryRun: false, quick: true }, `bookmark ${id}`);
        } catch (e) {
          halted = true;
          console.error(e);
          say(explain(e));
        }
      }
      if (result === 'ok') {
        a.textContent = plan.verb === 'Move' ? 'Moved ✓' : 'Added ✓';
      } else if (result === 'skipped') {
        a.textContent = 'Already there';
      } else {
        a.textContent = 'Failed, retry?';
        delete a.dataset.state;
      }
      pending--;
      if (!pending) halted = false;
    });
  }

  // Buttons for the whole list: on the bookmarks of a collection only
  const collection = pageCollection();
  if (collection) {
    // Next to AO3's own page actions: one for the completed works, one for the works
    // in progress. Same rule as for one bookmark, so none on the page of the
    // collection the works already belong to.
    const nav = onBookmarkList() && document.querySelector('#main > ul.navigation.actions');
    if (nav) {
      [false, true].forEach(complete => { // each is inserted first: completed ends up on the left
        const plan = () => listPlan(complete, () => false);
        if (!plan()) return;
        const text = () => {
          const now = plan();
          return now ? `${now.verb} ${complete ? 'completed' : 'in progress'} → ${now.label}` : 'Up to date';
        };
        addButton(nav, nav.firstChild, text, a => onMoveAllClick(a, complete));
      });
    }
  }

  // One button per work that isn't where it belongs, in your own bookmark's actions:
  // on a collection's pages and on every list of bookmarks, yours included
  if (collection || onBookmarkList()) {
    document.querySelectorAll('li.bookmark').forEach(li => {
      const status = li.querySelector('.required-tags .complete-yes, .required-tags .complete-no');
      if (!status) return;
      const complete = status.classList.contains('complete-yes');
      const edit = li.querySelector('.own ul.actions a[href*="/bookmarks/"][href$="/edit"]');
      const info = edit && blurbInfo(li);
      if (!info) return;
      const plan = () => listPlan(complete, name => info.collections.some(c => same(c, name)));
      if (!plan()) return;
      // Between "Delete" and "Add To Collection"; before "Edit" if AO3 ever drops that link
      const actions = edit.closest('ul');
      const addToCollection = actions.querySelector('a[href$="/collection_items/new"]');
      const before = (addToCollection || edit).closest('li');
      const text = () => { const now = plan(); return now ? `${now.verb} to ${now.label}` : 'Up to date'; };
      addButton(actions, before, text, a => onMoveOneClick(a, info.id, plan));
    });
  }

  // --- Button on a work's page ----------------------------------------------
  // A completed work belongs in the target, a work in progress in the optional
  // collection. The button puts it there, creating the bookmark if needed.

  // AO3 puts your bookmark form for this work in the page, for a new or an existing bookmark
  function workBookmarkForm() {
    const input = document.querySelector('#bookmark-form [name="bookmark[collection_names]"]');
    return input ? { input, form: input.closest('form') } : null;
  }

  // true, false, or null when the page doesn't say (chapters read "3/3", "6/35" or "6/?")
  function workIsComplete() {
    const chapters = document.querySelector('dl.stats dd.chapters');
    const m = chapters && chapters.textContent.replace(/,/g, '').trim().match(/^(\d+)\/(\d+|\?)$/);
    return m ? m[1] === m[2] : null;
  }

  // What the button would do right now, or null when there is nothing to do
  function workPlan() {
    const found = workBookmarkForm();
    const complete = workIsComplete();
    if (!found || complete === null) return null;

    const now = savedCollections();
    // Nothing set up yet: offer the script's main use, the first click asks for the settings
    if (!now) return complete ? { verb: 'Add', label: targetLabel() } : null;

    const current = found.input.value.split(',').map(s => s.trim()).filter(Boolean);
    const has = name => !!name && current.some(c => same(c, name));
    const dest = complete ? now.target : now.wip;
    const other = complete ? now.wip : now.target;
    if (!dest || has(dest)) return null;

    // In the other collection: a real move. Otherwise the work is only added.
    const moving = has(other);
    return {
      verb: moving ? 'Move' : 'Add',
      label: complete ? targetLabel() : wipLabel(),
      names: current.filter(c => !(moving && same(c, other))).concat(dest),
      form: found.form,
    };
  }

  async function onWorkClick(a) {
    if (a.dataset.state) return; // already running or done
    if (!savedCollections() && !(await settingsDialog())) return;
    const plan = workPlan();
    if (!plan) {
      say('Nothing to do: this work is already where it belongs, or no collection is set for it.');
      refreshLabels();
      return;
    }

    a.dataset.state = 'running';
    a.textContent = plan.verb === 'Move' ? 'Moving…' : 'Adding…';
    try {
      const data = new FormData(plan.form); // keeps every existing field (notes, tags, token…)
      data.set('bookmark[collection_names]', plan.names.join(', '));
      // Only a new bookmark gets the public/private setting; an existing one keeps its own
      const creating = !plan.form.querySelector('[name="_method"]');
      if (creating) data.set('bookmark[private]', getValue('private', false) ? '1' : '0');

      const after = await request(new URL(plan.form.getAttribute('action'), BASE).href, { method: 'POST', body: data });
      const error = after.querySelector('#error, .error');
      if (error) throw new Error(error.textContent.trim().replace(/\s+/g, ' '));

      console.log('Bookmark saved, collections:', plan.names);
      a.textContent = plan.verb === 'Move' ? 'Moved ✓' : 'Added ✓';
      // AO3's own bookmark form on this page is now out of date: reload to refresh it
      setTimeout(() => location.reload(), 1200);
    } catch (e) {
      console.error(e);
      delete a.dataset.state;
      a.textContent = 'Failed, retry?';
      say(explain(e));
    }
  }

  const workNav = document.querySelector('ul.work.navigation.actions');
  const workBookmark = workNav && workNav.querySelector('li.bookmark');
  if (workBookmark && workPlan()) {
    const text = () => { const plan = workPlan(); return plan ? `${plan.verb} to ${plan.label}` : 'Up to date'; };
    addButton(workNav, workBookmark.nextSibling, text, onWorkClick);
  }

  // --- Selecting bookmarks to make them private or public --------------------
  // On any list of bookmarks. "Select bookmarks" shows a checkbox on each of your
  // bookmarks and a bar at the bottom of the screen with the two actions.

  const picked = new Map(); // bookmark id → what the list says about it (see blurbInfo)
  let wholeList = false;    // every bookmark of the list is selected, other pages included
  let bar = null;           // the bar, while selecting

  // Your bookmarks on this page, each with the list of its own action buttons
  function ownBlurbs() {
    return [...document.querySelectorAll('li.bookmark')].map(li => {
      const info = blurbInfo(li);
      const edit = li.querySelector('.own ul.actions a[href*="/bookmarks/"][href$="/edit"]');
      return info && edit ? { info, actions: edit.closest('ul') } : null;
    }).filter(Boolean);
  }

  // "294" in "1 - 20 of 294 Bookmarked Items", or '' when the page doesn't say
  function listTotal() {
    const heading = document.querySelector('#main h2.heading');
    const m = heading && heading.textContent.match(/\bof\s+([\d,]+)/);
    return m ? m[1] : '';
  }

  function refreshSelection() {
    if (!bar) return;
    bar.count.textContent = wholeList ? `All ${listTotal()} in this list selected`.replace('  ', ' ') : `${picked.size} selected`;
    document.querySelectorAll('.abt-pick input').forEach(box => { box.checked = wholeList || picked.has(box.value); });
  }

  function stopSelecting() {
    if (!bar) return;
    document.querySelectorAll('.abt-pick').forEach(el => el.remove());
    bar.el.remove();
    bar = null;
    picked.clear();
    wholeList = false;
    document.body.style.paddingBottom = '';
    refreshLabels();
  }

  function startSelecting() {
    ensureStyle();
    const blurbs = ownBlurbs();
    blurbs.forEach(({ info, actions }) => {
      const box = h('input', { type: 'checkbox', value: info.id });
      box.addEventListener('change', () => {
        if (wholeList) { // back to a selection by hand: the rest of this page stays ticked
          wholeList = false;
          blurbs.forEach(blurb => picked.set(blurb.info.id, blurb.info));
        }
        if (box.checked) picked.set(info.id, info); else picked.delete(info.id);
        refreshSelection();
      });
      actions.insertBefore(h('li', { className: 'abt-pick' }, h('label', {}, box, ' Select')), actions.firstChild);
    });

    const link = (text, onClick) => {
      const a = h('a', { href: '#', textContent: text });
      a.addEventListener('click', e => { e.preventDefault(); onClick(a); });
      return a;
    };
    const pick = on => { // by hand, on this page
      wholeList = false;
      picked.clear();
      if (on) blurbs.forEach(({ info }) => picked.set(info.id, info));
      refreshSelection();
    };
    const count = h('strong');
    const el = h('div', { className: 'abt-bar' },
      count,
      link(`Select the ${blurbs.length} on this page`, () => pick(true)),
      // Only offered when the list has other pages. Nothing is read yet: the pages
      // are only gone through once the action is known, and only as far as needed.
      document.querySelector('ol.pagination') && link(`Select all ${listTotal()} in this list`.replace('  ', ' '), () => {
        picked.clear();
        wholeList = true;
        refreshSelection();
      }),
      link('Clear', () => pick(false)),
      h('ul', { className: 'actions' },
        h('li', {}, link('Make private', () => applyPrivacy(true))),
        h('li', {}, link('Make public', () => applyPrivacy(false))),
        h('li', {}, link('Cancel', a => {
          if (running) { stopRequested = true; a.textContent = 'Stopping…'; } else if (!busy()) stopSelecting();
        }))));
    el.style.background = skinBackground();
    (document.querySelector('#main') || document.body).append(el);
    document.body.style.paddingBottom = '5em'; // the bar must not hide the bottom of the page
    bar = { el, count };
    refreshSelection();
    refreshLabels();
  }

  // Asks before changing anything. Resolves with { limit }, or null when cancelled.
  //   works: the bookmarks to list; found: how many will change in all;
  //   exact: false when works is only the first page of a longer list
  function privacyDialog(works, found, exact, already, word) {
    const plural = n => (n === 1 ? '' : 's');
    return openDialog(`Make bookmarks ${word}`, (form, close) => {
      const limit = limitField(found, true);
      const error = h('p', { className: 'abt-error' });
      const actions = dialogActions('', () => close(null));
      const refresh = () => {
        const n = limit.shown();
        actions.submit.value = `Make ${n === found ? '' : 'the first '}${n} ${word}`;
      };
      limit.input.addEventListener('input', refresh);
      refresh();
      form.append(
        h('p', {},
          h('strong', { textContent: String(found) }),
          ` bookmark${plural(found)} will become ${word}` +
          (already ? ` (${already} already ${already === 1 ? 'is' : 'are'})` : '') +
          (exact ? ':' : '. Only the first page is listed here:')),
        h('ol', { className: 'abt-list' }, ...works.map(work =>
          h('li', {}, work.url ? h('a', { href: work.url, target: '_blank', textContent: work.title }) : work.title))),
        h('p', { className: 'abt-hint', textContent: 'Nothing else is changed: notes, tags and collections are kept.' }),
        ...limit.rows,
        error,
        actions.row
      );
      form.addEventListener('submit', e => {
        e.preventDefault();
        if (limit.value() === null) { error.textContent = limit.problem; return; }
        close({ limit: limit.value() });
      });
    });
  }

  async function applyPrivacy(makePrivate) {
    if (busy()) return;
    const word = makePrivate ? 'private' : 'public';
    if (!wholeList && !picked.size) { say('Select at least one bookmark first.'); return; }
    const wanted = work => work.private !== makePrivate; // the list says which are already as wanted
    const progress = text => { if (bar && !stopRequested) bar.count.textContent = `${text} ("Cancel" stops)`; };

    running = true;
    stopRequested = false;
    try {
      let todo, more = false, already = 0;
      if (wholeList) {
        // Ask AO3 for the bookmarks to change only: no page of the others is read
        bar.count.textContent = 'Checking…';
        const first = await readPage(listUrl({ isPrivate: !makePrivate }));
        const works = first.works.filter(wanted);
        if (!works.length && !first.next) { say(`Nothing to do: every bookmark of yours in this list is already ${word}.`); return; }
        const exact = !first.next;
        const answer = await privacyDialog(works, exact ? works.length : Math.max(first.total, works.length), exact, 0, word);
        if (!answer) return;
        ({ todo, more } = await collect(first, null, answer.limit, wanted, progress));
      } else {
        const all = [...picked.values()];
        const works = all.filter(wanted);
        already = all.length - works.length;
        if (!works.length) { say(`Nothing to do: the ${all.length} selected bookmark(s) are already ${word}.`); return; }
        const answer = await privacyDialog(works, works.length, true, already, word);
        if (!answer) return;
        todo = works.slice(0, answer.limit);
        more = works.length > todo.length;
      }

      const result = await processAll(todo,
        (work, label) => setPrivacy(work.id, makePrivate, label),
        (i, n) => progress(`Making ${word} ${i}/${n}…`));
      stopSelecting();
      say(report(`made ${word}`, result, already, more, false) + '\n\nReload the page to see the new icons.');
    } catch (e) {
      console.error(e);
      say(explain(e));
    } finally {
      running = false;
      refreshSelection();
    }
  }

  // After the script's other buttons, before AO3's own
  const pageNav = document.querySelector('#main > ul.navigation.actions');
  if (pageNav && ownBlurbs().length) {
    const before = [...pageNav.children].find(li => !li.classList.contains('abm-button')) || null;
    addButton(pageNav, before, () => (bar ? 'Stop selecting' : 'Select bookmarks'), () => {
      if (!bar) startSelecting(); else if (!busy()) stopSelecting();
    });
  }
})();
