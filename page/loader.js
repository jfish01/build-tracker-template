'use strict';
/* HOW TO READ AND WRITE THIS TRACKER (for a Claude session)
   The plan and all progress are documents in the database of this page. Do not republish the page to change them.
   plan/{id}        One release. {title, short, order, category, size, type, dependencies: [ids], fields: {...}, added: date}
                    fields: Goal, Problem, Decided, Parts (list), How to check it, Files (list), Tests (list), Branch. Others also show.
                    {deleted: true} hides a release. To change a release, write only the changed fields.
   progress/{id}    Its state. {status, links: ['pr:12', 'issue:3'], evidence: text, notes: text, urgent: true, check: {...}}
                    check: {where, first, do: [steps], see, new: true}, or {none: 'why there is nothing to look at'}
   questions/{id}   {num: 'Q1', title, text, why, release: id, options: [{key: 'A', text}], recommended: 'A', askedAt: ISO time}
                    The owner adds answer, answerText and answeredAt. After you read an answer, add readAt.
   sources/{id}     One data source. {name, order, start, domain, login, ids: [{label, value}], keys: [{name, can, where, ends}],
                    manager, state: 'connected' | 'fix' | 'off', lastCheck, loaded, notes}. Dates are YYYY-MM-DD.
                    Never write a password, key value, token or recovery code here. manager is only a link to the saved item.
   meta/runsheet    {batches: [{name: 'Batch 1 · Short name', goal, ids: [release ids in order], plannedAt, startedAt, acceptedAt}]}
                    Set plannedAt (an ISO time) when the questions of a batch are answered. The page then shows "Planned" until the owner starts it.
   steps/{id}       Prompt steps that the owner ticked. meta/settings, meta/seen: the page writes them.
   meta/personal    PRIVATE notes and reminders of the owner. Never read or write it.
   Rules: read a document again just before you write it, and send its version (ifVersion). Use merge, so other fields stay.
   Use the exact status names from settings.js. Set a finished release to the "check" status with links and evidence.
   Only the owner sets the "done" status, startedAt, acceptedAt and answers, on the page.
   Ids: letters, digits and - only.

   HOW THE PAGE SAVES: T.commit(path, change) runs the change on the copy here, then again on the newest saved copy, and saves that.
   So the work of another session is not erased, and fields this page does not know stay as they are. */
{
  const COLLECTIONS = ['plan', 'progress', 'steps', 'meta', 'questions', 'sources'];
  const server = new Map();           // path -> newest saved copy
  const pending = new Map();          // path -> [change, ...] not saved yet
  const listeners = [];
  const PLAN = window.PLAN || {};
  const SAMPLE = !!PLAN.sample;
  const clone = v => JSON.parse(JSON.stringify(v ?? {}));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  let db = null, busy = false, saveText = 'Loading';

  const T = window.T = {
    ready: false, readOnly: false, downloads: null, plan: [], base: PLAN, sample: false,
    get saveText() { return saveText; },
    onChange(fn) { listeners.push(fn); },
    get(path) {
      const list = pending.get(path);
      if (!list) return server.get(path);
      const copy = clone(server.get(path));
      for (const change of list) change(copy);
      return copy;
    },
    ids(col) {
      const out = new Set();
      for (const map of [server, pending]) for (const p of map.keys()) if (p.startsWith(col + '/')) out.add(p.slice(col.length + 1));
      return [...out];
    },
    commit(path, change) {
      if (!T.ready || T.readOnly) { say('Not saved. This page is read only now.'); return false; }
      pending.set(path, [...(pending.get(path) || []), change]);
      say('Saving'); emit(); flush();
      return true;
    }
  };
  function emit() { for (const fn of listeners) fn(); }
  function say(text) { saveText = text; const el = document.getElementById('save-state'); if (el) el.textContent = text; }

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
        const next = await fresh(path) || {};
        for (const change of list.slice(0, count)) change(next);
        await db.doc(path).set(next);
        server.set(path, next);
        if (/^(plan|meta)\//.test(path)) mergePlan();
        const left = (pending.get(path) || []).slice(count);
        pending.delete(path);
        if (left.length) pending.set(path, left);
        tries = 0;
        say(pending.size ? 'Saving' : 'Saved');
      } catch (e) {
        if (e?.code === 'invalid_argument') {          // a viewer who may not write, or a text that is too long
          pending.delete(path); tries = 0;
          say('Not saved. Only the owner can change this tracker. If you are the owner, the text is too long.');
          continue;
        }
        if (++tries > 5) { say('Not saved: ' + (e?.code || 'error') + '. Keep this page open and use Export backup.'); break; }
        say('Not saved yet. Trying again.');
        await wait(1500 * tries);
      }
    }
    busy = false;
    emit();
  }
  window.addEventListener('beforeunload', e => { if (pending.size) { e.preventDefault(); e.returnValue = ''; } });

  function mergePlan() {
    T.sample = SAMPLE && !server.get('meta/settings')?.sampleRemoved;
    const byId = new Map((SAMPLE && !T.sample ? [] : PLAN.releases || []).map(i => [i.id, i]));
    for (const id of T.ids('plan')) {
      const x = server.get('plan/' + id);
      if (!x || typeof x !== 'object') continue;
      if (x.deleted === true) { byId.delete(id); continue; }
      const base = byId.get(id);
      if (base) byId.set(id, {...base, ...x, id, fields: {...base.fields, ...(x.fields || {})}});
      else if (typeof x.title === 'string') byId.set(id, {category: 'Other', dependencies: [], fields: {}, links: [], ...x, id});
    }
    T.plan = [...byId.values()].map(i => ({...i, fields: i.fields || {}, dependencies: (i.dependencies || []).filter(d => byId.has(d))}))
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  }
  function take(col, snap) {
    const seen = new Set();
    for (const d of snap.docs) { server.set(col + '/' + d.id, clone(d.data())); seen.add(d.id); }
    if (!snap.metadata?.fromCache) for (const p of [...server.keys()]) if (p.startsWith(col + '/') && !seen.has(p.slice(col.length + 1))) server.delete(p);
    if (col === 'plan' || col === 'meta') mergePlan();
  }
  function startApp() { const s = document.createElement('script'); s.src = 'app.js'; document.body.appendChild(s); }

  (async () => {
    const note = document.getElementById('load-status');
    const slow = setTimeout(() => { if (note) note.textContent = 'The saved data is slow to load. Keep this page open.'; }, 10000);
    try {
      db = await window.claude?.use?.('db');
      T.downloads = await window.claude?.use?.('downloads') ?? null;
    } catch { /* the page then opens read only */ }
    try {
      if (!db) throw Error('nodb');
      await Promise.all(COLLECTIONS.map(async col => {
        for (let i = 0; i < 4; i++) {
          const snap = await db.collection(col).get();
          if (!snap.metadata?.fromCache) return take(col, snap);
          await wait(1500);
        }
        throw Error('cache');
      }));
      T.ready = true;
      say('Saved data loaded');
      for (const col of COLLECTIONS) {
        db.collection(col).onSnapshot(snap => { if (snap.metadata?.fromCache || snap.docs.some(d => d.metadata?.hasPendingWrites)) return; take(col, snap); emit(); },
          () => say('Live updates stopped. Reload the page to see new changes.'));
      }
    } catch {
      T.readOnly = true;
      server.clear(); mergePlan();
      say('Read only. Nothing is saved.');
    }
    clearTimeout(slow);
    startApp();
  })();
}
