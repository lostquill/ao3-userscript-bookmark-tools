// ==UserScript==
// @name         AO3 Bookmark Tools
// @namespace    https://github.com/lostquill
// @version      1.7
// @description  Sort your AO3 bookmarks between two collections (e.g. "WIP" and "TBR"): move completed works in one go, from your lists or from a work's page
// @author       LostQuill
// @license      MIT
// @homepageURL  https://github.com/lostquill/ao3-bookmark-tools
// @supportURL   https://github.com/lostquill/ao3-bookmark-tools/issues
// @downloadURL  https://raw.githubusercontent.com/lostquill/ao3-bookmark-tools/main/ao3-bookmark-tools.user.js
// @updateURL    https://raw.githubusercontent.com/lostquill/ao3-bookmark-tools/main/ao3-bookmark-tools.user.js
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
    const target = GM_getValue('target', '');
    return target ? { target, wip: GM_getValue('source', '') || '' } : null;
  }

  const targetLabel = () => GM_getValue('label', '') || 'TBR';
  const wipLabel = () => GM_getValue('wipLabel', '') || 'WIP';

  // Settings on their own, from the Tampermonkey menu, on any page
  function askSettings() {
    if (!askCollections()) return;
    const answer = prompt(
      "Bookmarks created by the 'Add to' button on a work's page: 'public' or 'private'?",
      GM_getValue('private', false) ? 'private' : 'public'
    );
    if (answer !== null) {
      const choice = answer.trim().toLowerCase();
      if (choice !== 'public' && choice !== 'private') { alert("Type 'public' or 'private'."); return; }
      GM_setValue('private', choice === 'private');
    }
    alert('Settings saved. Reload the page to update the buttons.');
  }

  function askCollections() {
    const target = (prompt(
      'Target collection: where completed works go (short name, as in its URL):',
      GM_getValue('target', '')
    ) || '').trim();
    if (!target) return null;

    // Never asked before: suggest the collection of the current page
    const page = pageCollection();
    const savedWip = GM_getValue('source', null);
    const suggested = savedWip !== null ? savedWip : (page && !same(page, target) ? page : '');
    const wipAnswer = prompt(
      'Optional: collection to remove the works from when they move, such as your works-in-progress collection.\n' +
      'Leave empty to only add them to the target.',
      suggested
    );
    if (wipAnswer === null) return null;
    const wip = wipAnswer.trim();
    if (wip && same(wip, target)) { alert('The two collections must be different.'); return null; }

    const label = (prompt('Name of the target shown on the buttons:', targetLabel()) || '').trim() || targetLabel();
    if (wip) {
      const name = (prompt('Name of the optional collection shown on the buttons:', wipLabel()) || '').trim() || wipLabel();
      GM_setValue('wipLabel', name);
    }

    GM_setValue('target', target);
    GM_setValue('source', wip);
    GM_setValue('label', label);
    refreshLabels();
    return { target, wip };
  }

  function askConfig() {
    const collections = askCollections();
    if (!collections) return null;

    const modeStr = prompt("Mode: 'move' (also remove from the optional collection) or 'add' (only add to the target):", 'move');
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
    return { add: collections.target, remove: mode === 'move' ? collections.wip : '', limit, dryRun };
  }

  // Says why the whole list can't be processed here, or returns false when all is fine
  function wrongPage(collections) {
    const page = pageCollection();
    if (!page || !onBookmarkList()) return 'Open the bookmarks of a collection first.';
    if (same(page, collections.target)) return `This is the target collection (${collections.target}): nothing to move here.`;
    return false;
  }

  // --- Moving bookmarks -----------------------------------------------------

  // Edits one bookmark: adds it to the collection config.add and, when config.remove
  // is set, removes it from that one. Its other collections are never touched.
  // Returns 'ok', 'planned' (dry run), 'skipped' or 'fail'.
  async function moveOne(id, config, label) {
    try {
      const doc = await request(`${BASE}/bookmarks/${id}/edit`);
      const input = doc.querySelector('[name="bookmark[collection_names]"]');
      if (!input) { console.warn(label, '→ collections field not found'); return 'fail'; }

      const form = input.closest('form');
      const current = input.value.split(',').map(s => s.trim()).filter(Boolean);

      let updated = current.some(c => same(c, config.add)) ? [...current] : [...current, config.add];
      if (config.remove) updated = updated.filter(c => !same(c, config.remove));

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

  // First page to read: the list on screen, filters included
  function listUrl(complete = true) {
    const start = new URL(location.href);
    start.hash = '';
    start.searchParams.delete('page'); // always start from page 1 of the results

    // Ask AO3 for the works we want only (completed, or in progress), so fewer pages have to be read
    // (unless the search box already says something about "complete")
    const QUERY = 'bookmark_search[bookmarkable_query]';
    const query = (start.searchParams.get(QUERY) || '').trim();
    if (!/\bcomplete\s*:/i.test(query)) start.searchParams.set(QUERY, `${query} complete:${complete}`.trim());
    return start.href;
  }

  // Reads one page of results: the IDs of YOUR bookmarks of completed works, or of
  // works in progress (only bookmarks with an "Edit" link are yours), and the URL
  // of the next page
  async function readPage(url, complete = true) {
    await pace();
    const doc = await request(url);
    const ids = [];
    doc.querySelectorAll('li.bookmark').forEach(li => {
      const edit = li.querySelector('a[href*="/bookmarks/"][href$="/edit"]');
      const m = edit && edit.getAttribute('href').match(/bookmarks\/(\d+)\/edit/);
      if (!m) return;
      if (!li.querySelector(complete ? '.required-tags .complete-yes' : '.required-tags .complete-no')) return;
      ids.push(m[1]);
    });
    const next = doc.querySelector('ol.pagination li.next a');
    return { ids, next: next ? new URL(next.getAttribute('href'), BASE).href : null };
  }

  // config.complete: process completed works (the default) or works in progress
  // firstPage: the first page of results, when it has already been read
  async function run(config, onProgress = () => {}, firstPage = null) {
    console.log('Configuration:', config);
    const complete = config.complete !== false;
    const kind = complete ? 'completed' : 'in-progress';

    // 1. Collect the bookmarks to process, page after page
    const ids = new Set(firstPage ? firstPage.ids : []);
    let url = firstPage ? firstPage.next : listUrl(complete);
    let page = firstPage ? 2 : 1;
    while (url) {
      console.log(`Reading page ${page}:`, url);
      onProgress(`Reading page ${page}…`);
      const result = await readPage(url, complete);
      result.ids.forEach(id => ids.add(id));
      url = result.next;
      page++;
    }

    const list = [...ids].slice(0, config.limit);
    console.log(`${ids.size} ${kind} bookmark(s) of yours found, ${list.length} to process.`);
    if (!list.length) {
      alert(`Nothing to do: no ${kind} bookmark of yours was found in this list.`);
      return;
    }

    // 2. Edit each bookmark
    const count = { ok: 0, planned: 0, skipped: 0, fail: 0 };
    for (const [i, id] of list.entries()) {
      onProgress(`${config.remove ? 'Moving' : 'Adding'} ${i + 1}/${list.length}…`);
      await pace();
      count[await moveOne(id, config, `[${i + 1}/${list.length}] bookmark ${id}`)]++;
    }

    const result = config.dryRun ? `Dry run done: ${count.planned} to change` : `Done: ${count.ok} changed`;
    const summary = `${result}, ${count.skipped} already up to date, ${count.fail} failed. Details in the console (F12).`;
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

  // Advanced run from the Tampermonkey menu: add mode, maximum, dry run
  GM_registerMenuCommand('Move completed bookmarks…', async () => {
    if (busy()) return;
    if (!pageCollection() || !onBookmarkList()) { alert('Open the bookmarks of a collection first.'); return; }
    const config = askConfig();
    if (!config) return;
    const problem = wrongPage(savedCollections());
    if (problem) { alert(problem); return; }

    alert('Started. Keep this tab open; progress is shown in the console (F12).');
    running = true;
    try {
      await run(config);
    } catch (e) {
      console.error(e);
      alert('Error: ' + e.message);
    } finally {
      running = false;
    }
  });

  GM_registerMenuCommand('Bookmark Tools settings…', () => {
    if (busy()) return;
    askSettings();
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

  // Whole list: every completed work of the list, or every work in progress
  async function onMoveAllClick(a, complete) {
    if (busy()) return;
    running = true;
    a.dataset.state = 'running';
    try {
      // Look first: no question is asked when there is nothing to move
      a.textContent = 'Checking…';
      const first = await readPage(listUrl(complete), complete);
      if (!first.ids.length && !first.next) {
        alert(`No ${complete ? 'completed work' : 'work in progress'} in this list: nothing to move.`);
        return;
      }

      if (!savedCollections() && !askCollections()) return;
      const plan = listPlan(complete, () => false);
      if (!plan || !onBookmarkList()) {
        alert('Nothing to do: with these collections, these works are already where they belong.');
        return;
      }

      const found = first.next ? `${first.ids.length} or more (several pages)` : first.ids.length;
      const ok = confirm(
        `${complete ? 'Completed' : 'In-progress'} bookmarks found: ${found}.\n\n` +
        `Add them to ${plan.add}` + (plan.remove ? ` and remove them from ${plan.remove}?` : '?') + '\n\n' +
        'Keep this tab open until the summary appears.'
      );
      if (!ok) return;
      const config = { add: plan.add, remove: plan.remove, complete, limit: Infinity, dryRun: false };
      await run(config, text => { a.textContent = text; }, first);
    } catch (e) {
      console.error(e);
      alert('Error: ' + e.message);
    } finally {
      running = false;
      delete a.dataset.state;
      refreshLabels();
    }
  }

  // What the button of one bookmark in a list would do right now, or null when there
  // is nothing to do. Same rule as on a work's page: a completed work belongs in the
  // target, a work in progress in the optional collection.
  //   complete: is the work completed?   has(name): is the bookmark in that collection?
  function listPlan(complete, has) {
    const now = savedCollections();
    // Nothing set up yet: offer the script's main use, the first click asks for the settings
    if (!now) return complete ? { verb: 'Add', label: targetLabel() } : null;

    const page = pageCollection();
    const dest = complete ? now.target : now.wip;
    const other = complete ? now.wip : now.target;
    if (!dest || !page || same(page, dest) || has(dest)) return null;

    // On the other collection's own page: a real move. Elsewhere the work is only added.
    const moving = !!other && same(page, other);
    return {
      verb: moving ? 'Move' : 'Add',
      label: complete ? targetLabel() : wipLabel(),
      add: dest,
      remove: moving ? other : '',
    };
  }

  function onMoveOneClick(a, id, getPlan) {
    if (a.dataset.state) return; // already queued, moving or moved
    if (running) { alert('A run is already in progress in this tab.'); return; }
    if (!savedCollections() && !askCollections()) return;
    const plan = getPlan();
    if (!plan) {
      alert('Nothing to do: this work is already where it belongs, or no collection is set for it.');
      return;
    }

    a.dataset.state = 'queued';
    a.textContent = 'Queued…';
    pending++;
    queue = queue.then(async () => {
      await pace();
      a.textContent = plan.verb === 'Move' ? 'Moving…' : 'Adding…';
      const result = await moveOne(id, { add: plan.add, remove: plan.remove, dryRun: false }, `bookmark ${id}`);
      if (result === 'ok') {
        a.textContent = plan.verb === 'Move' ? 'Moved ✓' : 'Added ✓';
      } else if (result === 'skipped') {
        a.textContent = 'Already there';
      } else {
        a.textContent = 'Failed, retry?';
        delete a.dataset.state;
      }
      pending--;
    });
  }

  // Buttons only appear on a collection's pages: its bookmarks, and its home page
  const collection = pageCollection();
  const saved = savedCollections();
  if (collection) {
    // 1. Buttons for the whole list of bookmarks, next to AO3's own page actions: one for
    //    the completed works, one for the works in progress. Same rule as for one bookmark,
    //    so none on the page of the collection the works already belong to.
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

    // 2. One button per work that isn't where it belongs, in your own bookmark's actions
    //    (".own" is a <li> in a list of bookmarks, a <div> in a collection's recent bookmarks)
    document.querySelectorAll('li.bookmark').forEach(li => {
      const status = li.querySelector('.required-tags .complete-yes, .required-tags .complete-no');
      if (!status) return;
      const complete = status.classList.contains('complete-yes');
      const edit = li.querySelector('.own ul.actions a[href*="/bookmarks/"][href$="/edit"]');
      const m = edit && edit.getAttribute('href').match(/bookmarks\/(\d+)\/edit/);
      if (!m) return;
      const names = [...li.querySelectorAll('.own a[href*="/collections/"]')]
        .map(link => link.getAttribute('href').match(/\/collections\/([^/?#]+)/))
        .filter(Boolean)
        .map(name => decodeURIComponent(name[1]));
      const plan = () => listPlan(complete, name => names.some(n => same(n, name)));
      if (!plan()) return;
      // Between "Delete" and "Add To Collection"; before "Edit" if AO3 ever drops that link
      const actions = edit.closest('ul');
      const addToCollection = actions.querySelector('a[href$="/collection_items/new"]');
      const before = (addToCollection || edit).closest('li');
      const text = () => { const now = plan(); return now ? `${now.verb} to ${now.label}` : 'Up to date'; };
      addButton(actions, before, text, a => onMoveOneClick(a, m[1], plan));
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
    if (!savedCollections() && !askCollections()) return;
    const plan = workPlan();
    if (!plan) {
      alert('Nothing to do: this work is already where it belongs, or no collection is set for it.');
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
      if (creating) data.set('bookmark[private]', GM_getValue('private', false) ? '1' : '0');

      await pace();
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
      alert('Error: ' + e.message);
    }
  }

  const workNav = document.querySelector('ul.work.navigation.actions');
  const workBookmark = workNav && workNav.querySelector('li.bookmark');
  if (workBookmark && workPlan()) {
    const text = () => { const plan = workPlan(); return plan ? `${plan.verb} to ${plan.label}` : 'Up to date'; };
    addButton(workNav, workBookmark.nextSibling, text, onWorkClick);
  }
})();
