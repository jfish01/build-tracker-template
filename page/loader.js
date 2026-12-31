'use strict';
/* Data layer. It loads the saved data, keeps it live, and saves one small change at a time.
   There are three places to save, and the screens do not know which one is used:
   1. The data file of tracker.js, when that program shows this page. This is the normal way. Codex and Claude use the same file with tracker.js. docs/DATA.md has the same format for them.
   2. The database of a private Claude artifact, when this page runs as one.
   3. The storage of this browser, when a person opens index.html directly. No AI session can read it.

   HOW THE DATA IS SAVED (for an AI session that reads or writes it)
   builds/{build}              Settings of one build: {name, goal, type, repo, folder, check, categories, tabs, addedAt, archived}
   builds/{build}/data/{x}     All data of that build. {x} is a kind, a point and an id, for example plan.R1:
     plan.{id}       One release: {title, category, size: S|M|L, gate: Required|Later, dependencies: [ids], order, added: date,
                     fields: {Goal, 'How to check it', Decided, Files, Tests, Parts: '1. First part 2. Second part'}}
     progress.{id}   Its state: {status, links: ['pr:12'], evidence, notes, urgent, check: {where, first, do: [steps], see}}
                     status: Not started | Building | Needs your check | Built, Can't Test Yet | Done | On hold
     meta.runsheet   The batches: {batches: [{name, goal, ids: [release ids in order], plannedAt, startedAt, acceptedAt}]}
     meta.tags       The tag list: {items: [{id, name, color, removed}]}. progress.{id}.tags = [tag ids]. The owner changes both on the page.
     tasks.{id}      {title, why, steps: [{text, done}], links: [{label, url}], doneWhen, owner: you|claude, due, high, status: todo|doing|waiting|done, notes: [{at, by, text}], addedAt, addedBy}
                     Required Actions shows each open task of the owner. Say in the title what is needed. Write 4 to 6 steps that say where to click.
                     A step can have link: {label, url} and copy: ['text to paste']. More fields: type: 'Account or key'|Test|Decision|Approval|Other,
                     release, blocks: 'Batch 6' (that batch needs it), after: [task ids that come first]. An Approval also has reply (the words to send) and thread: {label, url}.
     questions.{id}  {num, title, text, why, release, group: planning|fix|feature, options: [{key, text}], recommended, askedAt}. The page makes the group Blockers itself. The owner adds answer, answerText, answeredAt. Claude adds readAt.
     sources.{id}    {name, start, domain, login, ids: [{label, value}], keys: [{name, can, where, ends}], manager, state: connected|fix|off, lastCheck, loaded, notes}
     audit.{id}      {title, rate: must|later|drop, area, kind: fix|simplify|add, size, found, effect, fix, proof, relation: new, order}
     steps.{id}, meta.settings, meta.seen   The page writes them.
     meta.personal   Private notes of the owner. Never read or write it.
   ideas/{id}                  {name, line, stage: Idea|Thinking|Ready, addedAt, archived, build}
   Rules: read a document just before you write it and send its version (ifVersion). Use merge, so other fields stay.
   Never save a password, key or token. Only the owner sets a release to Done, starts or accepts a batch, and answers questions.

   HOW THE PAGE SAVES: T.commit(path, change) runs the change on the copy here, then again on the newest saved copy, and saves that.
   So another session's work is never erased, and fields this page does not know stay as they are.
   T.use(build) chooses the build. T.get, T.ids and T.commit then read and write only that build. T.raw uses full paths.
   One build may keep its data in root collections (plan/{id}, progress/{id} and so on). window.OWN then describes it. */
{
  window.AI = 'Claude';                // the name of the main AI. tracker.js can change it to Codex
  const THEME_KEY = 'build-tracker-theme';
  const applyTheme = theme => {
    document.documentElement.dataset.theme = theme;
    document.getElementById('theme').textContent = theme === 'dark' ? 'Light' : 'Dark';
  };
  let theme = 'light';
  try { if (localStorage.getItem(THEME_KEY) === 'dark') theme = 'dark'; } catch { /* Light is the default. */ }
  applyTheme(theme);

  const KINDS = BT.KINDS;
  const OWN = window.OWN || null;
  const GONE = Symbol('gone');
  const LIVE_MAX = 60;                // a page may hold 64 live connections
  const server = new Map();           // full path -> newest saved copy
  const pending = new Map();          // full path -> [change, ...] not saved yet
  const listeners = [];
  const attached = new Map();         // build id -> {live, stop, loaded}
  const plans = new Map();            // build id -> its releases, made when somebody asks
  const clone = v => JSON.parse(JSON.stringify(v ?? {}));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  let db = null, busy = false, saveText = 'Loading', cur = OWN?.id || '', live = 0;

  const isRoot = id => !!OWN && id === OWN.id;
  const full = (path, id = cur) => isRoot(id) ? path : 'builds/' + id + '/data/' + path.replace('/', '.');
  const buildOf = path => /^builds\/([^/]+)\/data\//.exec(path)?.[1] || (/^(builds|ideas)\//.test(path) ? '' : OWN?.id || '');
  const run = (start, list) => { let copy = start; for (const change of list) { if (change === GONE) copy = null; else change(copy ??= {}); } return copy; };

  const raw = {
    get(path) { const list = pending.get(path); return list ? run(server.has(path) ? clone(server.get(path)) : null, list) ?? undefined : server.get(path); },
    ids(prefix) {
      const out = new Set();
      for (const map of [server, pending]) for (const p of map.keys()) if (p.startsWith(prefix)) { const id = p.slice(prefix.length); if (!id.includes('/')) out.add(id); }
      return pending.size ? [...out].filter(id => raw.get(prefix + id) !== undefined) : [...out];
    },
    paths() { return [...new Set([...server.keys(), ...pending.keys()])].filter(p => raw.get(p) !== undefined); },
    commit(path, change) {
      if (!T.ready || T.readOnly) { say('Not saved: ' + (T.why || 'the saved data did not load. Reload the page.')); return false; }
      const made = /^builds\/([^/]+)$/.exec(path)?.[1];
      if (made && !isRoot(made) && !attached.has(made) && !server.has(path)) attached.set(made, {loaded: true, stop: null});   // a new build has no saved data to wait for
      pending.set(path, [...(pending.get(path) || []), change]);
      plans.delete(buildOf(path));
      say('Saving'); emit(); flush();
      return true;
    },
    remove(path) { return raw.commit(path, GONE); }
  };
  const T = window.T = {
    ready: false, readOnly: false, local: false, tool: '', lead: 'claude', leads: {claude: 'Claude', codex: 'Codex'}, why: '', trouble: '', downloads: null, kinds: KINDS, raw,
    setTheme(theme) {
      applyTheme(theme);
      try { localStorage.setItem(THEME_KEY, theme); } catch { /* The choice still works on this page. */ }
    },
    get saveText() { return saveText; },
    get cur() { return cur; },
    get plan() { if (!plans.has(cur)) plans.set(cur, mergePlan(cur)); return plans.get(cur); },
    use(id) { cur = id; },
    path: full,
    isRoot, loaded: id => isRoot(id) || !!attached.get(id)?.loaded || T.readOnly,
    onChange(fn) { listeners.push(fn); },
    get: path => raw.get(full(path)),
    ids: col => raw.ids(isRoot(cur) ? col + '/' : full(col + '/')),
    commit: (path, change) => raw.commit(full(path), change),
    /* Deletes one build with all its data. The page uses it only for the example. */
    async removeBuild(id) { for (const p of raw.paths()) if (p.startsWith('builds/' + id + '/data/')) raw.remove(p); return raw.remove('builds/' + id); }
  };
  function emit() { for (const fn of listeners) fn(); }
  function say(text) { saveText = text; const el = document.getElementById('save-state'); if (el) el.textContent = text; }

  /* ---------- the data file of tracker.js, with the same few functions as the Claude database ---------- */
  async function api(route, body) {
    let res;
    try { res = await fetch(route, body ? {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Build-Tracker': '1'}, body: JSON.stringify(body)} : {cache: 'no-store'}); } catch { throw {code: 'stopped'}; }
    if (!res.ok) throw {code: res.status === 409 ? 'changed' : 'refused'};
    return res.json();
  }
  async function fileStore() {
    const ears = new Set();
    let all = await api('api/data'), lost = 0, polling = false;
    T.tool = all.config.command; window.AI = T.leads[all.config.lead] || 'Claude'; T.lead = all.config.lead;
    const snap = (id, d) => ({id, exists: !!d, data: () => d?.data, metadata: {}});
    const list = col => ({metadata: {}, docs: Object.keys(all.docs).filter(p => p.startsWith(col + '/') && !p.slice(col.length + 1).includes('/')).map(p => snap(p.slice(col.length + 1), all.docs[p]))});
    async function poll() {
      if (polling) return;
      polling = true;
      try {
        const next = await api('api/data?since=' + all.rev);
        if (lost > 1) { T.trouble = ''; say('Saved'); emit(); if (pending.size) flush(); }
        lost = 0;
        if (!next.same) { all = next; for (const ear of [...ears]) ear(); }
      } catch { if (++lost === 2) { T.trouble = 'The tracker program does not answer. Open it again (Start Build Tracker, or: ' + T.tool + ' start). Keep this page open.'; say('Not connected'); emit(); } }
      polling = false;
    }
    setInterval(poll, 2000);
    addEventListener('focus', poll);
    const read = new Map();             // path -> the version that the next save is made from
    const save = async (path, data) => { const v = (await api('api/doc', {path, data, version: read.get(path) ?? 0})).version; if (data) all.docs[path] = {v, data}; else delete all.docs[path]; };
    return {
      doc: path => ({
        async get() { const next = await api('api/data?since=' + all.rev); if (!next.same) { all = next; for (const ear of [...ears]) ear(); } read.set(path, all.docs[path]?.v || 0); return snap(path, all.docs[path]); },
        set: data => save(path, data),
        delete: () => save(path, null)
      }),
      collection: col => ({async get() { return list(col); }, onSnapshot(next) { const ear = () => next(list(col)); ears.add(ear); return () => ears.delete(ear); }})
    };
  }

  /* ---------- the storage of this browser, with the same few functions as the Claude database ---------- */
  function browserStore() {
    const PRE = 'build-tracker/', box = window.localStorage, ears = new Set();
    box.setItem(PRE + 'test', '1'); box.removeItem(PRE + 'test');
    const read = key => { try { const v = JSON.parse(box.getItem(key)); return v && typeof v === 'object' && !Array.isArray(v) ? v : undefined; } catch { return undefined; } };
    const snap = (id, v) => ({id, exists: v !== undefined, data: () => v, metadata: {}});
    addEventListener('storage', e => { if (e.key === null || e.key.startsWith(PRE)) for (const ear of ears) ear(e.key); });
    return {
      doc: path => ({
        async get() { return snap(path, read(PRE + path)); },
        async set(v) { try { box.setItem(PRE + path, JSON.stringify(v)); } catch { throw {code: 'full'}; } },
        async delete() { box.removeItem(PRE + path); }
      }),
      collection: path => {
        const list = () => { const at = PRE + path + '/', docs = []; for (let n = 0; n < box.length; n++) { const k = box.key(n), id = k.startsWith(at) ? k.slice(at.length) : ''; if (id && !id.includes('/')) { const v = read(k); if (v) docs.push(snap(id, v)); } } return {docs, metadata: {}}; };
        return {async get() { return list(); }, onSnapshot(next) { const ear = key => { if (key === null || key.startsWith(PRE + path + '/')) next(list()); }; ears.add(ear); return () => ears.delete(ear); }};
      }
    };
  }

  /* ---------- save ---------- */
  async function fresh(path) {
    for (let i = 0; i < 4; i++) {
      const snap = await db.doc(path).get();
      if (!snap.metadata?.fromCache) return snap.exists ? clone(snap.data()) : null;
      await wait(1200);
    }
    throw Object.assign(Error('cache'), {code: 'unavailable'});
  }
  async function flush() {
    if (busy) return;
    busy = true;
    let tries = 0;
    while (pending.size) {
      const [path, list] = pending.entries().next().value;
      const count = list.length;
      try {
        const next = run(await fresh(path), list.slice(0, count));
        if (next) { await db.doc(path).set(next); server.set(path, next); } else { await db.doc(path).delete(); server.delete(path); }
        plans.delete(buildOf(path));
        if (/^builds\/[^/]+$/.test(path)) setTimeout(later);
        const left = (pending.get(path) || []).slice(count);
        pending.delete(path);
        if (left.length) pending.set(path, left);
        tries = 0; T.trouble = '';
        say(pending.size ? 'Saving' : 'Saved');
      } catch (e) {
        if (e?.code === 'full') { T.trouble = 'Not saved. This browser has no more space for this page. Save a backup now, and keep this page open until you have it.'; say('Not saved: no space.'); break; }
        if (++tries > 5) { T.trouble = 'Not saved. Keep this page open and save a backup.'; say('Not saved: ' + (e?.code || 'error') + '. Keep this page open and save a backup.'); break; }
        say('Not saved yet. Trying again.');
        await wait(1500 * tries);
      }
    }
    busy = false;
    emit();
  }
  window.addEventListener('beforeunload', e => { if (pending.size) { e.preventDefault(); e.returnValue = ''; } });

  function mergePlan(id) {
    const was = cur; cur = id;
    const base = isRoot(id) ? OWN.plan || [] : [], byId = new Map(base.map(i => [i.id, i]));
    for (const key of T.ids('plan')) {
      const x = T.get('plan/' + key);
      if (!x || typeof x !== 'object') continue;
      if (x.deleted === true) { byId.delete(key); continue; }
      const old = byId.get(key);
      if (old) byId.set(key, {...old, ...x, id: key, fields: {...old.fields, ...(x.fields || {})}});
      else if (typeof x.title === 'string') byId.set(key, {category: 'Other', gate: 'Future', batch: '', dependencies: [], status: 'Not started', fields: {}, touches: '', hours: [], links: [], ...x, id: key});
    }
    cur = was;
    const list = v => Array.isArray(v) ? v : [];
    return [...byId.values()].map(i => ({...i, title: String(i.title), fields: i.fields && typeof i.fields === 'object' ? i.fields : {}, links: list(i.links), hours: list(i.hours), dependencies: list(i.dependencies).filter(d => byId.has(d))}))
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  }

  /* ---------- load ---------- */
  function take(col, snap) {
    const seen = new Set();
    for (const d of snap.docs) { server.set(col + '/' + d.id, clone(d.data())); seen.add(d.id); }
    if (!snap.metadata?.fromCache) for (const p of [...server.keys()]) if (p.startsWith(col + '/') && !p.slice(col.length + 1).includes('/') && !seen.has(p.slice(col.length + 1))) server.delete(p);
    plans.delete(buildOf(col + '/x'));
  }
  async function load(col) {
    for (let i = 0; i < 4; i++) {
      const snap = await db.collection(col).get();
      if (!snap.metadata?.fromCache) return take(col, snap);
      await wait(1500);
    }
    throw Error('cache');
  }
  function listen(col, after = () => {}) {
    if (live >= LIVE_MAX) return null;
    live++;
    const stop = db.collection(col).onSnapshot(snap => { if (snap.metadata?.fromCache || snap.docs.some(d => d.metadata?.hasPendingWrites)) return; take(col, snap); after(); emit(); },
      () => { live--; say('Live updates stopped. Reload the page to see new changes.'); });
    return () => { live--; stop(); };
  }
  /* Loads the data of each build. An archived build is read one time and gets no live connection. */
  async function attach() {
    const ids = raw.ids('builds/').filter(id => !isRoot(id));
    for (const [id, a] of attached) if (!ids.includes(id)) { a.stop?.(); attached.delete(id); for (const p of [...server.keys()]) if (p.startsWith('builds/' + id + '/data/')) server.delete(p); }
    await Promise.all(ids.map(async id => {
      const col = 'builds/' + id + '/data', want = raw.get('builds/' + id)?.archived !== true;
      let a = attached.get(id);
      if (!a) { attached.set(id, a = {loaded: false, stop: null}); try { await load(col); a.loaded = true; } catch (e) { attached.delete(id); throw e; } }
      if (want && !a.stop && attached.get(id) === a) a.stop = listen(col); else if (!want && a.stop) { a.stop(); a.stop = null; }
    }));
  }
  const later = () => { attach().then(emit, () => say('One build did not load. Reload the page.')); };
  function startApp() { for (const src of ['overview.js', 'actions.js', 'app.js']) { const s = document.createElement('script'); s.src = src; s.async = false; document.body.appendChild(s); } }

  (async () => {
    const note = document.getElementById('load-status');
    const slow = setTimeout(() => { if (note) note.textContent = 'The saved data is slow to load. Keep this page open.'; }, 10000);
    /* A Claude artifact runs in a frame. tracker.js shows the page at localhost. This browser is the store only for a page that a person opened directly. */
    const alone = !window.claude && window.top === window && !OWN, byTool = alone && /^https?:$/.test(location.protocol);
    T.local = alone && !byTool;
    try {
      if (byTool) db = await fileStore();
      else if (T.local) db = browserStore();
      else { db = await window.claude?.use?.('db'); T.downloads = await window.claude?.use?.('downloads') ?? null; }
    } catch { if (byTool) T.why = 'the tracker program does not answer. Start it again, then reload this page.'; if (T.local) T.why = 'this browser does not let the page save. Check that site data is allowed and that this is not a private window, or use another browser.'; }
    try {
      if (!db) throw Error('nodb');
      const cols = [...(OWN ? KINDS : []), 'builds', 'ideas'];
      await Promise.all(cols.map(load));
      await attach();
      T.ready = true;
      say(T.local ? 'Saved in this browser' : T.tool ? 'Saved on this computer' : 'Saved data loaded');
      for (const col of cols) listen(col, col === 'builds' ? later : undefined);
    } catch {
      T.readOnly = true;
      server.clear(); plans.clear();
      say('Read only');
    }
    clearTimeout(slow);
    startApp();
  })();
}
