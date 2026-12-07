// ==UserScript==
// @name         AO3 Bookmark Mover: move completed bookmarks between collections
// @namespace    https://github.com/lostquill
// @version      1.2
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

  function askConfig() {
    // On a collection page, that collection is suggested as the source
    const fromPath = location.pathname.match(/^\/collections\/([^/]+)/);
    const fromQuery = new URLSearchParams(location.search).get('collection_id');
    const suggested = (fromPath && fromPath[1]) || fromQuery || GM_getValue('source', '');

    const source = (prompt('Source collection (short name):', suggested) || '').trim();
    if (!source) return null;
    const target = (prompt('Target collection (short name):', GM_getValue('target', '')) || '').trim();
    if (!target) return null;
    if (same(source, target)) { alert('Source and target must be different.'); return null; }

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

    GM_setValue('source', source);
    GM_setValue('target', target);
    return { source, target, mode, limit, dryRun };
  }

  async function run(config) {
    console.log('Configuration:', config);

    // 1. Collect the IDs of YOUR bookmarks of COMPLETE works
    //    (only bookmarks with an "Edit" link are yours)
    const ids = new Set();

    // Started from a bookmark list: use that page, filters included. Otherwise: the source collection.
    let url;
    if (/\/bookmarks$/.test(location.pathname)) {
      const start = new URL(location.href);
      start.searchParams.delete('page'); // always start from page 1 of the results
      url = start.href;
    } else {
      url = `${BASE}/collections/${encodeURIComponent(config.source)}/bookmarks`;
    }
    console.log('Starting point:', url);

    let page = 1;
    while (url) {
      console.log(`Reading page ${page}…`);
      const doc = await request(url);
      doc.querySelectorAll('li.bookmark').forEach(li => {
        const edit = li.querySelector('a[href*="/bookmarks/"][href$="/edit"]');
        const m = edit && edit.getAttribute('href').match(/bookmarks\/(\d+)\/edit/);
        if (!m) return;
        if (!li.querySelector('.required-tags .complete-yes')) return;
        ids.add(m[1]);
      });
      const next = doc.querySelector('ol.pagination li.next a');
      url = next ? new URL(next.getAttribute('href'), BASE).href : null;
      page++;
      if (url) await sleep(DELAY_MS);
    }

    const list = [...ids].slice(0, config.limit);
    console.log(`${ids.size} completed bookmark(s) of yours found, ${list.length} to process.`);
    if (!list.length) {
      alert('Nothing found: check the collection name and that you are logged in.');
      return;
    }

    // 2. Edit each bookmark
    let ok = 0, planned = 0, skipped = 0, fail = 0;
    for (const [i, id] of list.entries()) {
      await sleep(DELAY_MS);
      const label = `[${i + 1}/${list.length}] bookmark ${id}`;
      try {
        const doc = await request(`${BASE}/bookmarks/${id}/edit`);
        const input = doc.querySelector('[name="bookmark[collection_names]"]');
        if (!input) { console.warn(label, '→ collections field not found'); fail++; continue; }

        const form = input.closest('form');
        const current = input.value.split(',').map(s => s.trim()).filter(Boolean);

        // Never touch a bookmark that isn't in the source collection
        if (!current.some(c => same(c, config.source))) {
          console.log(label, '→ not in the source collection, skipped', current);
          skipped++;
          continue;
        }

        let updated = current.some(c => same(c, config.target)) ? [...current] : [...current, config.target];
        if (config.mode === 'move') updated = updated.filter(c => !same(c, config.source));

        if (updated.join(',') === current.join(',')) {
          console.log(label, '→ already up to date', current);
          skipped++;
          continue;
        }

        if (config.dryRun) {
          console.log(label, '→ (dry run)', current, '⇒', updated);
          planned++;
          continue;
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
          fail++;
        } else {
          console.log(label, '→ OK', updated);
          ok++;
        }
      } catch (e) {
        console.error(label, '→', e.message);
        fail++;
      }
    }

    const result = config.dryRun ? `Dry run done: ${planned} to change` : `Done: ${ok} changed`;
    const summary = `${result}, ${skipped} skipped, ${fail} failed. Details in the console (F12).`;
    console.log(summary);
    alert(summary);
  }

  let running = false;
  GM_registerMenuCommand('Move completed bookmarks…', async () => {
    if (running) { alert('A run is already in progress in this tab.'); return; }
    const config = askConfig();
    if (!config) return;
    running = true;
    alert('Started. Keep this tab open; progress is shown in the console (F12).');
    try {
      await run(config);
    } catch (e) {
      console.error(e);
      alert('Error: ' + e.message);
    } finally {
      running = false;
    }
  });
})();
