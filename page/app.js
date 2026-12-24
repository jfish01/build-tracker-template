'use strict';
/* The screens. All data comes from T (loader.js). All prompts come from PROMPTS (prompts.js).
   Pages: #home #batches #releases #questions. An open card is #card-ID. */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const CFG = window.SETTINGS;
const REPO_URL = PROMPTS.safeUrl(CFG.repoUrl);
const STATUSES = CFG.statuses.map(s => s.name);
const [NEW, BUILD, CHECK, DONE, HOLD] = ['new', 'build', 'check', 'done', 'hold'].map(key => CFG.statuses.find(s => s.key === key).name);
const TONE = Object.fromEntries(CFG.statuses.map(s => [s.name, s.key]));   // status name -> color class
const SIZES = CFG.sizes.map(s => s.name), TYPES = CFG.types.map(x => x.name);

/* ---------- model: read once for each drawing ---------- */
let M;
const now = () => new Date().toISOString();
const show = id => String(id);
const shortBatch = name => String(name).split(' · ')[0].trim() || String(name);
const batchGoalName = name => String(name).split(' · ').slice(1).join(' · ').trim();
const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);
const statusWord = s => STATUSES.includes(s) ? s : CFG.statuses.find(x => x.oldNames?.includes(s))?.name || NEW;
const sizeWord = i => i.size ? 'Size ' + esc(i.size) : 'No size';
/* Before the first save there is no run sheet. The batches of plan.js then show. */
const firstBatches = () => T.sample || !T.base.sample ? JSON.parse(JSON.stringify(T.base.batches || [])) : [];
const savedRun = () => { const run = T.get('meta/runsheet') || {}; return Array.isArray(run.batches) ? run : {...run, batches: firstBatches()}; };
function buildModel() {
  const run = savedRun();
  const items = T.plan.map(p => {
    const saved = T.get('progress/' + p.id) || {};
    const item = {...p, ...saved, id: p.id, size: SIZES.includes(p.size) ? p.size : '', status: statusWord(saved.status || p.status),
      type: TYPES.includes(p.type) ? p.type : TYPES[TYPES.length - 1], category: String(p.category || 'Other'),
      links: Array.isArray(saved.links) ? saved.links : p.links || [], notes: String(saved.notes || ''), evidence: String(saved.evidence || '')};
    item.name = item.short || item.title;
    return item;
  });
  const by = Object.fromEntries(items.map(i => [i.id, i]));
  const batches = run.batches.map((b, index) => {
    const ids = (b.ids || []).filter(id => by[id]);
    const list = ids.map(id => by[id]);
    const allDone = list.length > 0 && list.every(i => i.status === DONE);
    return {index, name: String(b.name || 'Batch'), ids, list, startedAt: b.startedAt, acceptedAt: b.acceptedAt, allDone,
      finished: allDone && !!b.acceptedAt,
      begun: !!b.startedAt || allDone || list.some(i => [BUILD, CHECK].includes(i.status)),
      goal: String(b.goal || '')};
  });
  batches.forEach(b => b.ids.forEach((id, at) => { by[id].batchAt = b.index; by[id].place = b.index * 1000 + at; }));
  items.forEach((i, at) => { if (i.place === undefined) i.place = 1e6 + at; i.unlocks = []; });
  items.forEach(i => i.dependencies.forEach(d => by[d]?.unlocks.push(i.id)));
  items.forEach(i => { i.waits = i.status === DONE ? [] : i.dependencies.filter(d => by[d].status !== DONE); });
  const firstQuestions = Object.fromEntries((T.sample || !T.base.sample ? T.base.questions || [] : []).map(q => [q.id, q]));
  const questions = [...new Set([...Object.keys(firstQuestions), ...T.ids('questions')])].map(id => ({...firstQuestions[id], ...T.get('questions/' + id), id})).filter(q => q.text || q.title)
    .sort((a, b) => String(a.askedAt || '').localeCompare(String(b.askedAt || '')) || a.id.localeCompare(b.id, undefined, {numeric: true}));
  M = {items, by, batches, questions, settings: T.get('meta/settings') || {}, personal: T.get('meta/personal') || {}, seen: T.get('meta/seen')};
  M.order = [...items].sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || a.place - b.place);
  M.checks = M.order.filter(i => i.status === CHECK);
  M.open = questions.filter(q => !q.answeredAt);
  M.working = [...batches].reverse().find(b => b.begun && !b.finished) || null;
}
const inBatch = i => i.batchAt === undefined ? null : M.batches[i.batchAt];

/* ---------- words ---------- */
const link = (id, label = show(id)) => '<button class="link" data-card="' + esc(id) + '" title="' + esc(M.by[id]?.name || '') + '">' + esc(label) + '</button>';
function joinWords(list) { return list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]; }
function idList(ids, max = 4) { const head = ids.slice(0, max).map(id => link(id)); return joinWords(ids.length > max ? [...head, plural(ids.length - max, 'more', 'more')] : head); }
/* "Waits for your check of R1 and R2, and for R3 to be built" */
function waitWords(ids) {
  if (!ids.length) return '';
  const check = ids.filter(id => M.by[id].status === CHECK), hold = ids.filter(id => M.by[id].status === HOLD), rest = ids.filter(id => !check.includes(id) && !hold.includes(id));
  const parts = [];
  if (check.length) parts.push('your check of ' + idList(check));
  if (rest.length) parts.push(idList(rest) + ' to be built');
  if (hold.length) parts.push(idList(hold) + ', which ' + (hold.length === 1 ? 'is' : 'are') + ' on hold');
  return 'Waits for ' + parts.join(', and for ');
}
const unlockWords = i => { const ids = i.unlocks.filter(id => M.by[id].status !== DONE); return ids.length ? 'Unlocks ' + idList(ids) : ''; };
const day = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString(undefined, {month: 'short', day: 'numeric'}); };
const when = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString(undefined, {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}); };
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const noteDay = () => new Date().toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'});
const isOpenWork = i => i.status !== DONE && i.status !== CHECK;
const pill = s => '<span class="pill ' + TONE[s] + '">' + esc(s) + '</span>';
const prOf = i => i.links.map(l => /^(pr|issue):([1-9]\d{0,8})$/.exec(l)).filter(Boolean).map(m => ({kind: m[1], n: m[2]}));
const prLinks = i => prOf(i).map(l => { const text = (l.kind === 'pr' ? 'PR ' : 'Issue ') + l.n; return REPO_URL ? '<a class="pr" target="_blank" rel="noopener" href="' + esc(REPO_URL + (l.kind === 'pr' ? CFG.prPath : CFG.issuePath) + l.n) + '">' + text + '</a>' : '<span class="pr">' + text + '</span>'; }).join(' ');
/* A long text from a session reads better as one sentence for each line. */
function lines(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  return t.split(/\n+/).map(p => {
    const s = p.split(/(?<=[a-z0-9)%"]\.)\s+(?=[A-Z"])/);
    return s.length > 2 ? '<ul class="sentences">' + s.map(x => '<li>' + mark(x) + '</li>').join('') + '</ul>' : '<p>' + mark(p) + '</p>';
  }).join('');
}
function toast(text) { const el = $('#toast'); el.textContent = text; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 5000); }
async function copy(text) { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } }

/* ---------- things remembered on this device ---------- */
const PROJECT = PROMPTS.slug(CFG.project) || 'project';
const LOCAL = PROJECT + '-build-tracker-view';
const NO_FILTERS = {status: [], batch: [], category: [], type: [], size: [], view: '', done: false, layout: 'list'};
let ui = {filters: {...NO_FILTERS}, open: {}};
try { const s = JSON.parse(localStorage.getItem(LOCAL) || 'null'); if (s?.filters) ui = {filters: {...NO_FILTERS, ...s.filters}, open: s.open || {}}; } catch { /* starts clean */ }
function remember() { try { localStorage.setItem(LOCAL, JSON.stringify(ui)); } catch { /* not kept */ } }
const drafts = {};                    // field id -> text that is typed but not saved
let page = 'home', card = null, tab = 'summary', queue = null, sendBack = false, legendOpen = false, pendingImport = null, query = '';
const isOpen = (key, first = false) => ui.open[key] ?? first;
const fold = (key, first, summary, body, cls = '') => '<details class="' + cls + '" data-key="' + esc(key) + '"' + (isOpen(key, first) ? ' open' : '') + '><summary>' + summary + '</summary>' + body + '</details>';

/* ---------- search ---------- */
function searchTerms(raw = query) {
  let text = raw.toLowerCase().trim();
  const terms = [];
  text = text.replace(/(?:\bpr\s*[:#]?\s*|#)(\d+)\b/g, (m, n) => { terms.push('pr ' + n + ' '); return ' '; })
    .replace(/\bbatch\s+(\d+\w?)\b/g, (m, n) => { terms.push('batch ' + n + ' '); return ' '; });
  return terms.concat(text.split(/\s+/).filter(Boolean));
}
function itemText(i) {
  const b = inBatch(i);
  return [show(i.id), i.id, i.title, i.short, i.status, i.category, i.type, b?.name, b ? shortBatch(b.name) + ' ' : '', prOf(i).map(l => 'pr ' + l.n + ' ').join(''), i.notes, i.evidence, ...Object.values(i.fields)].join(' \n ').toLowerCase();
}
function mark(text) {
  const terms = [...new Set(searchTerms().map(t => t.trim()).filter(t => t.length > 1))].sort((a, b) => b.length - a.length);
  if (!terms.length) return esc(text);
  const re = new RegExp('(' + terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
  return String(text).split(re).map((part, n) => n % 2 ? '<mark>' + esc(part) + '</mark>' : esc(part)).join('');
}
function snippet(i, terms) {
  const words = terms.map(t => t.trim());
  if (words.every(t => (show(i.id) + ' ' + i.name + ' ' + i.title).toLowerCase().includes(t))) return '';
  for (const [label, text] of [['Proof', i.evidence], ['Note', i.notes], ...Object.entries(i.fields)]) {
    const low = String(text).toLowerCase();
    const at = words.map(t => low.indexOf(t)).filter(n => n >= 0).sort((a, b) => a - b)[0];
    if (at !== undefined) { const from = Math.max(0, at - 50); return '<p class="snip"><b>' + esc(label) + ':</b> ' + (from ? '…' : '') + mark(String(text).slice(from, at + 120)) + (String(text).length > at + 120 ? '…' : '') + '</p>'; }
  }
  return '';
}
function searchPage() {
  const terms = searchTerms(), hit = text => terms.every(t => (text + ' ').includes(t)), exact = query.trim().toLowerCase();
  const isId = i => show(i.id).toLowerCase() === exact || i.id.toLowerCase() === exact;
  const items = M.order.filter(i => hit(itemText(i))).sort((a, b) => Number(isId(b)) - Number(isId(a)));
  const batches = M.batches.filter(b => hit((b.name + ' \n ' + shortBatch(b.name) + ' \n ' + b.goal + ' \n ').toLowerCase()));
  const questions = M.questions.filter(q => hit([q.id, q.num, q.title, q.text, q.why, q.answerText, q.release].join(' \n ').toLowerCase()));
  const total = items.length + batches.length + questions.length;
  return '<div class="wrap page"><div class="head"><h2>' + (total ? plural(total, 'result') : 'No results') + '</h2><button data-act="clear-search">Clear search</button></div>' +
    (total ? '' : '<p>Try fewer words, a release code, or a number such as PR 12.</p>') +
    (batches.length ? '<h3>Batches</h3><ul class="rows">' + batches.map(b => '<li><button class="link strong" data-act="show-batch" data-i="' + b.index + '">' + mark(b.name) + '</button><p class="snip">' + mark(b.goal) + '</p></li>').join('') + '</ul>' : '') +
    (questions.length ? '<h3>Questions</h3><ul class="rows">' + questions.map(q => '<li><a href="#questions" data-act="clear-search">' + mark((q.num || q.id) + ' ' + (q.title || q.text)) + '</a></li>').join('') + '</ul>' : '') +
    (items.length ? '<h3>Releases</h3><ul class="rows">' + items.map(i => row(i, snippet(i, terms))).join('') + '</ul>' : '') + '</div>';
}

/* ---------- shared pieces ---------- */
function row(i, extra = '', withBatch = true) {
  const b = inBatch(i), facts = [];
  if (i.urgent && i.status !== DONE) facts.push('<b>Urgent</b>');
  if (i.waits.length && ![BUILD, CHECK].includes(i.status)) facts.push(waitWords(i.waits));
  else if (i.status === NEW) facts.push('Ready to start');
  const u = i.status === CHECK ? unlockWords(i) : '';
  if (u) facts.push(u);
  return '<li class="row"><span class="code">' + mark(show(i.id)) + '</span><div class="row-main"><button class="link strong" data-card="' + esc(i.id) + '">' + mark(i.name) + '</button>' +
    '<p class="facts">' + [withBatch ? (b ? esc(shortBatch(b.name)) : 'No batch') : '', sizeWord(i), ...facts].filter(Boolean).join('<i></i>') + '</p>' + extra + '</div><div class="row-end">' + prLinks(i) + pill(i.status) + '</div></li>';
}
const cells = b => '<span class="cells" aria-hidden="true">' + b.list.map(i => '<i class="' + TONE[i.status] + '"></i>').join('') + '</span>';
function batchState(b) {
  const n = s => b.list.filter(i => i.status === s).length;
  if (b.finished) return 'Finished' + (b.acceptedAt ? ' ' + day(b.acceptedAt) : '');
  if (b.allDone) return 'Every release is accepted';
  if (!b.begun) return NEW;
  return [n(DONE) ? n(DONE) + ' done' : '', n(CHECK) ? n(CHECK) + ' to check' : '', n(BUILD) ? n(BUILD) + ' in work' : '', n(NEW) ? n(NEW) + ' to build' : '', n(HOLD) ? n(HOLD) + ' on hold' : ''].filter(Boolean).join(', ');
}
const batchWaits = b => [...new Set(b.list.filter(i => i.status === NEW).flatMap(i => i.waits))].filter(id => !b.ids.includes(id));
function batchNeeds(b) {
  if (b.finished || !b.ids.length) return '';
  const check = b.list.filter(i => i.status === CHECK).map(i => i.id), q = M.open.filter(x => b.ids.includes(x.release)), out = [];
  if (check.length) out.push('Check ' + idList(check, 6));
  if (q.length) out.push('Answer ' + joinWords(q.map(x => esc(x.num || x.id))));
  if (b.allDone) out.push('Accept the batch');
  if (!b.begun) out.push('Start the batch');
  return out.join('. ');
}

/* ---------- Home ---------- */
function nextBatch() {
  const accept = M.batches.find(b => b.allDone && !b.finished);
  if (accept) return {b: accept, title: 'Accept ' + shortBatch(accept.name), text: 'You accepted every release in it.', act: 'Accept batch', do: 'accept-batch'};
  const b = M.batches.find(x => x.ids.length && !x.begun);
  if (!b) return null;
  const waits = batchWaits(b);
  return {b, title: shortBatch(b.name) + ' is next', text: waits.length ? waitWords(waits) : 'Ready to start', act: '', do: ''};
}
function yourTurn() {
  const n = M.checks.length, q = M.open.length, next = nextBatch();
  return '<section class="turn"><div class="wrap"><h2>Your turn</h2><div class="turn-grid">' +
    '<div><button class="big" data-act="view" data-view="My checks" aria-label="' + plural(n, 'release') + ' to check. Open the list">' + n + '</button><p class="what">' + (n === 1 ? 'release to check' : 'releases to check') + '</p>' + (n ? '<button class="primary" data-act="queue">Start checking</button>' : '<p>Nothing waits for your check.</p>') + '</div>' +
    '<div><a class="big" href="#questions" aria-label="' + plural(q, 'question') + '. Open the list">' + q + '</a><p class="what">' + (q === 1 ? 'question to answer' : 'questions to answer') + '</p>' + (q ? '<a class="btn primary" href="#questions">Answer</a>' : '<p>Claude has no open question.</p>') + '</div>' +
    '<div class="turn-next">' + (next ? '<button class="big words" data-act="show-batch" data-i="' + next.b.index + '">' + esc(next.title) + '</button><p class="what">' + esc(batchGoalName(next.b.name)) + '</p><p>' + next.text + '.</p>' + (next.do ? '<button class="primary" data-act="' + next.do + '" data-i="' + next.b.index + '">' + next.act + '</button>' : '') : '<p class="big words">No batch waits</p>') + '</div></div></div></section>';
}
function track() {
  if (!M.batches.some(b => b.ids.length)) return '';
  return '<section class="wrap track-box"><h2>All batches</h2><ol class="track">' + M.batches.filter(b => b.ids.length).map(b => {
    const num = shortBatch(b.name).replace(/^Batch /, '');
    return '<li><button data-act="show-batch" data-i="' + b.index + '" class="' + (b === M.working ? 'here' : '') + '" aria-label="' + esc(b.name + ', ' + batchState(b)) + '" title="' + esc(b.name + '. ' + batchState(b)) + '">' + cells(b) + '<span>' + esc(num) + '</span></button></li>';
  }).join('') + '</ol><p class="key">' + STATUSES.map(s => '<span><i class="' + TONE[s] + '"></i>' + esc(s) + '</span>').join('') + '</p></section>';
}
function workNow() {
  const active = M.order.filter(i => i.status === BUILD), ready = M.order.filter(i => i.status === NEW && !i.waits.length), first = M.order.find(i => i.status === NEW);
  const req = M.items.filter(i => i.type === TYPES[0]), reqDone = req.filter(i => i.status === DONE).length;
  let next = '<p>Every release is started.</p>';
  if (ready.length) next = '<ul class="rows">' + row(ready[0]) + '</ul>' + (ready.length > 1 ? fold('ready', false, plural(ready.length - 1, 'more ready release'), '<ul class="rows">' + ready.slice(1, 12).map(i => row(i)).join('') + '</ul>') : '');
  else if (first) next = '<p>No release is ready. ' + link(first.id, show(first.id) + ' ' + first.name) + ' comes first. ' + waitWords(first.waits) + '.</p>';
  return '<section><h2>Work now</h2>' + (M.working ? '<p class="now-batch"><button class="link strong" data-act="show-batch" data-i="' + M.working.index + '">' + esc(M.working.name) + '</button><br>' + esc(batchState(M.working)) + '</p>' : '') +
    (active.length ? '<ul class="rows">' + active.map(i => row(i)).join('') + '</ul>' : '<p>Nothing is being built now.</p>') + '<h3>Build next</h3>' + next +
    (req.length ? '<h3>' + esc(CFG.milestone) + '</h3><p>' + esc(TYPES[0]) + ': ' + reqDone + ' of ' + plural(req.length, 'release') + ' done.</p><progress max="' + req.length + '" value="' + reqDone + '">' + reqDone + '</progress>' : '') + '</section>';
}
/* What changed since the owner last cleared the list. meta/seen keeps a short print of each card. */
const hash = t => { let h = 0; for (const c of String(t || '')) h = (h * 31 + c.charCodeAt(0)) | 0; return h.toString(36); };
const printItem = i => [i.status, prOf(i).map(l => l.n).join(','), hash(i.evidence), hash(i.notes)].join('|');
const printBatch = b => (b.startedAt ? 's' : '') + (b.acceptedAt ? 'a' : '') + '|' + b.ids.join(',');
const printQuestion = q => q.answeredAt ? 'answered' : 'open';
function seenNow() {
  return {at: now(), items: Object.fromEntries(M.items.map(i => [i.id, printItem(i)])), batches: Object.fromEntries(M.batches.map(b => [b.name, printBatch(b)])), questions: Object.fromEntries(M.questions.map(q => [q.id, printQuestion(q)]))};
}
function changes() {
  const s = M.seen, out = [];
  if (!s?.items) return out;
  for (const q of M.questions) if (s.questions?.[q.id] === undefined && !q.answeredAt) out.push({html: 'New question ' + esc(q.num || q.id) + ': <a href="#questions">' + esc(q.title || q.text) + '</a>'});
  for (const b of M.batches) {
    const old = s.batches?.[b.name], name = '<button class="link" data-act="show-batch" data-i="' + b.index + '">' + esc(b.name) + '</button>';
    if (old === undefined) { out.push({html: 'New batch or new name: ' + name}); continue; }
    const [was, ids] = old.split('|');
    if (b.startedAt && !was.includes('s')) out.push({html: name + ' started'});
    if (b.acceptedAt && !was.includes('a')) out.push({html: name + ' accepted'});
    if (ids !== b.ids.join(',')) out.push({html: 'The releases in ' + name + ' changed'});
  }
  for (const i of M.order) {
    const old = s.items[i.id], name = link(i.id, show(i.id) + ' ' + i.name);
    if (old === undefined) { out.push({html: 'New release: ' + name}); continue; }
    if (old === printItem(i)) continue;
    const [st, prs, ev, no] = old.split('|'), cur = printItem(i).split('|'), what = [];
    if (st !== cur[0]) what.push(pill(i.status));
    const fresh = prOf(i).filter(l => !prs.split(',').includes(l.n)).map(l => 'PR ' + l.n);
    if (fresh.length) what.push('new ' + joinWords(fresh));
    if (ev !== cur[2]) what.push('new proof');
    if (no !== cur[3]) what.push('new note');
    if (what.length) out.push({html: name + ' ' + what.join(', ')});
  }
  return out;
}
function activity() {
  const list = changes(), first = list.slice(0, 8), rest = list.slice(8), li = x => '<li>' + x.html + '</li>';
  return '<section><div class="head"><h2>What changed</h2>' + (list.length || !M.seen ? '<button data-act="seen">Mark all as seen</button>' : '') + '</div>' +
    (M.seen?.at ? '<p class="soft">Since ' + esc(when(M.seen.at)) + '. Your own changes are not listed.</p>' : '<p class="soft">Press "Mark all as seen" one time to start. Later changes then show here.</p>') +
    (list.length ? '<ul class="plain">' + first.map(li).join('') + '</ul>' + (rest.length ? fold('changes', false, 'Show ' + rest.length + ' more', '<ul class="plain">' + rest.map(li).join('') + '</ul>') : '') : M.seen ? '<p>Nothing new.</p>' : '') + newCards() + '</section>';
}
function newCards() {
  const fresh = M.items.filter(i => i.added && i.review?.state !== 'reviewed');
  return fresh.length ? '<h3>New cards to read</h3><ul class="plain">' + fresh.map(i => '<li>' + link(i.id, show(i.id) + ' ' + i.name) + ' <button class="small" data-act="reviewed" data-id="' + esc(i.id) + '">Reviewed</button></li>').join('') + '</ul>' : '';
}
function reminders() {
  const all = Array.isArray(M.personal.reminders) ? M.personal.reminders : [], t = today();
  const open = all.filter(r => !r.done).sort((a, b) => Number(!!b.high) - Number(!!a.high) || String(a.due || '9999').localeCompare(String(b.due || '9999')) || String(a.added || '').localeCompare(String(b.added || '')));
  const done = all.filter(r => r.done).sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')));
  return '<section><h2>My reminders</h2><form class="rem-add" data-form="reminder"><input id="rem-new" maxlength="200" placeholder="Add a reminder" aria-label="New reminder"><input id="rem-date" type="date" aria-label="Due date, optional"><label><input id="rem-high" type="checkbox"> High</label><button>Add</button></form>' +
    (open.length ? '<ul class="rems">' + open.map(r => '<li' + (r.due && r.due < t ? ' class="late"' : '') + '><label><input type="checkbox" data-rem="done" data-id="' + esc(r.id) + '"> <span>' + esc(r.text) + '</span></label>' + (r.due ? '<small>' + esc(day(r.due + 'T12:00:00')) + '</small>' : '') + '<button class="star" data-act="rem-high" data-id="' + esc(r.id) + '" aria-pressed="' + !!r.high + '" aria-label="High priority">' + (r.high ? '★' : '☆') + '</button></li>').join('') + '</ul>' : '<p>No reminders.</p>') +
    (done.length ? fold('rems', false, 'Done (' + done.length + ')', '<ul class="rems">' + done.map(r => '<li><span>' + esc(r.text) + '</span><button class="small" data-act="rem-undo" data-id="' + esc(r.id) + '">Undo</button><button class="small" data-act="rem-delete" data-id="' + esc(r.id) + '">Delete</button></li>').join('') + '</ul>') : '') + '</section>';
}
function notes() {
  return '<section><div class="head"><h2>My notes</h2><small id="notes-saved">' + (M.personal.notesAt ? 'Saved ' + esc(when(M.personal.notesAt)) : '') + '</small></div><textarea id="my-notes" rows="6" aria-label="My notes" placeholder="It saves as you type.">' + esc(M.personal.notes || '') + '</textarea></section>';
}
/* An empty plan shows what to do first. */
function startPage() {
  return '<section class="turn"><div class="wrap"><h2>Start here</h2><p class="big words">This tracker has no releases yet</p><p>Copy the first prompt and paste it in Claude Code. Claude asks what you want to build, shows you a plan, and adds it here after your yes.</p><p><button class="primary" data-act="copy-plan">Copy the first prompt</button></p></div></section>' +
    '<div class="wrap two"><section><h2>How it works</h2><ol class="how"><li>Claude adds batches and releases.</li><li>You start a batch and paste its request in Claude Code.</li><li>Claude builds each release, adds the proof and sets it to ' + esc(CHECK) + '.</li><li>You accept it or send it back. Then you accept the batch.</li></ol></section><section><h2>The first prompt</h2><pre>' + esc(PROMPTS.plan()) + '</pre></section></div>';
}
const sampleNote = () => T.sample ? '<div class="wrap call"><p><b>This is a sample plan.</b> Try the page with it, then remove it. Your own releases stay.</p><div class="acts"><button data-act="remove-sample"' + (T.readOnly ? ' disabled' : '') + '>Remove the sample</button></div></div>' : '';
const homePage = () => (M.items.length ? sampleNote() + yourTurn() + track() + '<div class="wrap two">' + workNow() + activity() + '</div>' : startPage()) + '<div class="wrap two mine">' + reminders() + notes() + '</div>';

/* ---------- Batches ---------- */
function batchCard(b, first) {
  const waits = b.finished ? [] : batchWaits(b), needs = batchNeeds(b), done = b.list.filter(i => i.status === DONE).length;
  const size = SIZES.map(s => [b.list.filter(i => i.size === s).length, s]).filter(x => x[0]).map(x => x[0] + ' ' + x[1]).join(', ');
  const early = !b.begun && M.batches.slice(0, b.index).find(x => x.ids.length && !x.finished);
  const line = (k, v) => v ? '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>' : '';
  return '<details class="batch' + (b === M.working ? ' here' : '') + '" id="batch-' + b.index + '" data-key="batch-' + esc(b.name) + '"' + (isOpen('batch-' + b.name, first) ? ' open' : '') + '><summary><span class="batch-name">' + esc(b.name) + (b === M.working ? ' <em>Work now</em>' : '') + '</span>' + cells(b) + '<span class="batch-state">' + esc(batchState(b)) + '</span></summary><div class="batch-body"><dl>' +
    line('Goal', esc(b.goal)) + line('Size', b.ids.length ? plural(b.ids.length, 'release') + (size ? ': ' : '. ') + (size ? esc(size) + '. ' : '') + done + ' accepted.' : 'No releases yet') + line('Waits for', waits.length ? waitWords(waits).replace('Waits for ', '').replace(/^your/, 'Your') + '.' : '') + line('Needs from you', needs ? needs + '.' : b.finished ? '' : 'Nothing now.') + '</dl>' +
    (b.ids.length && !b.finished ? '<div class="acts">' + (b.begun ? '' : '<button class="primary" data-act="start-batch" data-i="' + b.index + '">Start batch</button>') + (b.begun && !b.allDone ? '<button data-act="copy-batch" data-i="' + b.index + '">Copy request</button>' : '') + (b.allDone ? '<button class="primary" data-act="accept-batch" data-i="' + b.index + '">Accept batch</button>' : '') +
      (b.list.some(i => i.status === CHECK) ? '<button data-act="queue" data-i="' + b.index + '">Check its releases</button>' : '') + '<small>' + (b.startedAt ? 'Started ' + esc(when(b.startedAt)) : b.begun ? '' : 'Start saves your decision and copies the request for Claude Code.' + (early ? ' ' + esc(shortBatch(early.name)) + ' is not accepted yet.' : '')) + '</small></div>' : '') +
    '<ul class="rows">' + b.list.map(i => row(i, '', false)).join('') + '</ul>' + (b.finished ? '' : fold('edit-' + b.name, false, 'Change the name', '<form class="inline" data-form="rename" data-i="' + b.index + '"><input id="rename-' + b.index + '" maxlength="80" aria-label="Batch name" value="' + esc(b.name) + '"><button>Save name</button></form>')) + '</div></details>';
}
function batchesPage() {
  const done = M.batches.filter(b => b.finished), rest = M.batches.filter(b => !b.finished), free = M.items.filter(i => !inBatch(i) && i.status !== DONE);
  return '<div class="wrap page"><div class="head"><h2>Batches</h2><p>' + done.length + ' finished, ' + rest.length + ' to go</p></div>' +
    (M.batches.length ? '' : '<p>No batches yet. Claude adds them with your plan, or you can add one here.</p>') + (done.length ? fold('finished', false, plural(done.length, 'finished batch', 'finished batches'), done.map(b => batchCard(b, false)).join(''), 'group') : '') + rest.map(b => batchCard(b, b === M.working)).join('') +
    '<div class="acts foot"><button data-act="new-batch">Add a batch</button>' + (free.length ? '<button data-act="no-batch">' + plural(free.length, 'open release') + ' with no batch</button>' : '') + '</div></div>';
}

/* ---------- Releases ---------- */
const VIEWS = {'My checks': 'Waits for your check', 'Next 3 batches': 'Open work in the next batches', Blocked: 'Waits for another release'};
function nextThree() { return M.batches.filter(b => b.ids.length && !b.finished && !b.allDone).filter(b => b.list.some(i => i.status === NEW || i.status === BUILD)).slice(0, 3).map(b => b.index); }
function filtered() {
  const f = ui.filters, three = f.view === 'Next 3 batches' ? nextThree() : null;
  return M.items.filter(i => {
    if (f.view === 'My checks' && i.status !== CHECK) return false;
    if (f.view === 'Blocked' && !(i.waits.length && i.status === NEW)) return false;
    if (three && !three.includes(i.batchAt)) return false;
    if (i.status === DONE && !f.done && !f.status.includes(DONE)) return false;
    const name = inBatch(i)?.name || 'No batch';
    return (!f.status.length || f.status.includes(i.status)) && (!f.batch.length || f.batch.includes(name)) && (!f.category.length || f.category.includes(i.category)) && (!f.type.length || f.type.includes(i.type)) && (!f.size.length || f.size.includes(i.size));
  }).sort((a, b) => a.place - b.place);
}
function filterBar(count) {
  const f = ui.filters, active = ['status', 'batch', 'category', 'type', 'size'].flatMap(k => f[k].map(v => [k, v]));
  const pick = (key, label, values) => '<details class="menu pick" data-key="pick-' + key + '" data-pop' + (isOpen('pick-' + key) ? ' open' : '') + '><summary>' + label + (f[key].length ? ' (' + f[key].length + ')' : '') + '</summary><div class="menu-box">' + values.map(v => '<label><input type="checkbox" data-filter="' + key + '" value="' + esc(v) + '"' + (f[key].includes(v) ? ' checked' : '') + '> ' + esc(v) + '</label>').join('') + '</div></details>';
  return '<div class="views" role="group" aria-label="Saved views"><button data-act="view" data-view="" aria-pressed="' + !f.view + '">All</button>' + Object.keys(VIEWS).map(v => '<button data-act="view" data-view="' + v + '" aria-pressed="' + (f.view === v) + '" title="' + VIEWS[v] + '">' + v + '</button>').join('') +
    '<span class="gap"></span><button data-act="layout" data-to="list" aria-pressed="' + (f.layout === 'list') + '">List</button><button data-act="layout" data-to="board" aria-pressed="' + (f.layout === 'board') + '">Board</button></div>' +
    '<div class="filters">' + pick('status', 'Status', STATUSES) + pick('batch', 'Batch', [...M.batches.filter(b => b.ids.length).map(b => b.name), 'No batch']) + pick('category', 'Category', [...CFG.categories, ...M.items.map(i => i.category)].filter((c, k, all) => all.indexOf(c) === k && M.items.some(i => i.category === c))) + pick('type', 'Type', TYPES) + pick('size', 'Size', SIZES) +
    '<label class="tick"><input type="checkbox" data-filter-done' + (f.done ? ' checked' : '') + '> Show done</label></div>' +
    '<p class="chips"><span>' + plural(count, 'release') + '</span>' + active.map(([k, v]) => '<button class="chip" data-act="unfilter" data-k="' + k + '" data-v="' + esc(v) + '" aria-label="Remove filter ' + esc(v) + '">' + esc(k === 'batch' ? shortBatch(v) : k === 'size' ? 'Size ' + v : v) + ' ×</button>').join('') + (active.length || f.view || f.done ? '<button class="link" data-act="clear-filters">Clear all</button>' : '') + '</p>';
}
function releasesPage() {
  const list = filtered(), f = ui.filters;
  let body = M.items.length ? '<p>No release fits these filters. Use Clear all to see every open release.</p>' : '<p>No releases yet. Home shows how to start.</p>';
  if (list.length && f.layout === 'board') {
    body = '<div class="board">' + STATUSES.filter(s => list.some(i => i.status === s)).map(s => { const lane = list.filter(i => i.status === s); return '<section class="lane ' + TONE[s] + '"><h3>' + esc(s) + ' <small>' + lane.length + '</small></h3>' + lane.map(i => '<button class="tile" data-card="' + esc(i.id) + '"><b>' + esc(show(i.id)) + '</b> ' + esc(i.name) + '<small>' + esc(inBatch(i) ? shortBatch(inBatch(i).name) : 'No batch') + (i.waits.length ? ', waits for ' + plural(i.waits.length, 'release') : '') + '</small></button>').join('') + '</section>'; }).join('') + '</div>';
  } else if (list.length) {
    const groups = Map.groupBy(list, i => i.batchAt ?? -1);
    const narrow = f.view || ['status', 'batch', 'category', 'type', 'size'].some(k => f[k].length), near = nextThree();
    body = [...groups].map(([at, items]) => { const b = M.batches[at]; return fold((narrow ? 'found-' : 'group-') + (b?.name || 'none'), narrow || (b && (near.includes(at) || b.list.some(i => i.status === CHECK))), esc(b?.name || 'Not in a batch') + ' <small>' + items.length + (b && items.length !== b.ids.length ? ' of ' + b.ids.length : '') + '</small>' + (b ? cells(b) : ''), '<ul class="rows">' + items.map(i => row(i, '', false)).join('') + '</ul>', 'group-list'); }).join('');
  }
  return '<div class="wrap page"><div class="head"><h2>Releases</h2>' + (f.view === 'My checks' && list.length ? '<button class="primary" data-act="queue">Start checking</button>' : '') + '</div>' + filterBar(list.length) + body + '</div>';
}

/* ---------- Questions ---------- */
function questionCard(q) {
  const opts = Array.isArray(q.options) ? q.options : [], editing = !q.answeredAt || isOpen('q-' + q.id), draft = drafts['pick-' + q.id] ?? q.answer ?? q.recommended;
  const optText = k => opts.find(o => o.key === k)?.text || '';
  return '<article class="question' + (q.answeredAt ? '' : ' open') + '"><h3><span class="code">' + esc(q.num || q.id) + '</span> ' + esc(q.title || q.text) + '</h3>' + (q.title && q.text ? '<p>' + esc(q.text) + '</p>' : '') + (q.why ? '<p class="soft">' + esc(q.why) + '</p>' : '') +
    (M.by[q.release] ? '<p>About ' + link(q.release, show(q.release) + ' ' + M.by[q.release].name) + '</p>' : '') +
    (q.answeredAt ? '<p class="answer"><b>Your answer:</b> ' + esc([q.answer, optText(q.answer)].filter(Boolean).join('. ')) + (q.answerText ? ' ' + esc(q.answerText) : '') + '</p><p class="soft">Sent ' + esc(when(q.answeredAt)) + '. ' + (q.readAt ? 'Claude read it ' + esc(when(q.readAt)) + '.' : 'Claude has not read it yet.') + '</p>' : '') +
    (editing ? '<form data-form="answer" data-id="' + esc(q.id) + '">' + (opts.length ? '<fieldset><legend class="sr">Choose an answer</legend>' + opts.map(o => '<label class="opt"><input type="radio" name="pick-' + esc(q.id) + '" value="' + esc(o.key) + '"' + (draft === o.key ? ' checked' : '') + '><span><b>' + esc(o.key) + '.</b> ' + esc(o.text) + (o.key === q.recommended ? ' <em>Recommended</em>' : '') + '</span></label>').join('') + '</fieldset>' : q.recommended ? '<p><em>Recommended</em> ' + esc(q.recommended) + '</p>' : '') +
      '<label>' + (opts.length ? 'Add a comment, if you want' : 'Your answer') + '<textarea id="answer-' + esc(q.id) + '" rows="2" maxlength="4000">' + esc(q.answerText || '') + '</textarea></label><button class="primary">' + (q.answeredAt ? 'Save new answer' : 'Send answer') + '</button></form>' : '<button data-act="change-answer" data-id="' + esc(q.id) + '">Change answer</button>') + '</article>';
}
function questionsPage() {
  const done = M.questions.filter(q => q.answeredAt).reverse();
  return '<div class="wrap page narrow"><div class="head"><h2>Questions</h2><p>' + (M.open.length ? plural(M.open.length, 'open question') : '') + '</p></div>' + (M.open.length ? M.open.map(questionCard).join('') : '<p>Claude has no open question. New questions show here, and the count shows on Home. You can answer them from any device.</p>') +
    (done.length ? fold('answered', false, 'Answered (' + done.length + ')', done.map(questionCard).join(''), 'group') : '') + '</div>';
}

/* ---------- the card ---------- */
const TABS = {summary: 'Summary', build: 'Build', plan: 'Plan', notes: 'Notes'};
function whatToCheck(i) {
  const own = i.evidence.match(/To check:\s*([^\n]+)/i)?.[1], plan = i.fields['How to check it'];
  return (own ? '<p><b>' + mark(own[0].toUpperCase() + own.slice(1)) + '</b></p>' : '') + (plan ? lines(plan) : own ? '' : '<p>Compare the change with the plan.</p>');
}
/* A release that waits for a check: the short box on top, everything else folded under it. progress/{id}.check = {new, where, first, do: [], see} or {none} */
const lookOf = i => i.status === CHECK && i.check && typeof i.check === 'object' && (i.check.none || i.check.see) ? i.check : null;
function lookBox(i, c) {
  const steps = Array.isArray(c.do) ? c.do : [];
  return '<section class="look"><h3>What to look for' + (c.new ? ' <span class="pill">New</span>' : '') + '</h3>' + (c.none ? '<p><b>Nothing to do. You can accept it.</b></p><p>' + esc(c.none) + '</p>' :
    (c.where ? '<p class="path">' + esc(c.where) + '</p>' : '') + (c.first ? '<p class="soft">' + esc(c.first) + '</p>' : '') + (steps.length > 1 ? '<ol>' + steps.map(s => '<li>' + esc(s) + '</li>').join('') + '</ol>' : steps.map(s => '<p>' + esc(s) + '</p>').join('')) + '<p><b>You should see:</b> ' + esc(c.see) + '</p>') + '</section>';
}
function summaryTab(i) {
  const c = lookOf(i);
  return c ? lookBox(i, c) + fold('look-more-' + i.id, false, 'Proof and details', '<p class="goal">' + mark(i.fields.Goal || i.fields.Problem || '') + '</p>' + summaryRest(i), 'look-more') : summaryRest(i);
}
function summaryRest(i) {
  const q = M.open.filter(x => x.release === i.id), b = inBatch(i), waits = waitWords(i.waits), un = unlockWords(i);
  return (q.length ? '<p class="call">Claude asks: <a href="#questions">' + esc(q.map(x => (x.num || x.id) + ' ' + (x.title || '')).join(', ')) + '</a></p>' : '') +
    '<h3>What to check</h3>' + whatToCheck(i) + '<h3>Proof</h3>' + (prOf(i).length ? '<p>' + prLinks(i) + '</p>' : '') + (i.evidence ? lines(i.evidence) : prOf(i).length ? '' : '<p>None yet. Claude adds the PR, the test counts and what it checked.</p>') +
    (waits || un ? '<h3>Order</h3>' : '') + (waits ? '<p>' + waits + '.</p>' : '') + (un ? '<p>' + un + '.</p>' : '') +
    '<p class="soft">' + [b ? '<button class="link" data-act="show-batch" data-i="' + b.index + '">' + esc(b.name) + '</button>' : 'Not in a batch', sizeWord(i), esc(i.type), i.closedOut?.at ? 'Accepted ' + esc(when(i.closedOut.at)) : ''].filter(Boolean).join('<i></i>') + '</p>';
}
const builderOf = i => { const b = M.settings.builders?.[i.id]; return PROMPTS.builders.some(x => x.key === b) ? b : PROMPTS.builders[0].key; };
const stepsOf = i => T.get('steps/' + i.id) || {};
const touched = v => v && (v.checked || v.sentAt || v.copiedAt);
const promptCtx = i => ({needs: i.dependencies.flatMap(d => prOf(M.by[d])).filter(l => l.kind === 'pr').map(l => 'PR ' + l.n), pr: prOf(i).find(l => l.kind === 'pr')?.n || ''});
function buildTab(i) {
  const key = builderOf(i), b = PROMPTS.builder(key), ctx = promptCtx(i), saved = stepsOf(i);
  if (i.status === DONE) return '<p>This release is done.</p>';
  const steps = PROMPTS.steps(i, key, ctx), next = steps.find(s => !saved[s.id]?.checked)?.id, own = b.flow === 'steps';
  const picker = PROMPTS.builders.length < 2 ? '' : '<div class="builders" role="group" aria-label="Who builds this release">' + PROMPTS.builders.map(x => '<button data-act="builder" data-b="' + esc(x.key) + '" data-id="' + esc(i.id) + '" aria-pressed="' + (key === x.key) + '">' + esc(x.name) + '</button>').join('') + '</div>';
  const setup = !own ? '' : fold('setup-' + key, !Object.values(saved).some(touched), 'Set up a separate folder (one time)', '<p>' + esc(b.name) + ' works in its own folder, so your files and keys stay out of it. Run this one time in a terminal:</p>' + (PROMPTS.clone(key) ? code('setup-1', PROMPTS.clone(key)) : '<p class="call">Add <code>repoUrl</code> to settings.js to see the clone command.</p>') + '<p>Then open ' + esc(b.name) + ' in that folder:</p>' + code('setup-2', PROMPTS.open(key)));
  return picker + (i.waits.length ? '<p class="call">' + waitWords(i.waits) + '. Build it after that.</p>' : '') + setup + '<ol class="steps">' + steps.map(s => stepRow(i, s, saved[s.id] || {}, s.id === next)).join('') + '</ol>' +
    (own ? fold('helpers', false, 'Helper prompts, when it goes wrong', '<ul class="plain helpers">' + PROMPTS.helpers(i, key, ctx).map(h => '<li><span>' + esc(h.label) + '</span><button data-act="copy-helper" data-id="' + esc(i.id) + '" data-h="' + esc(h.id) + '">Copy</button>' + fold(h.id, false, 'Read', '<pre>' + esc(h.text) + '</pre>') + '</li>').join('') + '</ul>') : '');
}
const code = (id, text) => '<div class="code-line"><code id="' + id + '">' + esc(text) + '</code><button data-act="copy-code" data-from="' + id + '">Copy</button></div>';
function stepRow(i, s, v, next) {
  return '<li class="step' + (next ? ' next' : '') + (v.checked ? ' done' : '') + '"><div class="step-top"><div><b>' + esc(s.label) + '</b>' + (s.hint ? '<p>' + esc(s.hint) + '</p>' : '') + (v.copiedAt ? '<small>Copied ' + esc(when(v.copiedAt)) + '</small>' : '') + '</div>' +
    '<button' + (next ? ' class="primary"' : '') + ' data-act="copy-step" data-id="' + esc(i.id) + '" data-s="' + esc(s.id) + '">Copy prompt</button></div>' + (next ? '<p class="soft">' + esc(s.to) + '</p>' : '') +
    '<div class="step-foot"><label><input type="checkbox" data-step="' + esc(s.id) + '" data-id="' + esc(i.id) + '"' + (v.checked ? ' checked' : '') + '> Passed</label>' + fold('text-' + s.id, false, 'Read the prompt', '<pre>' + esc(s.text) + '</pre>') + '</div></li>';
}
function planTab(i) {
  const skip = new Set(['Goal', 'How to check it', 'Parts']), parts = PROMPTS.parts(i);
  const first = ['Problem', 'Decided', 'Files', 'Tests', 'Branch'], rest = Object.entries(i.fields).filter(([k, v]) => !skip.has(k) && String(v).trim()).sort((a, b) => (first.indexOf(a[0]) + 1 || 99) - (first.indexOf(b[0]) + 1 || 99));
  const b = inBatch(i), list = ids => ids.length ? '<ul class="plain">' + ids.map(id => '<li>' + link(id, show(id) + ' ' + M.by[id].name) + ' ' + pill(M.by[id].status) + '</li>').join('') + '</ul>' : '<p>None.</p>';
  const at = b ? b.ids.indexOf(i.id) : -1;
  return (PROMPTS.field(i, 'Parts') ? '<h3>Parts</h3><ol>' + parts.map(p => '<li>' + mark(p) + '</li>').join('') + '</ol>' : '') + rest.map(([k, v]) => '<h3>' + esc(k) + '</h3>' + (Array.isArray(v) ? '<ul class="plain">' + v.map(x => '<li>' + mark(x) + '</li>').join('') + '</ul>' : lines(String(v)))).join('') +
    '<h3>Needs first</h3>' + list(i.dependencies) + '<h3>Unlocks</h3>' + list(i.unlocks) +
    (i.status === DONE ? '' : '<h3>Batch</h3><form class="inline" data-form="move" data-id="' + esc(i.id) + '"><select id="move-to" aria-label="Batch">' + (b ? '' : '<option value="">Choose a batch</option>') + M.batches.filter(x => !x.finished).map(x => '<option value="' + esc(x.name) + '"' + (x === b ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + (b ? '<option value="-">No batch</option>' : '') + '</select><button>Move</button>' + (at > 0 ? '<button type="button" data-act="move-up" data-id="' + esc(i.id) + '">Move up</button>' : '') + '</form>') +
    '<p class="soft">' + esc(i.category) + '</p>';
}
function notesTab(i) {
  return '<form data-form="note" data-id="' + esc(i.id) + '"><label>Add a note<textarea id="note-' + esc(i.id) + '" rows="3" maxlength="2000"></textarea></label><button class="primary">Add note</button></form><h3>Notes</h3>' + (i.notes ? '<div class="notes">' + i.notes.split(/\n+/).filter(Boolean).reverse().map(n => '<p>' + mark(n) + '</p>').join('') + '</div>' : '<p>No notes yet.</p>') +
    fold('edit-card', false, 'Edit this card', '<form class="edit" data-form="edit" data-id="' + esc(i.id) + '"><label>Status<select id="edit-status">' + STATUSES.map(s => '<option' + (s === i.status ? ' selected' : '') + '>' + esc(s) + '</option>').join('') + '</select></label><label class="tick"><input type="checkbox" id="edit-urgent"' + (i.urgent ? ' checked' : '') + '> Urgent. It goes to the front of Build next.</label><label>PR and issue numbers, for example pr:12<input id="edit-links" value="' + esc(i.links.join(', ')) + '"></label><label>Proof<textarea id="edit-evidence" rows="5">' + esc(i.evidence) + '</textarea></label><label>All notes<textarea id="edit-notes" rows="6">' + esc(i.notes) + '</textarea></label><button>Save card</button></form>');
}
function mainAction(i) {
  if (sendBack) return '<form class="back" data-form="send-back" data-id="' + esc(i.id) + '"><label>What must change?<textarea id="back-' + esc(i.id) + '" rows="3" maxlength="2000" required></textarea></label><div class="acts"><button class="primary">Send back</button><button type="button" data-act="cancel-back">Cancel</button></div></form>';
  const b = (act, label, cls = '') => '<button class="' + cls + '" data-act="' + act + '" data-id="' + esc(i.id) + '">' + label + '</button>';
  if (i.status === CHECK) return '<div class="acts">' + b('accept', 'Accept', 'primary') + b('ask-back', 'Send back') + '</div>';
  if (i.status === DONE) return '<div class="acts">' + b('reopen', 'Open again') + '</div>';
  if (i.status === HOLD) return '<div class="acts">' + b('unhold', 'Take off hold', 'primary') + '</div>';
  if (i.waits.length && i.status === NEW) { const w = i.waits.find(id => M.by[id].status === CHECK) || i.waits[0]; return '<div class="acts"><button class="primary" data-card="' + esc(w) + '">' + (M.by[w].status === CHECK ? 'Check ' : 'Open ') + esc(show(w)) + ' first</button></div>'; }
  return tab === 'build' ? '' : '<div class="acts">' + b('to-build', 'Open the build prompts', 'primary') + '</div>';
}
function drawPanel(keep) {
  const el = $('#panel'), i = card && M.by[card];
  if (!i) { el.hidden = true; el.innerHTML = ''; document.body.classList.remove('has-panel'); return; }
  const top = keep ? el.querySelector('.panel-body')?.scrollTop || 0 : 0;
  const at = queue ? queue.indexOf(i.id) : -1, body = {summary: summaryTab, build: buildTab, plan: planTab, notes: notesTab}[tab](i);
  el.hidden = false; document.body.classList.add('has-panel');
  el.innerHTML = '<div class="panel-top">' + (at >= 0 ? '<div class="queue"><span>Check ' + (at + 1) + ' of ' + queue.length + '</span><button data-act="queue-go" data-by="-1"' + (at ? '' : ' disabled') + '>Previous</button><button data-act="queue-go" data-by="1"' + (at < queue.length - 1 ? '' : ' disabled') + '>Skip</button></div>' : '') +
    '<div class="panel-title"><h2 id="panel-title" tabindex="-1"><span class="code">' + esc(show(i.id)) + '</span> ' + esc(i.title) + '</h2><button class="close" data-act="close" aria-label="Close the card">×</button></div><p class="state">' + pill(i.status) + (i.urgent ? ' <b>Urgent</b>' : '') + '</p>' +
    '<div class="card-tabs" role="tablist">' + Object.entries(TABS).map(([k, n]) => '<button role="tab" aria-selected="' + (tab === k) + '" data-act="tab" data-tab="' + k + '">' + n + '</button>').join('') + '</div></div><div class="panel-body">' + ((tab === 'summary' && !lookOf(i)) || tab === 'plan' ? '<p class="goal">' + mark(i.fields.Goal || i.fields.Problem || '') + '</p>' : '') + body + '</div><div class="panel-foot">' + mainAction(i) + '</div>';
  el.querySelector('.panel-body').scrollTop = top;
}
function legend() {
  const list = rows => '<dl>' + rows.map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + esc(v) + '</dd></div>').join('') + '</dl>';
  return '<section class="wrap legend"><div class="head"><h2>What the words mean</h2><button data-act="legend">Close</button></div><div class="two">' + list(CFG.statuses.map(s => [pill(s.name), s.means])) + list([...CFG.types, ...CFG.sizes].map(x => [esc(x.name), x.means]).concat(Object.entries(CFG.codes).map(([k, v]) => [esc(k), v]))) + '</div></section>';
}

/* ---------- draw ---------- */
let drawn = false;
function draw(keep = true) {
  buildModel();
  const focus = document.activeElement, id = focus?.id, sel = id && 'selectionStart' in focus && /^(text|search|textarea)$/.test(focus.type) ? [focus.selectionStart, focus.selectionEnd] : null;
  const y = scrollY, pages = {home: homePage, batches: batchesPage, releases: releasesPage, questions: questionsPage};
  $('#main').innerHTML = (T.readOnly ? '<p class="wrap call bad">The saved data did not load, so this page saves nothing. Reload the page to try again. If you opened the file on your computer, publish it first: see STARTER-PROMPT.md.</p>' : '') + (pendingImport ? '<div class="wrap call bad"><p>Put back the saved data from <b>' + esc(pendingImport.name) + '</b>? It replaces every card, batch, question and note that is in the file, on every device. Cards that are not in the file stay.</p>' + (pendingImport.raw.project !== CFG.project ? '<p><b>This backup is from another project: ' + esc(pendingImport.raw.project || 'no name') + '.</b></p>' : '') + '<div class="acts"><button class="primary" data-act="import-yes">Put back this backup</button><button data-act="import-no">Cancel</button></div></div>' : '') + (legendOpen ? legend() : '') + (query.trim() ? searchPage() : pages[page]());
  drawPanel(keep);
  for (const a of document.querySelectorAll('.tabs a')) {
    const name = a.getAttribute('href').slice(1), n = name === 'questions' ? M.open.length : name === 'releases' ? M.checks.length : 0;
    if (name === page && !query.trim()) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    a.innerHTML = esc(name[0].toUpperCase() + name.slice(1)) + (n ? ' <span class="count" title="' + (name === 'questions' ? 'open questions' : 'waiting for your check') + '">' + n + '</span>' : '');
  }
  for (const [key, value] of Object.entries(drafts)) { const el = document.getElementById(key); if (el) { if (el.type === 'checkbox') el.checked = value; else el.value = value; } }
  if (keep && id && document.activeElement !== document.getElementById(id)) { const el = document.getElementById(id); el?.focus({preventScroll: true}); if (sel && el) try { el.setSelectionRange(...sel); } catch { /* not a text field */ } }
  scrollTo(0, keep ? y : 0);
  const strip = $('.track'), here = $('.track .here'); if (strip && here) strip.scrollLeft = here.offsetLeft - strip.offsetLeft - strip.clientWidth / 2;
  $('#save-state').textContent = T.saveText;
  drawn = true;
}
let waiting = 0;
T.onChange(() => { if (drawn && !waiting) waiting = requestAnimationFrame(() => { waiting = 0; draw(); }); });

/* ---------- where am I ---------- */
function route(first) {
  const name = decodeURIComponent(location.hash.slice(1));
  const id = name.startsWith('card-') ? name.slice(5) : '';
  const was = page;
  if (id && T.plan.some(p => p.id === id)) { if (card !== id) { card = id; sendBack = false; } }
  else { card = null; queue = null; sendBack = false; if (['home', 'batches', 'releases', 'questions'].includes(name)) page = name; else if (!name) page = 'home'; if (!first && was !== page) query = $('#search').value = ''; }
  draw(!first && (!!card || was === page));
  if (card) { $('#panel .panel-body').scrollTop = 0; $('#panel-title')?.focus({preventScroll: true}); }
}
function openCard(id, inQueue) { if (!inQueue) queue = null; tab = 'summary'; sendBack = false; lastFocus ||= document.activeElement?.dataset?.card; if (location.hash === '#card-' + id) { card = id; draw(); } else location.hash = 'card-' + id; }
let lastFocus = '';
function closeCard() { const back = lastFocus; lastFocus = ''; queue = null; location.hash = page; if (back) requestAnimationFrame(() => document.querySelector('#main [data-card="' + CSS.escape(back) + '"]')?.focus({preventScroll: true})); }

/* ---------- save ---------- */
/* The owner's own changes must not show in "What changed", so the print of that card is updated too. */
function markSeen(fn) { if (M.seen?.items) T.commit('meta/seen', d => { fn(d); }); }
function setItem(id, change) { if (T.commit('progress/' + id, change)) { buildModel(); const p = printItem(M.by[id]); markSeen(d => { (d.items ??= {})[id] = p; }); return true; } return false; }
function setRun(change) {
  if (!T.commit('meta/runsheet', d => { d.batches ??= firstBatches(); change(d); })) return false;
  buildModel(); const all = Object.fromEntries(M.batches.map(b => [b.name, printBatch(b)])); markSeen(d => { d.batches = all; }); return true;
}
const addNote = (d, text) => { d.notes = (d.notes ? d.notes + '\n' : '') + noteDay() + ': ' + text; };
const clearAccepted = id => { const b = inBatch(M.by[id]); if (b?.acceptedAt) setRun(d => { const x = d.batches.find(y => y.name === b.name); if (x) delete x.acceptedAt; }); };
function setStatus(id, status) {
  if (status === DONE) return setItem(id, d => { d.status = DONE; d.closedOut = {at: now(), by: 'owner'}; });
  if (M.by[id].status === DONE) clearAccepted(id);
  return setItem(id, d => { d.status = status; delete d.closedOut; });
}
function afterDecision(id, text) {
  if (!queue) { toast(text); draw(); return; }
  const at = queue.indexOf(id);
  queue = queue.filter(x => x !== id && M.by[x]?.status === CHECK);
  if (queue.length) { const next = queue[Math.min(Math.max(at, 0), queue.length - 1)]; toast(text + ' Next: ' + show(next) + '.'); openCard(next, true); }
  else { toast(text + ' No more releases to check.'); closeCard(); }
}
const batchRequest = b => PROMPTS.batch(b.name, b.ids.map(show), b.goal);
const updateSteps = (id, change) => T.commit('steps/' + id, change);
const personal = change => T.commit('meta/personal', d => { if (!Array.isArray(d.reminders)) d.reminders = []; change(d); });

/* ---------- clicks ---------- */
const isBackup = raw => raw?.app === 'build-tracker' && raw.version === 1 && !!raw.data && typeof raw.data === 'object' && Object.entries(raw.data).every(([path, v]) => /^(plan|progress|steps|questions|meta)\/[\w.~:@+-]+$/.test(path) && v && typeof v === 'object' && !Array.isArray(v));
const actions = {
  async export() {
    const data = {};
    for (const col of ['plan', 'progress', 'steps', 'questions', 'meta']) for (const id of T.ids(col)) data[col + '/' + id] = T.get(col + '/' + id);
    const text = JSON.stringify({app: 'build-tracker', version: 1, project: CFG.project, savedAt: now(), data}, null, 2);
    try { if (!T.downloads) throw 0; await T.downloads.save({filename: PROJECT + '-build-tracker-backup-' + today() + '.json', data: text}); toast('Backup saved.'); }
    catch { toast(await copy(text) ? 'Backup copied. Paste it into a .json file to keep it.' : 'The backup was not saved.'); }
  },
  'import-no'() { pendingImport = null; draw(); },
  'import-yes'() {
    const data = Object.entries(pendingImport.raw.data); pendingImport = null;
    let ok = true;
    for (const [path, value] of data) ok = T.commit(path, d => { for (const k of Object.keys(d)) delete d[k]; Object.assign(d, JSON.parse(JSON.stringify(value))); }) && ok;
    draw(); toast(ok ? 'Backup imported.' : 'Not imported. This page is read only now.');
  },
  async 'copy-plan'() { toast(await copy(PROMPTS.plan()) ? 'Copied. Paste it in Claude Code.' : 'The copy did not work. Copy the text on this page.'); },
  'remove-sample'() {
    const ids = new Set(T.base.releases.map(i => i.id)), names = new Set(T.base.batches.map(b => b.name));
    if (T.get('meta/runsheet')?.batches) setRun(d => { for (const b of d.batches) b.ids = (b.ids || []).filter(id => !ids.has(id)); d.batches = d.batches.filter(b => b.ids.length || !names.has(b.name)); });
    if (T.commit('meta/settings', d => { d.sampleRemoved = true; })) toast('The sample is removed.');
  },
  legend() { legendOpen = !legendOpen; $('#more').open = false; draw(); if (legendOpen) scrollTo(0, 0); },
  'clear-search'() { query = $('#search').value = ''; draw(false); },
  close: closeCard,
  tab(t) { tab = t.dataset.tab; sendBack = false; draw(); $('#panel .panel-body').scrollTop = 0; $('#panel [data-tab="' + tab + '"]').focus(); },
  'to-build'() { tab = 'build'; draw(); $('#panel .panel-body').scrollTop = 0; },
  queue(t) { const b = t.dataset.i !== undefined ? M.batches[t.dataset.i] : null; queue = M.checks.filter(i => !b || b.ids.includes(i.id)).map(i => i.id); if (queue.length) openCard(queue[0], true); },
  'queue-go'(t) { const next = queue?.[queue.indexOf(card) + Number(t.dataset.by)]; if (next) openCard(next, true); },
  accept(t) { const id = t.dataset.id; if (M.by[id].status !== CHECK || !setStatus(id, DONE)) return; const b = inBatch(M.by[id]); afterDecision(id, show(id) + ' is accepted.' + (b?.allDone && !b.finished ? ' You can now accept ' + shortBatch(b.name) + '.' : '')); },
  'ask-back'(t) { sendBack = true; draw(); document.getElementById('back-' + t.dataset.id)?.focus(); },
  'cancel-back'() { sendBack = false; draw(); },
  reopen(t) { if (setStatus(t.dataset.id, BUILD)) toast(show(t.dataset.id) + ' is open again, in ' + BUILD + '.'); },
  unhold(t) { if (setStatus(t.dataset.id, NEW)) toast(show(t.dataset.id) + ' is off hold.'); },
  view(t) { ui.filters = {...ui.filters, status: [], batch: [], category: [], type: [], size: [], done: false, view: t.dataset.view}; remember(); query = $('#search').value = ''; if (page === 'releases' && !card) draw(); else location.hash = 'releases'; },
  layout(t) { ui.filters.layout = t.dataset.to; remember(); draw(); },
  unfilter(t) { ui.filters[t.dataset.k] = ui.filters[t.dataset.k].filter(v => v !== t.dataset.v); remember(); draw(); },
  'clear-filters'() { ui.filters = {...NO_FILTERS, layout: ui.filters.layout}; remember(); draw(); },
  'no-batch'() { ui.filters = {...NO_FILTERS, layout: ui.filters.layout, batch: ['No batch']}; remember(); location.hash = 'releases'; },
  'show-batch'(t) {
    const b = M.batches[t.dataset.i]; ui.open['batch-' + b.name] = true; if (b.finished) ui.open.finished = true; remember();
    query = $('#search').value = ''; const go = () => document.getElementById('batch-' + b.index)?.scrollIntoView({block: 'start'});
    if (page === 'batches' && !card) { draw(); go(); } else { location.hash = 'batches'; setTimeout(go, 60); }
  },
  async 'start-batch'(t) { const b = M.batches[t.dataset.i]; if (b.startedAt || !setRun(d => { const x = d.batches.find(y => y.name === b.name); if (x && !x.startedAt) x.startedAt = now(); })) return; toast(await copy(batchRequest(b)) ? shortBatch(b.name) + ' is started. The request is copied. Paste it in Claude Code.' : shortBatch(b.name) + ' is started. Use Copy request, then paste it in Claude Code.'); },
  async 'copy-batch'(t) { toast(await copy(batchRequest(M.batches[t.dataset.i])) ? 'Copied. Paste it in Claude Code.' : 'The copy did not work. Try again.'); },
  'accept-batch'(t) { const b = M.batches[t.dataset.i]; if (b.allDone && setRun(d => { const x = d.batches.find(y => y.name === b.name); if (x) x.acceptedAt = now(); })) toast(shortBatch(b.name) + ' is accepted.'); },
  'new-batch'() {
    const n = Math.max(0, ...M.batches.map(b => Number(b.name.match(/^batch\s+(\d+)/i)?.[1] || 0))) + 1, name = 'Batch ' + n;
    if (!setRun(d => { let at = 0; d.batches.forEach((b, k) => { if (/^batch\s+\d/i.test(b.name)) at = k + 1; }); d.batches.splice(at, 0, {name, ids: []}); })) return;
    ui.open['batch-' + name] = true; remember(); draw(); toast(name + ' is added. Open a card and use Plan to move it here.');
  },
  'move-up'(t) {
    const id = t.dataset.id, b = inBatch(M.by[id]), at = b.ids.indexOf(id), other = b.ids[at - 1];
    if (M.by[id].dependencies.includes(other)) return toast(show(id) + ' needs ' + show(other) + ' first, so it stays after it.');
    if (setRun(d => { const x = d.batches.find(y => y.name === b.name), k = x?.ids.indexOf(id); if (k > 0) [x.ids[k - 1], x.ids[k]] = [x.ids[k], x.ids[k - 1]]; })) toast(show(id) + ' moved up in ' + shortBatch(b.name) + '.');
  },
  seen() { const s = seenNow(); if (T.commit('meta/seen', d => { Object.assign(d, s); })) toast('The list is clear.'); },
  reviewed(t) { setItem(t.dataset.id, d => { d.review = {state: 'reviewed', at: now()}; }); },
  'rem-high'(t) { personal(d => { const r = d.reminders.find(x => x.id === t.dataset.id); if (r) r.high = !r.high; }); },
  'rem-undo'(t) { personal(d => { const r = d.reminders.find(x => x.id === t.dataset.id); if (r) { r.done = false; delete r.doneAt; } }); },
  'rem-delete'(t) { personal(d => { d.reminders = d.reminders.filter(x => x.id !== t.dataset.id); }); },
  builder(t) {
    const {id, b} = t.dataset, old = builderOf(M.by[id]); if (old === b) return;
    const begun = Object.values(stepsOf(M.by[id])).some(touched);
    if (T.commit('meta/settings', d => { (d.builders ??= {})[id] = b; })) toast(PROMPTS.builder(b).name + ' builds ' + show(id) + '. The prompts are ready.' + (begun ? ' Work already started, so check that the last builder pushed its branch.' : ''));
  },
  async 'copy-step'(t) {
    const {id, s} = t.dataset, i = M.by[id], step = PROMPTS.steps(i, builderOf(i), promptCtx(i)).find(x => x.id === s);
    if (!await copy(step.text)) return toast('The copy did not work. Open "Read the prompt" and copy the text.');
    updateSteps(id, d => { d[s] = {...d[s], checked: !!d[s]?.checked, copiedAt: now()}; }); toast('Copied. ' + step.to);
  },
  async 'copy-helper'(t) { const i = M.by[t.dataset.id], h = PROMPTS.helpers(i, builderOf(i), promptCtx(i)).find(x => x.id === t.dataset.h); toast(await copy(h.text) ? 'Copied.' : 'The copy did not work. Open Read and copy the text.'); },
  async 'copy-code'(t) { toast(await copy(document.getElementById(t.dataset.from).textContent) ? 'Copied. Paste it in a terminal.' : 'The copy did not work.'); },
  'change-answer'(t) { ui.open['q-' + t.dataset.id] = true; draw(); }
};
document.addEventListener('click', e => {
  for (const d of document.querySelectorAll('details.menu[open]')) if (!d.contains(e.target)) { d.open = false; if (d.dataset.key) ui.open[d.dataset.key] = false; }
  const t = e.target.closest('[data-act],[data-card]');
  if (!t || t.disabled) return;
  if (t.dataset.act) actions[t.dataset.act]?.(t); else openCard(t.dataset.card);
});
document.addEventListener('toggle', e => { const key = e.target.dataset?.key; if (key && e.target.isConnected && ui.open[key] !== e.target.open) { ui.open[key] = e.target.open; if (!e.target.hasAttribute('data-pop')) remember(); } }, true);

/* ---------- forms ---------- */
const val = id => (document.getElementById(id)?.value || '').trim();
const drop = (...ids) => { for (const id of ids) delete drafts[id]; };
const forms = {
  reminder() { const text = val('rem-new').slice(0, 200), due = val('rem-date'), high = $('#rem-high').checked; if (!text) return; const r = {id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text, due, high, done: false, added: now()}; drop('rem-new', 'rem-date', 'rem-high'); personal(d => { if (!d.reminders.some(x => x.id === r.id)) d.reminders.push({...r}); }); $('#rem-new').value = ''; },
  rename(f) { const b = M.batches[f.dataset.i], name = val('rename-' + b.index).slice(0, 80); if (!name || name === b.name) return; if (M.batches.some(x => x.name === name)) return toast('Another batch has that name.'); drop('rename-' + b.index); ui.open['batch-' + name] = true; remember(); if (setRun(d => { const x = d.batches.find(y => y.name === b.name); if (x) x.name = name; })) toast('Saved.'); },
  move(f) {
    const id = f.dataset.id, to = val('move-to'), i = M.by[id], from = inBatch(i); if (!to || to === from?.name) return; drop('move-to');
    if (!setRun(d => { const target = d.batches.find(b => b.name === to); if (to !== '-' && !target) return; for (const b of d.batches) b.ids = (b.ids || []).filter(x => x !== id); if (target) { let at = 0; target.ids.forEach((x, k) => { if (i.dependencies.includes(x)) at = k + 1; }); const next = target.ids.findIndex((x, k) => k >= at && M.by[x]?.dependencies.includes(id)); target.ids.splice(next < 0 ? target.ids.length : next, 0, id); } })) return;
    const text = to === '-' ? 'Taken out of ' + from.name + '.' : 'Moved ' + (from ? 'from ' + from.name + ' ' : '') + 'to ' + to + '.'; setItem(id, d => addNote(d, text)); toast(show(id) + ': ' + text);
  },
  note(f) { const id = f.dataset.id, text = val('note-' + id); if (!text) return; drop('note-' + id); if (setItem(id, d => addNote(d, text))) toast('Note added.'); },
  'send-back'(f) { const id = f.dataset.id, text = val('back-' + id); if (!text) return; drop('back-' + id); sendBack = false; if (setItem(id, d => { d.status = BUILD; delete d.closedOut; addNote(d, 'Sent back: ' + text); })) afterDecision(id, show(id) + ' is sent back.'); },
  edit(f) {
    const id = f.dataset.id, i = M.by[id], links = [...new Set(val('edit-links').toLowerCase().split(/[\s,]+/).filter(Boolean))], status = val('edit-status'), urgent = $('#edit-urgent').checked, evidence = val('edit-evidence'), text = val('edit-notes');
    if (links.length > 20 || links.some(l => !/^(pr|issue):[1-9]\d{0,8}$/.test(l))) return toast('Write each number as pr:12 or issue:3.');
    drop('edit-links', 'edit-status', 'edit-urgent', 'edit-evidence', 'edit-notes');
    if (status !== i.status) setStatus(id, status);
    if (setItem(id, d => { if (links.join() !== i.links.join()) d.links = links; if (urgent !== !!i.urgent) d.urgent = urgent; if (evidence !== i.evidence.trim()) d.evidence = evidence; if (text !== i.notes.trim()) d.notes = text; })) toast('Card saved.');
  },
  answer(f) {
    const id = f.dataset.id, q = M.questions.find(x => x.id === id), pick = f.querySelector('input[type=radio]:checked')?.value || '', text = val('answer-' + id);
    if (!pick && !text) return toast('Choose or write an answer.');
    drop('answer-' + id, 'pick-' + id); ui.open['q-' + id] = false; remember();
    if (T.commit('questions/' + id, d => { if (d.answeredAt) (d.earlier ??= []).push({answer: d.answer || '', answerText: d.answerText || '', answeredAt: d.answeredAt}); d.answer = pick; d.answerText = text; d.answeredAt = now(); d.status = 'answered'; delete d.readAt; })) { markSeen(d => { (d.questions ??= {})[id] = 'answered'; }); toast('Answer sent for ' + (q.num || id) + '.'); }
  }
};
document.addEventListener('submit', e => { e.preventDefault(); forms[e.target.dataset.form]?.(e.target); });
let notesTimer = 0;
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'search') { query = t.value; if (card) { history.replaceState(null, '', '#' + page); card = null; queue = null; } draw(); if (query) scrollTo(0, 0); return; }
  if (t.name?.startsWith('pick-')) { drafts[t.name] = t.value; return; }
  if (t.id && !t.dataset.filter && t.type !== 'file') drafts[t.id] = t.type === 'checkbox' ? t.checked : t.value;
  if (t.id === 'my-notes') { clearTimeout(notesTimer); notesTimer = setTimeout(() => { const text = drafts['my-notes']; if (text === undefined) return; delete drafts['my-notes']; personal(d => { d.notes = text.slice(0, 20000); d.notesAt = now(); }); }, 800); }
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.filter) { const f = ui.filters, k = t.dataset.filter; f[k] = t.checked ? [...f[k], t.value] : f[k].filter(v => v !== t.value); remember(); const v = t.value; draw(); document.querySelector('[data-filter="' + k + '"][value="' + CSS.escape(v) + '"]')?.focus(); }
  if (t.hasAttribute('data-filter-done')) { ui.filters.done = t.checked; remember(); draw(); }
  if (t.dataset.rem) { personal(d => { const r = d.reminders.find(x => x.id === t.dataset.id); if (r) { r.done = true; r.doneAt = now(); } }); }
  if (t.dataset.step) { const {id, step} = t.dataset, on = t.checked; updateSteps(id, d => { d[step] = {...d[step], checked: on}; }); }
  if (t.id === 'import') {
    const file = t.files[0]; t.value = ''; if (!file) return;
    try { const raw = JSON.parse(await file.text()); if (!isBackup(raw)) throw 0; pendingImport = {name: file.name, raw}; $('#more').open = false; draw(); scrollTo(0, 0); } catch { toast('This file is not a Build Tracker backup.'); }
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { const m = document.querySelector('details.menu[open]'); if (m) { m.open = false; m.querySelector('summary').focus(); } else if (card) closeCard(); else if (query) actions['clear-search'](); }
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { e.preventDefault(); $('#search').focus(); }
});
addEventListener('hashchange', () => route());

/* ---------- start ---------- */
document.title = CFG.project + ' Build Tracker';
$('#page-title').textContent = CFG.project + ' Build Tracker';
window.claude?.hot?.snapshot?.(() => ({drafts, query, tab, queue}));
function start(old) {
  if (old) { Object.assign(drafts, old.drafts || {}); query = $('#search').value = old.query || ''; tab = TABS[old.tab] ? old.tab : 'summary'; queue = old.queue || null; }
  route(true);
}
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data);
