// ==UserScript==
// @name         AO3 Bookmark Mover: move completed bookmarks between collections
// @namespace    https://github.com/lostquill
// @version      1.3
// @description  Move (or add) your bookmarks of completed works from one AO3 collection to another
// @author       LostQuill
// @license      MIT
// @match        https://archiveofourown.org/*
// @grant        GM_registerMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

(function () {
  'use strict';

  const BASE = 'https://archiveofourown.org';
  const DELAY_MS = 10000; // pause between requests (AO3 rate-limits, don't go much lower)
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const parser = new DOMParser();
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();

  // Keeps at least DELAY_MS between two paced requests, whoever makes them
  let lastRequest = 0;
  async function pace() {
    const wait = lastRequest + DELAY_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
  }

  async function request(url, options = {}) {
    let wait = 60000;
    for (;;) {
      const res = await fetch(url, { credentials: 'include', ...options });
      if (res.status === 429) {
        const retryAfter = parseInt(res.headers.get('Retry-After'), 10);
        const pause = Number.isFinite(retryAfter) ? retryAfter * 1000 : wait;
        console.warn(`Too many requests (429), waiting ${Math.round(pause / 1000)} s…`);
        await sleep(pause);
        wait = Math.min(wait * 2, 15 * 60000);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
      return parser.parseFromString(await res.text(), 'text/html');
    }
  }

  // --- Settings -------------------------------------------------------------

  function savedCollections() {
    const source = GM_getValue('source', '');
    const target = GM_getValue('target', '');
    return source && target ? { source, target } : null;
  }

  const targetLabel = () => GM_getValue('label', '') || 'TBR';

  function askCollections() {
    // Suggest the saved source, or failing that the collection of the current page
    const fromPath = location.pathname.match(/^\/collections\/([^/]+)/);
    const fromQuery = new URLSearchParams(location.search).get('collection_id');
    const suggested = GM_getValue('source', '') || (fromPath && fromPath[1]) || fromQuery || '';

    const source = (prompt('Source collection (short name, as in its URL):', suggested) || '').trim();
    if (!source) return null;
    const target = (prompt('Target collection (short name, as in its URL):', GM_getValue('target', '')) || '').trim();
    if (!target) return null;
    if (same(source, target)) { alert('Source and target must be different.'); return null; }
    const label = (prompt('Name of the target shown on the buttons:', targetLabel()) || '').trim() || targetLabel();

    GM_setValue('source', source);
    GM_setValue('target', target);
    GM_setValue('label', label);
    refreshLabels();
    return { source, target };
  }

  function askConfig() {
    const collections = askCollections();
    if (!collections) return null;

    const modeStr = prompt("Mode: 'move' or 'add':", 'move');
    if (modeStr === null) return null;
    const mode = modeStr.trim().toLowerCase();
    if (mode !== 'move' && mode !== 'add') { alert('Invalid mode.'); return null; }

    const limitStr = prompt('Maximum number of bookmarks to process (empty = all):', '');
    if (limitStr === null) return null;
    const limit = limitStr.trim() ? Number(limitStr) : Infinity;
    if (limit !== Infinity && !(Number.isInteger(limit) && limit > 0)) {
      alert('The maximum must be a positive whole number.');
      return null;
    }

    const dryRun = !confirm(
      'OK = save the changes for real\n' +
      'Cancel = dry run (nothing is modified, results in the console)'
    );
    return { ...collections, mode, limit, dryRun };
  }

  // --- Moving bookmarks -----------------------------------------------------

  // Edits one bookmark. Returns 'ok', 'planned' (dry run), 'skipped' or 'fail'.
  async function moveOne(id, config, label) {
    try {
      const doc = await request(`${BASE}/bookmarks/${id}/edit`);
      const input = doc.querySelector('[name="bookmark[collection_names]"]');
      if (!input) { console.warn(label, '→ collections field not found'); return 'fail'; }

      const form = input.closest('form');
      const current = input.value.split(',').map(s => s.trim()).filter(Boolean);

      // Never touch a bookmark that isn't in the source collection
      if (!current.some(c => same(c, config.source))) {
        console.log(label, '→ not in the source collection, skipped', current);
        return 'skipped';
      }

      let updated = current.some(c => same(c, config.target)) ? [...current] : [...current, config.target];
      if (config.mode === 'move') updated = updated.filter(c => !same(c, config.source));

      if (updated.join(',') === current.join(',')) {
        console.log(label, '→ already up to date', current);
        return 'skipped';
      }

      if (config.dryRun) {
        console.log(label, '→ (dry run)', current, '⇒', updated);
        return 'planned';
      }

      const data = new FormData(form); // keeps every existing field (notes, tags, token…)
      data.set('bookmark[collection_names]', updated.join(', '));
      const after = await request(new URL(form.getAttribute('action'), BASE).href, {
        method: 'POST',
        body: data,
      });

      const error = after.querySelector('#error, .error');
      if (error) {
        console.error(label, '→ error:', error.textContent.trim());
        return 'fail';
      }
      console.log(label, '→ OK', updated);
      return 'ok';
    } catch (e) {
      console.error(label, '→', e.message);
      return 'fail';
    }
  }

  // First page to read. On a bookmark list: that list, filters included. Otherwise: the source collection.
  function listUrl(source) {
    const onList = /\/bookmarks$/.test(location.pathname);
    const start = new URL(onList ? location.href : `${BASE}/collections/${encodeURIComponent(source)}/bookmarks`);
    start.searchParams.delete('page'); // always start from page 1 of the results

    // Ask AO3 for completed works only, so fewer pages have to be read
    // (unless the search box already says something about "complete")
    const QUERY = 'bookmark_search[bookmarkable_query]';
    const query = (start.searchParams.get(QUERY) || '').trim();
    if (!/\bcomplete\s*:/i.test(query)) start.searchParams.set(QUERY, `${query} complete:true`.trim());
    return start.href;
  }

  // Reads one page of results: the IDs of YOUR bookmarks of COMPLETE works
  // (only bookmarks with an "Edit" link are yours) and the URL of the next page
  async function readPage(url) {
    await pace();
    const doc = await request(url);
    const ids = [];
    doc.querySelectorAll('li.bookmark').forEach(li => {
      const edit = li.querySelector('a[href*="/bookmarks/"][href$="/edit"]');
      const m = edit && edit.getAttribute('href').match(/bookmarks\/(\d+)\/edit/);
      if (!m) return;
      if (!li.querySelector('.required-tags .complete-yes')) return;
      ids.push(m[1]);
    });
    const next = doc.querySelector('ol.pagination li.next a');
    return { ids, next: next ? new URL(next.getAttribute('href'), BASE).href : null };
  }

  // firstPage: the first page of results, when it has already been read
  async function run(config, onProgress = () => {}, firstPage = null) {
    console.log('Configuration:', config);

    // 1. Collect the bookmarks to process, page after page
    const ids = new Set(firstPage ? firstPage.ids : []);
    let url = firstPage ? firstPage.next : listUrl(config.source);
    let page = firstPage ? 2 : 1;
    while (url) {
      console.log(`Reading page ${page}:`, url);
      onProgress(`Reading page ${page}…`);
      const result = await readPage(url);
      result.ids.forEach(id => ids.add(id));
      url = result.next;
      page++;
    }

    const list = [...ids].slice(0, config.limit);
    console.log(`${ids.size} completed bookmark(s) of yours found, ${list.length} to process.`);
    if (!list.length) {
      alert('Nothing to do: no completed bookmark of yours was found. Check the collection name and that you are logged in.');
      return;
    }

    // 2. Edit each bookmark
    const count = { ok: 0, planned: 0, skipped: 0, fail: 0 };
    for (const [i, id] of list.entries()) {
      onProgress(`Moving ${i + 1}/${list.length}…`);
      await pace();
      count[await moveOne(id, config, `[${i + 1}/${list.length}] bookmark ${id}`)]++;
    }

    const result = config.dryRun ? `Dry run done: ${count.planned} to change` : `Done: ${count.ok} changed`;
    const summary = `${result}, ${count.skipped} skipped, ${count.fail} failed. Details in the console (F12).`;
    console.log(summary);
    alert(summary);
  }

  // --- Starting a run -------------------------------------------------------

  let running = false; // a whole-list run is in progress
  let pending = 0;     // single moves queued or in progress
  let queue = Promise.resolve();

  function busy() {
    if (running || pending) alert('A run is already in progress in this tab.');
    return running || pending > 0;
  }

  async function start(config, onProgress) {
    running = true;
    try {
      await run(config, onProgress);
    } catch (e) {
      console.error(e);
      alert('Error: ' + e.message);
    } finally {
      running = false;
    }
  }

  GM_registerMenuCommand('Move completed bookmarks…', async () => {
    if (busy()) return;
    const config = askConfig();
    if (!config) return;
    alert('Started. Keep this tab open; progress is shown in the console (F12).');
    await start(config);
  });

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

  async function onMoveAllClick(a) {
    if (busy()) return;
    running = true;
    a.dataset.state = 'running';
    try {
      // Look first: no question is asked when there is nothing to move
      a.textContent = 'Checking…';
      const first = await readPage(listUrl());
      if (!first.ids.length && !first.next) {
        alert('No completed work in this list: nothing to move.');
        return;
      }

      const collections = savedCollections() || askCollections();
      if (!collections) return;
      const found = first.next ? `${first.ids.length} or more (several pages)` : first.ids.length;
      const ok = confirm(
        `Completed bookmarks found: ${found}.\n\n` +
        `Move them from ${collections.source} to ${collections.target}?\n\n` +
        'Keep this tab open until the summary appears.'
      );
      if (!ok) return;
      await run({ ...collections, mode: 'move', limit: Infinity, dryRun: false }, text => { a.textContent = text; }, first);
    } catch (e) {
      console.error(e);
      alert('Error: ' + e.message);
    } finally {
      running = false;
      delete a.dataset.state;
      refreshLabels();
    }
  }

  function onMoveOneClick(a, id) {
    if (a.dataset.state) return; // already queued, moving or moved
    if (running) { alert('A run is already in progress in this tab.'); return; }
    const collections = savedCollections() || askCollections();
    if (!collections) return;

    a.dataset.state = 'queued';
    a.textContent = 'Queued…';
    pending++;
    queue = queue.then(async () => {
      await pace();
      a.textContent = 'Moving…';
      const result = await moveOne(id, { ...collections, mode: 'move', dryRun: false }, `bookmark ${id}`);
      if (result === 'ok') {
        a.textContent = 'Moved ✓';
      } else if (result === 'skipped') {
        a.textContent = 'Not in source';
      } else {
        a.textContent = 'Failed, retry?';
        delete a.dataset.state;
      }
      pending--;
    });
  }

  // 1. One button for the whole list, next to AO3's own page actions
  if (/\/bookmarks$/.test(location.pathname)) {
    const nav = document.querySelector('#main > ul.navigation.actions');
    if (nav) addButton(nav, nav.firstChild, () => `Move completed → ${targetLabel()}`, onMoveAllClick);
  }

  // 2. One button per completed work, in your own bookmark's actions, before "Edit"
  document.querySelectorAll('li.bookmark').forEach(li => {
    if (!li.querySelector('.required-tags .complete-yes')) return;
    const edit = li.querySelector('li.own ul.actions a[href*="/bookmarks/"][href$="/edit"]');
    const m = edit && edit.getAttribute('href').match(/bookmarks\/(\d+)\/edit/);
    if (!m) return;
    addButton(edit.closest('ul'), edit.closest('li'), () => `Move to ${targetLabel()}`, a => onMoveOneClick(a, m[1]));
  });
})();
