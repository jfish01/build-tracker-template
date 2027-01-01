'use strict';
/* What an AI session may not do with tracker.js. The owner does these things on the page.
   This stops mistakes. It is not a lock: a program with access to the folder can still change the file. */
const {parsePath, secretIn, STATUSES, plainObject} = require('../page/shared.js');
const {fail} = require('./store.js');
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const list = v => Array.isArray(v) ? v : [];
const no = text => { throw fail('rule', 'Refused: ' + text); };
const isPrivate = path => { const p = parsePath(path); return p?.kind === 'meta' && p.id === 'personal'; };

function secrets(value, where) {
  if (typeof value === 'string') { for (const line of value.split('\n')) { const why = secretIn(line, true); if (why) no(why + ' Field: ' + (where || 'text') + '. Keep it in a password manager. Save only the name of the key.'); } }
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) secrets(v, where ? where + '.' + k : k);
}
/* Releases that stand before a release they need. */
function wrongOrder(batches, docs, build) {
  const order = list(batches).flatMap(b => list(b?.ids)), at = new Map(order.map((id, n) => [id, n])), out = new Set();
  for (const id of order) for (const need of list(docs['builds/' + build + '/data/plan.' + id]?.data.dependencies)) if (at.get(need) > at.get(id)) out.add(id + ' needs ' + need);
  return out;
}

function checkChange(docsBefore, change, docsAfter) {
  const {path, before, after} = change, p = parsePath(path), old = before || {}, kept = (field, text) => { if (!same(old[field], after[field])) no(text); };
  if (isPrivate(path)) no('these are the private notes of the owner. Do not read or write them.');
  if (after === null) no('only the owner deletes, on the page.');
  for (const [k, v] of Object.entries(after)) if (!same(v, old[k])) secrets(v, k);
  if (p.col === 'builds') return kept('archived', 'only the owner archives a build or brings it back.');
  if (p.col === 'ideas') return kept('archived', 'only the owner archives an idea.');
  if (!docsAfter['builds/' + p.build]) no('there is no build "' + p.build + '". Use new-build first.');
  if (p.kind === 'steps' || (p.kind === 'meta' && ['settings', 'seen', 'tags'].includes(p.id))) no('only the page writes this document.');

  if (p.kind === 'plan') { kept('deleted', 'only the owner removes a release.'); if (typeof after.title !== 'string' || !after.title.trim()) no('a release needs a title.'); }
  if (p.kind === 'progress') {
    kept('tags', 'only the owner changes tags.'); kept('closedOut', 'only the owner closes a release.');
    if (!same(old.status, after.status)) {
      if (!STATUSES.includes(after.status)) no('the status must be one of: ' + STATUSES.join(', ') + '.');
      if (after.status === 'Done') no('only the owner sets a release to Done. Use "Needs your check".');
      if (old.status === 'Done') no('the owner accepted this release. Only the owner opens it again.');
      if (after.status === 'Needs your check' && !String(after.evidence || '').trim()) no('add the proof in "evidence" before you set "Needs your check": what you ran, the test counts and what you saw.');
      if (after.status === "Built, Can't Test Yet" && !String(after.notes || '').trim()) no('say in "notes" what is missing for the test.');
    }
    if (!docsAfter['builds/' + p.build + '/data/plan.' + p.id]) no('there is no release ' + p.id + '. Write its plan document first.');
  }
  if (p.kind === 'questions') {
    for (const k of ['answer', 'answerText', 'answeredAt']) kept(k, 'only the owner answers a question.');
    if (!after.title && !after.text) no('a question needs a title.');
  }
  if (p.kind === 'tasks') {
    if (typeof after.title !== 'string' || !after.title.trim()) no('a task needs a title.');
    if (before && old.owner !== 'claude') { kept('owner', 'this task is for the owner of the tracker.'); kept('removed', 'only the owner removes this task.'); }
    if (after.owner !== 'claude' && after.status === 'done' && old.status !== 'done') no('only the owner marks their own task done.');
  }
  if (p.kind === 'meta' && p.id === 'runsheet') {
    const was = list(old.batches), now = list(after.batches), names = now.map(b => b?.name);
    if (!now.every(b => plainObject(b) && typeof b.name === 'string' && b.name.trim())) no('each batch needs a name.');
    if (new Set(names).size !== names.length) no('two batches have the same name.');
    for (const b of was) if ((b.startedAt || b.acceptedAt) && !names.includes(b.name)) no('"' + b.name + '" is started. Do not remove it or change its name.');
    for (const b of now) {
      const o = was.find(x => x.name === b.name) || {};
      if (!same(o.startedAt, b.startedAt)) no('only the owner starts a batch.');
      if (!same(o.acceptedAt, b.acceptedAt)) no('only the owner accepts a batch.');
      const lost = list(b.ids).filter(id => !docsAfter['builds/' + p.build + '/data/plan.' + id]);
      if (lost.length) no('these releases do not exist: ' + lost.join(', ') + '. Write their plan documents first.');
      if (b.plannedAt && !o.plannedAt) {
        const open = Object.entries(docsAfter).filter(([k, d]) => k.startsWith('builds/' + p.build + '/data/questions.') && !d.data.answeredAt && list(b.ids).includes(d.data.release)).map(([k, d]) => d.data.num || k.split('questions.')[1]);
        if (open.length) no('"' + b.name + '" is not planned yet. The owner must answer ' + open.join(', ') + ' first.');
      }
    }
    const ids = now.flatMap(b => list(b.ids)), twice = ids.filter((id, n) => ids.indexOf(id) !== n);
    if (twice.length) no(twice.join(', ') + ' is in more than one place.');
    const before2 = wrongOrder(was, docsBefore, p.build), bad = [...wrongOrder(now, docsAfter, p.build)].filter(x => !before2.has(x));
    if (bad.length) no('wrong order: ' + bad.join(', ') + '. The release that is needed comes first.');
  }
}
module.exports = {isPrivate, guard: (before, done, after) => { for (const c of done) checkChange(before, c, after); }};
