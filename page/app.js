'use strict';
/* The pages of one build, the clicks and the routing. All data comes from T (loader.js). The pages across builds are in overview.js.
   S holds the settings of the build on the screen, PROMPTS its prompts and M its model. inBuild() draws a part of another build.
   Links: #overview, #start-build, #build-{id}-{page} and #build-{id}-card-{ID}. The build in the root collections has short links: #home, #card-ID. */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
let S = {}, PROMPTS = {};
const CHECK = 'Needs your check', BUILT = "Built, Can't Test Yet";
const STATUSES = ['Not started', 'Building', CHECK, BUILT, 'Done', 'On hold'];
const TONE = {'Not started': 'new', Building: 'build', [CHECK]: 'check', [BUILT]: 'built', Done: 'done', 'On hold': 'hold'};
const OLD_STATUS = {'In flight': 'Building', 'Needs rework': 'Building', Blocked: 'On hold', Planned: 'On hold'};
/* ---------- model: read once for each drawing ---------- */
let M;
const now = () => new Date().toISOString();
const show = id => S.numberPrefix && /^\d+$/.test(id) ? S.numberPrefix + id : String(id);
const listOf = v => Array.isArray(v) ? v : [];
const goalOf = i => i.fields.Goal || i.fields.Fix || i.fields.Issue || i.fields.Problem || '';
const shortBatch = name => String(name).split(' · ')[0].trim() || String(name);
const batchGoalName = name => String(name).split(' · ').slice(1).join(' · ').trim();
const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);
const statusWord = s => OLD_STATUS[s] || (STATUSES.includes(s) ? s : 'Not started');
function sizeOf(i) {
  const h = i.hours || [];
  if (h.length === 2) return h[1] <= 6 ? 'S' : h[1] < 24 ? 'M' : 'L';
  const m = String(i.size || '').match(/\b[SML]\b/g);
  return m ? m[m.length - 1] : 'S';
}
function buildModel() {
  const run = T.get('meta/runsheet') || {};
  const items = T.plan.map(p => {
    const saved = T.get('progress/' + p.id) || {};
    const item = {...p, ...saved, id: p.id, size: sizeOf(p), status: statusWord(saved.status || p.status),
      gate: ['Required', 'Baseline', 'Pilot'].includes(p.gate) ? 'Required' : 'Later',
      category: Object.keys(S.categories).find(k => k === p.category || S.categories[k].includes(p.category)) || String(p.category || 'Other'),
      links: Array.isArray(saved.links) ? saved.links : p.links || [], notes: String(saved.notes || ''), evidence: String(saved.evidence || '')};
    item.name = (typeof saved.displayName === 'string' && saved.displayName.trim()) || String(item.short || item.title);
    return item;
  });
  const by = Object.assign(Object.create(null), Object.fromEntries(items.map(i => [i.id, i])));
  const batches = listOf(run.batches).filter(b => b && typeof b === 'object').map((b, index) => {
    const ids = listOf(b.ids).filter(id => by[id]);
    const list = ids.map(id => by[id]);
    const allDone = list.length > 0 && list.every(i => i.status === 'Done');
    return {index, name: String(b.name || 'Batch'), ids, list, startedAt: b.startedAt, acceptedAt: b.acceptedAt, plannedAt: b.plannedAt, allDone,
      finished: allDone && (!!b.acceptedAt || ids.every(id => listOf(S.beforeSignoff).includes(id))),
      begun: !!b.startedAt || allDone || list.some(i => ['Building', CHECK, BUILT].includes(i.status)),
      goal: list.map(i => i.fields['Batch result']).find(Boolean) || String(b.goal || '')};
  });
  batches.forEach(b => b.ids.forEach((id, at) => { by[id].batchAt = b.index; by[id].place = b.index * 1000 + at; }));
  items.forEach((i, at) => { if (i.place === undefined) i.place = 1e6 + at; i.unlocks = []; });
  items.forEach(i => i.dependencies.forEach(d => by[d]?.unlocks.push(i.id)));
  items.forEach(i => { i.waits = i.status === 'Done' ? [] : i.dependencies.filter(d => by[d].status !== 'Done'); });
  const questions = T.ids('questions').map(id => ({id, ...T.get('questions/' + id)})).filter(q => q.text || q.title)
    .sort((a, b) => String(a.askedAt || '').localeCompare(String(b.askedAt || '')) || a.id.localeCompare(b.id, undefined, {numeric: true}));
  M = {items, by, batches, questions, settings: T.get('meta/settings') || {}, personal: T.get('meta/personal') || {}, review: T.get('meta/review') || {}, seen: T.get('meta/seen'), free: (S.grades && T.get(S.grades.doc)) || {}};
  M.order = [...items].sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || a.place - b.place);
  M.checks = M.order.filter(i => i.status === CHECK);
  M.open = questions.filter(q => !q.answeredAt);
  const everyTask = taskAll();
  M.tasks = everyTask.filter(t => !t.removed); M.tasksGone = everyTask.filter(t => t.removed);
  M.myTasks = M.tasks.filter(t => t.owner === 'you' && ['todo', 'doing'].includes(t.status) && !isAsleep(t));
  const building = batches.findLast(b => b.list.some(i => i.status === 'Building'));
  /* Between two releases nothing is in Building: then the first begun batch in line that still has releases to build. */
  M.working = building || batches.find(b => b.begun && !b.finished && b.list.some(i => i.status === 'Not started')) || null;
  /* No batch is in work: the first batch in line that is not begun is up next. */
  M.upNext = M.working ? null : batches.find(b => b.ids.length && !b.begun) || null;
}
/* The one batch to look at now has a box around it: the batch in work, or else the batch that is up next. */
const focusClass = b => b === M.working ? ' here' : b === M.upNext ? ' here up-next' : '';
const focusMark = b => b === M.working ? ' <em>Work now</em>' : b === M.upNext ? ' <em class="next-mark">Up next</em>' : '';
const inBatch = i => i.batchAt === undefined ? null : M.batches[i.batchAt];

/* ---------- words ---------- */
const link = (id, label = show(id)) => '<button class="link" data-card="' + esc(id) + '" title="' + esc(M.by[id]?.name || '') + '">' + esc(label) + '</button>';
function joinWords(list) { return list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]; }
function idList(ids, max = 4) { const head = ids.slice(0, max).map(id => link(id)); return joinWords(ids.length > max ? [...head, plural(ids.length - max, 'more', 'more')] : head); }
/* "Waits for your check of R9 and R20, and for R10 to be built" */
function waitWords(ids) {
  if (!ids.length) return '';
  const check = ids.filter(id => M.by[id].status === CHECK), hold = ids.filter(id => M.by[id].status === 'On hold'), built = ids.filter(id => M.by[id].status === BUILT), rest = ids.filter(id => !check.includes(id) && !hold.includes(id) && !built.includes(id));
  const parts = [];
  if (check.length) parts.push('your check of ' + idList(check));
  if (rest.length) parts.push(idList(rest) + ' to be built');
  if (built.length) parts.push(idList(built) + ', built but not tested yet');
  if (hold.length) parts.push(idList(hold) + ', which ' + (hold.length === 1 ? 'is' : 'are') + ' on hold');
  return 'Waits for ' + parts.join(', and for ');
}
const unlockWords = i => { const ids = i.unlocks.filter(id => M.by[id].status !== 'Done'); return ids.length ? 'Unlocks ' + idList(ids) : ''; };
const day = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString(undefined, {month: 'short', day: 'numeric'}); };
const when = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString(undefined, {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}); };
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const noteDay = () => new Date().toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'});
/* The flag of a graded builder (S.grades). Only a build with that setting shows it. */
const FIT = {yes: 'Good fit', part: 'Some parts', no: 'Not a fit', none: 'Not graded'};
const SIGN = {yes: '<path d="M3 8.5l3.2 3.2L13 4.8"/>', part: '<path d="M8 2.2L14.4 13.4H1.6zM8 6.6v3M8 11.6v.1"/>', no: '<path d="M4 4l8 8M12 4l-8 8"/>', none: '<path d="M4 8h8"/>'};
const isOpenWork = i => ![CHECK, BUILT, 'Done'].includes(i.status);
const freeOf = i => { const g = M.free.items?.[i.id]; return g && g.grade !== 'none' && FIT[g.grade] ? g : {grade: 'none', why: 'Ask ' + AI + ' to grade it.'}; };
const freePill = (grade, words = false) => '<span class="free ' + grade + '" title="' + esc(S.grades.name) + ': ' + FIT[grade] + '">' + esc(S.grades.name) + '<span class="sign"><svg viewBox="0 0 16 16" aria-hidden="true">' + SIGN[grade] + '</svg>' + (words ? FIT[grade] : '<span class="sr">' + FIT[grade] + '</span>') + '</span></span>';
function freeWhy(i) {
  const g = freeOf(i), not = g.grade === 'yes' ? PROMPTS.notReady(i, S.grades.builder, promptCtx(i)) : '';
  return (g.parts ? '<b>Only this part:</b> ' + esc(g.parts) + ' ' : '') + esc(g.why || '') + (not ? ' Before it starts, ' + AI + ' ' + (PROMPTS.files(i).length ? 'splits it into smaller tasks.' : 'adds the file list.') : '');
}
function batchFree(b) {
  if (!S.grades) return null;
  const open = b.list.filter(isOpenWork), n = k => open.filter(i => freeOf(i).grade === k).length;
  if (!open.length) return null;
  const grade = ['yes', 'no', 'none'].find(k => n(k) === open.length) || (n('yes') || n('part') ? 'part' : 'no');
  return {grade, text: Object.keys(FIT).filter(n).map(k => n(k) + ' ' + FIT[k].toLowerCase()).join(', ')};
}
const STATUS_SHAPES = {
  new: '<circle cx="12" cy="12" r="8"/>',
  build: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  check: '<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.6"/>',
  built: '<path d="M9 3h6M10 3v6l-5.4 9.4A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.4-2.6L14 9V3"/>',
  done: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  hold: '<path d="M9 5v14m6-14v14"/>'
};
const statusLabel = s => '<svg class="status-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + STATUS_SHAPES[TONE[s]] + '</svg>' + esc(s);
const pill = s => '<span class="pill ' + TONE[s] + '">' + statusLabel(s) + '</span>';
const prOf = i => i.links.map(l => /^(pr|issue):([1-9]\d{0,8})$/.exec(l)).filter(Boolean).map(m => ({kind: m[1], n: m[2]}));
const prLinks = i => prOf(i).map(l => { const text = (l.kind === 'pr' ? 'PR ' : 'Issue ') + l.n; return S.repo ? '<a class="pr" target="_blank" rel="noopener" href="' + esc(S.repo) + '/' + (l.kind === 'pr' ? 'pull' : 'issues') + '/' + l.n + '">' + text + '</a>' : '<span class="pr">' + text + '</span>'; }).join(' ');
/* A long text from a session reads better as one sentence for each line. */
function lines(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  return t.split(/\n+/).map(p => {
    const s = p.split(/(?<=[a-z0-9)%"]\.)\s+(?=[A-Z"])/);
    return s.length > 2 ? '<ul class="sentences">' + s.map(x => '<li>' + linked(x) + '</li>').join('') + '</ul>' : '<p>' + linked(p) + '</p>';
  }).join('');
}
function toast(text) { const el = $('#toast'); el.textContent = text; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 5000); }
async function copy(text) { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } }

/* ---------- things remembered on this device ---------- */
const NO_FILTERS = {status: [], batch: [], category: [], gate: [], size: [], free: [], tags: [], view: '', done: false, layout: 'list'};
let ui = {filters: {...NO_FILTERS}, open: {}};
const viewKey = () => S.viewKey || 'build-tracker-view/' + T.cur;
function readView() { try { const s = JSON.parse(localStorage.getItem(viewKey()) || 'null'); if (s?.filters) return {...s, filters: {...NO_FILTERS, ...s.filters}, open: s.open || {}}; } catch { /* starts clean */ } return {filters: {...NO_FILTERS}, open: {}}; }
function remember() { try { localStorage.setItem(viewKey(), JSON.stringify(ui)); } catch { /* not kept */ } }
let drafts = {};                    // field id -> text that is typed but not saved
let page = 'overview', card = null, tab = 'summary', queue = null, sendBack = false, legendOpen = false, pendingImport = null, query = '';
let revealedCard = null;
const isOpen = (key, first = false) => ui.open[key] ?? first;
const fold = (key, first, summary, body, cls = '') => '<details class="' + cls + '" data-key="' + esc(key) + '"' + (isOpen(key, first) ? ' open' : '') + '><summary>' + summary + '</summary>' + body + '</details>';

/* ---------- search ---------- */
function searchTerms(raw = query) {
  let text = raw.toLowerCase().trim();
  const terms = [];
  text = text.replace(/(?:\bpr\s*[:#]?\s*|#)(\d+)\b/g, (m, n) => { terms.push('pr ' + n + ' '); return ' '; })
    .replace(/\bbatch\s+(\d+\w?|cleanup)\b/g, (m, n) => { terms.push('batch ' + n + ' '); return ' '; });
  return terms.concat(text.split(/\s+/).filter(Boolean));
}
function itemText(i) {
  const b = inBatch(i);
  return [show(i.id), i.id, i.name, i.title, i.short, i.status, i.category, i.gate, b?.name, b ? shortBatch(b.name) + ' ' : '', prOf(i).map(l => 'pr ' + l.n + ' ').join(''), i.notes, i.evidence, ...Object.values(i.fields)].join(' \n ').toLowerCase();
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
/* The results of the build on the screen: {total, html}. */
function searchIn() {
  const terms = searchTerms(), hit = text => terms.every(t => (text + ' ').includes(t)), exact = query.trim().toLowerCase();
  const isId = i => show(i.id).toLowerCase() === exact || i.id.toLowerCase() === exact;
  const items = M.order.filter(i => hit(itemText(i))).sort((a, b) => Number(isId(b)) - Number(isId(a)));
  const batches = M.batches.filter(b => hit((b.name + ' \n ' + shortBatch(b.name) + ' \n ' + b.goal + ' \n ').toLowerCase()));
  const questions = M.questions.filter(q => hit([q.id, q.num, q.title, q.text, q.why, q.answerText, q.release].join(' \n ').toLowerCase()));
  const sources = srcAll().filter(s => !s.removed && hit([s.name, s.start, s.domain, s.login, s.loaded, s.notes, SRC_STATES[s.state], ...s.ids.flatMap(x => [x.label, x.value]), ...s.keys.flatMap(k => [k.name, k.can, k.where])].join(' \n ').toLowerCase()));
  const tasks = M.tasks.filter(t => hit([t.title, t.why, t.doneWhen, t.type, t.waitFor, ...t.steps.map(s => s.text), ...t.links.map(l => l.label), ...t.notes.map(n => n.text)].join(' \n ').toLowerCase()));
  const audits = auAll().filter(f => hit([f.id, f.title, f.found, f.effect, f.fix, f.proof, f.area, f.note].join(' \n ').toLowerCase()));
  const total = items.length + batches.length + questions.length + sources.length + tasks.length + audits.length;
  return {total, html: (audits.length ? '<h3>' + S.auditLabel + '</h3><ul class="rows">' + audits.map(f => '<li><button class="link strong" data-act="audit-show" data-id="' + esc(f.id) + '">' + mark(f.title) + '</button><p class="facts">' + esc(f.id) + '<i></i>' + AU_RATE[f.rate] + '</p></li>').join('') + '</ul>' : '') +
    (tasks.length ? '<h3>Tasks</h3><ul class="rows">' + tasks.map(t => '<li><button class="link strong" data-act="task-show" data-id="' + esc(t.id) + '">' + mark(t.title) + '</button><p class="facts">' + taskFacts(t) + '</p></li>').join('') + '</ul>' : '') +
    (batches.length ? '<h3>Batches</h3><ul class="rows">' + batches.map(b => '<li><button class="link strong" data-act="show-batch" data-i="' + b.index + '">' + mark(b.name) + '</button><p class="snip">' + mark(b.goal) + '</p></li>').join('') + '</ul>' : '') +
    (questions.length ? '<h3>Questions</h3><ul class="rows">' + questions.map(q => '<li><a href="' + href('questions') + '" data-act="clear-search">' + mark((q.num || q.id) + ' ' + (q.title || q.text)) + '</a></li>').join('') + '</ul>' : '') +
    (sources.length ? '<h3>' + S.sourcesLabel + '</h3><ul class="rows">' + sources.map(s => '<li><a href="' + href('sources') + '" data-act="clear-search">' + mark(s.name) + '</a></li>').join('') + '</ul>' : '') +
    (items.length ? '<h3>Releases</h3><ul class="rows">' + items.map(i => row(i, snippet(i, terms))).join('') + '</ul>' : '')};
}
function searchPage() {
  const {total, html} = searchIn();
  return '<div class="wrap page"><div class="head"><h2>' + (total ? plural(total, 'result') : 'No results') + '</h2><button data-act="clear-search">Clear search</button></div>' +
    (total ? '' : '<p>' + (S.searchHelp || 'Try fewer words, a release code such as R2, or a number such as PR 12.') + '</p>') + html + '</div>';
}

/* ---------- shared pieces ---------- */
// Collapse all, Expand all: the cards and groups of one page. The choice is kept on this device
const foldBar = () => '<div class="acts fold-bar"><button data-act="fold-all" data-to="shut">Collapse all</button><button data-act="fold-all" data-to="open">Expand all</button></div>';
const FOLDS = /^(qa-|task-|batch-|group-|found-|audit-(?!tested))/;
function foldAll(open) {
  for (const d of document.querySelectorAll('main details[data-key]:not([data-pop])')) {
    if (open && (!FOLDS.test(d.dataset.key) || d.parentElement.closest('details:not(.au-group)'))) continue;
    ui.open[d.dataset.key] = d.open = open;
  }
  remember();
}
/* ---------- tags ----------
   meta/tags = {items: [{id, name, color, removed}]}. progress/{id}.tags = [tag ids]. The owner changes both on the page. A tag never changes a status. */
const TAG_COLORS = ['Orange', 'Gray', 'Blue', 'Green', 'Purple', 'Red'];
const allTags = () => listOf(T.get('meta/tags')?.items).filter(t => t && t.id && t.name);
const liveTags = () => allTags().filter(t => !t.removed);
const tagsOf = i => liveTags().filter(t => listOf(i.tags).includes(t.id));
const tagPill = (t, text = t.name) => '<span class="pill tag ' + (TAG_COLORS.includes(t.color) ? t.color : 'Gray').toLowerCase() + '">' + esc(text) + '</span>';
const tagPills = i => tagsOf(i).map(t => tagPill(t)).join('');
const batchTags = b => { const open = b.finished ? [] : b.list.filter(i => i.status !== 'Done'); return liveTags().map(t => [t, open.filter(i => listOf(i.tags).includes(t.id)).length]).filter(x => x[1]).map(([t, n]) => ' ' + tagPill(t, t.name + ': ' + n)).join(''); };
const tagMenu = i => '<details class="menu pick tag-menu" data-key="tags-' + esc(i.id) + '" data-pop' + (isOpen('tags-' + i.id) ? ' open' : '') + '><summary id="set-tags" title="Change the tags">' + (tagsOf(i).length ? 'Tags' : 'Add a tag') + '</summary><div class="menu-box">' + liveTags().map(t => '<label><input type="checkbox" id="tag-on-' + esc(t.id) + '" data-tag="' + esc(t.id) + '" data-id="' + esc(i.id) + '"' + (listOf(i.tags).includes(t.id) ? ' checked' : '') + '> ' + tagPill(t) + '</label>').join('') + '<button data-act="tag-list">Change the tag list</button></div></details>' + tagPills(i);
function tagEditor() {
  const colors = c => TAG_COLORS.map(x => '<option' + (x === c ? ' selected' : '') + '>' + x + '</option>').join(''), used = id => M.items.filter(i => listOf(i.tags).includes(id)).length, gone = allTags().filter(t => t.removed);
  const line = (t, key) => '<form class="tag-line" data-form="tag" data-id="' + esc(t.id || '') + '"><input id="tag-name-' + esc(key) + '" maxlength="30" aria-label="' + (t.id ? 'Name of the tag' : 'Name of the new tag') + '" placeholder="New tag" value="' + esc(t.name || '') + '"><select id="tag-color-' + esc(key) + '" aria-label="Color">' + colors(t.color || 'Blue') + '</select><button>' + (t.id ? 'Save' : 'Add') + '</button>' + (t.id ? '<button type="button" data-act="tag-remove" data-id="' + esc(t.id) + '">Remove</button><small>' + plural(used(t.id), 'release') + '</small>' : '') + '</form>';
  return fold('tag-list', false, 'Change the tag list', '<div class="tag-list">' + liveTags().map(t => line(t, t.id)).join('') + line({}, 'new') +
    gone.map(t => '<p class="soft">Removed: ' + esc(t.name) + ' <button class="link" data-act="tag-back" data-id="' + esc(t.id) + '">Put back</button></p>').join('') + '<p class="soft">To put a tag on a release, open the release and use Tags, next to the status.</p></div>');
}
const saveTags = change => T.commit('meta/tags', d => { if (!Array.isArray(d.items)) d.items = []; change(d.items); });
function row(i, extra = '', withBatch = true) {
  const b = inBatch(i), facts = [];
  if (i.urgent && i.status !== 'Done') facts.push('<b>Urgent</b>');
  if (i.waits.length && !['Building', CHECK, BUILT].includes(i.status)) facts.push(waitWords(i.waits));
  else if (i.status === 'Not started') facts.push('Ready to start');
  const u = i.status === CHECK ? unlockWords(i) : '';
  if (u) facts.push(u);
  return '<li class="row"><span class="code">' + mark(show(i.id)) + '</span><div class="row-main"><button class="link strong" data-card="' + esc(i.id) + '">' + mark(i.name) + '</button>' +
    '<p class="facts">' + [withBatch ? (b ? esc(shortBatch(b.name)) : 'No batch') : '', 'Size ' + i.size, ...facts].filter(Boolean).join('<i></i>') + '</p>' + extra + '</div><div class="row-end">' + prLinks(i) + (S.grades && isOpenWork(i) && ['yes', 'part'].includes(freeOf(i).grade) ? freePill(freeOf(i).grade) : '') + tagPills(i) + pill(i.status) + '</div></li>';
}
const cells = b => '<span class="cells" aria-hidden="true">' + b.list.map(i => '<i class="' + TONE[i.status] + '"></i>').join('') + '</span>';
function batchState(b) {
  const n = s => b.list.filter(i => i.status === s).length;
  if (b.finished) return 'Finished' + (b.acceptedAt ? ' ' + day(b.acceptedAt) : '');
  if (b.allDone) return 'Every release is accepted';
  if (!b.begun) return 'Not started';
  return [n('Done') ? n('Done') + ' done' : '', n(CHECK) ? n(CHECK) + ' to check' : '', n(BUILT) ? n(BUILT) + " built, can't test yet" : '', n('Building') ? n('Building') + ' in work' : '', n('Not started') ? n('Not started') + ' to build' : '', n('On hold') ? n('On hold') + ' on hold' : ''].filter(Boolean).join(', ');
}
const batchWaits = b => [...new Set(b.list.filter(i => i.status === 'Not started').flatMap(i => i.waits))].filter(id => !b.ids.includes(id));
function batchNeeds(b) {
  if (b.finished || !b.ids.length) return '';
  const check = b.list.filter(i => i.status === CHECK).map(i => i.id), q = M.open.filter(x => b.ids.includes(x.release)), out = [];
  if (check.length) out.push('Check ' + idList(check, 6));
  if (q.length) out.push('Answer ' + joinWords(q.map(x => esc(x.num || x.id))));
  if (b.allDone) out.push('Accept the batch');
  if (!b.begun) out.push('Start the batch');
  return out.join('. ');
}

/* ---------- progress pictures (Dec 30 UI pass) ---------- */
/* A release counts as done on the day it was closed out, or else the day its last PR merged. */
function doneDate(i) {
  if (i.status !== 'Done') return '';
  if (i.closedOut?.at) return String(i.closedOut.at);
  const merged = Object.values(i.github || {}).filter(g => g && g.state === 'MERGED' && g.updatedAt).map(g => String(g.updatedAt)).sort();
  return merged[merged.length - 1] || '';
}
const SEG_ORDER = [['done', 'Done'], ['built', BUILT], ['check', CHECK], ['build', 'Building']];
function segBar(list, label = true) {
  const n = list.length, done = list.filter(i => i.status === 'Done').length;
  if (!n) return label ? '<span class="seg-wrap"><span class="seg"></span><span class="seg-count">No releases</span></span>' : '';
  const parts = SEG_ORDER.map(([tone, s]) => [tone, list.filter(i => i.status === s).length]).filter(x => x[1]);
  return '<span class="seg-wrap"><span class="seg" role="img" aria-label="' + done + ' of ' + n + ' done">' + parts.map(([tone, k]) => '<i class="' + tone + '" style="width:' + (k / n * 100).toFixed(2) + '%"></i>').join('') + '</span>' + (label ? '<span class="seg-count">' + done + ' of ' + n + ' done</span>' : '') + '</span>';
}
function weekStart(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
function speedChart(items, weeks = 8) {
  const start = weekStart(new Date()), slots = [];
  for (let k = weeks - 1; k >= 0; k--) { const s = new Date(start); s.setDate(s.getDate() - 7 * k); slots.push({s, n: 0}); }
  let dated = 0;
  for (const i of items) { const at = doneDate(i); if (!at) continue; const t = Date.parse(at); if (!Number.isFinite(t)) continue; dated++; const w = weekStart(new Date(t)).getTime(); const slot = slots.find(x => x.s.getTime() === w); if (slot) slot.n++; }
  const max = Math.max(1, ...slots.map(x => x.n)), thisWeek = slots[slots.length - 1].n, last = slots[slots.length - 2]?.n || 0;
  const label = d => d.toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
  return '<div class="speed"><div class="speed-head"><b>Done per week</b><small>This week ' + thisWeek + ', last week ' + last + '</small></div>' +
    '<ol class="speed-bars">' + slots.map((x, k) => '<li title="Week of ' + esc(label(x.s)) + ': ' + plural(x.n, 'release') + '"><span class="speed-n">' + (x.n || '') + '</span><span class="speed-bar' + (k === slots.length - 1 ? ' now' : '') + '" style="height:' + (x.n / max * 100).toFixed(1) + '%"></span></li>').join('') + '</ol><div class="speed-axis"><span>' + esc(label(slots[0].s)) + '</span><span>This week</span></div>' +
    (dated ? '' : '<p class="soft">No done dates yet.</p>') + '</div>';
}
/* One strip with the size of the work: % done, the batch at work and the batches left. */
function buildStrip(m, opts = {}) {
  const total = m.items.length, done = m.items.filter(i => i.status === 'Done').length, pct = total ? Math.round(done / total * 100) : 0;
  const left = m.batches.filter(b => b.ids.length && !b.finished).length, finished = m.batches.filter(b => b.finished).length, w = m.working || m.upNext;
  const stat = (big, what, extra = '') => '<div class="strip-stat"><b>' + big + '</b><span>' + what + '</span>' + extra + '</div>';
  return '<section class="strip' + (opts.cls ? ' ' + opts.cls : '') + '">' + (opts.head || '') + '<div class="strip-grid"><div class="strip-main">' +
    '<div class="strip-pct"><b>' + pct + '%</b><span>done</span></div><div class="strip-bar">' + segBar(m.items, false) + '<p>' + done + ' of ' + plural(total, 'release') + ' done</p></div></div>' +
    stat(w ? esc(shortBatch(w.name)) : 'None', m.working || !w ? 'Current batch' : 'Up next', w ? '<small>' + esc(batchGoalName(w.name) || batchState(w)) + '</small>' : '') +
    stat(left, left === 1 ? 'Batch left' : 'Batches left', '<small>' + finished + ' finished</small>') +
    (opts.waits !== undefined ? stat(opts.waits, 'Waits for you', opts.waitsText ? '<small>' + opts.waitsText + '</small>' : '') : '') +
    '<div class="strip-speed">' + speedChart(m.items) + '</div></div>' + (opts.foot || '') + '</section>';
}

/* ---------- Home ---------- */
function nextBatch() {
  const accept = M.batches.find(b => b.allDone && !b.finished);
  if (accept) return {b: accept, title: 'Accept ' + shortBatch(accept.name), text: 'You accepted every release in it', act: 'Accept batch', do: 'accept-batch'};
  const b = M.batches.find(x => x.ids.length && !x.begun);
  if (!b) return null;
  const waits = batchWaits(b);
  return {b, title: shortBatch(b.name) + ' is next', text: waits.length ? waitWords(waits) : 'Ready to start', act: '', do: ''};
}
function yourTurn() {
  const n = M.checks.length, q = M.open.length, k = M.myTasks.length, soon = M.myTasks.filter(isSoon).length, next = nextBatch();
  const ask = S.has('questions') || q;
  return '<section class="turn"><div class="wrap"><h2>Your turn</h2><div class="turn-grid' + (ask ? '' : ' three') + '">' +
    '<div><button class="big" data-act="view" data-view="My checks" aria-label="' + plural(n, 'release') + ' to check. Open the list">' + n + '</button><p class="what">' + (n === 1 ? 'release to check' : 'releases to check') + '</p>' + (n ? '<button class="primary" data-act="queue">Start checking</button>' : '<p>Nothing waits for your check.</p>') + '</div>' +
    (!ask ? '' : '<div><a class="big" href="' + href('questions') + '" aria-label="' + plural(q, 'question') + '. Open the list">' + q + '</a><p class="what">' + (q === 1 ? 'question to answer' : 'questions to answer') + '</p>' + (q ? '<a class="btn primary" href="' + href('questions') + '">Answer</a>' : '<p>' + AI + ' has no open question.</p>') + '</div>') +
    '<div><a class="big" href="' + href('tasks') + '" aria-label="' + plural(k, 'task') + ' for you. Open the list">' + k + '</a><p class="what">' + (k === 1 ? 'task for you' : 'tasks for you') + '</p>' + (k ? '<button class="primary" data-act="task-mine">' + (soon ? soon + ' due soon' : 'Open') + '</button>' : '<p>No task waits for you.</p>') + '</div>' +
    '<div class="turn-next">' + (next ? '<button class="big words" data-act="show-batch" data-i="' + next.b.index + '">' + esc(next.title) + '</button><p class="what">' + esc(batchGoalName(next.b.name)) + '</p><p>' + next.text + '.</p>' + (next.do ? '<button class="primary" data-act="' + next.do + '" data-i="' + next.b.index + '">' + next.act + '</button>' : '') : '<p class="big words">No batch waits</p>') + '</div></div></div></section>';
}
function track() {
  if (!M.items.length) return '';
  return '<section class="wrap track-box"><h2>All batches</h2><ol class="track">' + M.batches.filter(b => b.ids.length).map(b => {
    const num = shortBatch(b.name).replace(/^Batch /, '');
    return '<li><button data-act="show-batch" data-i="' + b.index + '" class="' + focusClass(b).trim() + '" aria-label="' + esc(b.name + ', ' + batchState(b)) + '" title="' + esc(b.name + '. ' + batchState(b)) + '">' + cells(b) + '<span>' + esc(num) + '</span></button></li>';
  }).join('') + '</ol><p class="key">' + STATUSES.map(s => '<span><i class="' + TONE[s] + '"></i>' + s + '</span>').join('') + '</p></section>';
}
function workNow() {
  const active = M.order.filter(i => i.status === 'Building'), ready = M.order.filter(i => i.status === 'Not started' && !i.waits.length), first = M.order.find(i => i.status === 'Not started');
  const req = M.items.filter(i => i.gate === 'Required'), reqDone = req.filter(i => i.status === 'Done').length;
  let next = M.items.length ? '<p>Every release is started.</p>' : '<p>No releases yet.</p>';
  if (ready.length) next = '<ul class="rows">' + row(ready[0]) + '</ul>' + (ready.length > 1 ? fold('ready', false, plural(ready.length - 1, 'more ready release'), '<ul class="rows">' + ready.slice(1, 12).map(i => row(i)).join('') + '</ul>') : '');
  else if (first) next = '<p>No release is ready. ' + link(first.id, show(first.id) + ' ' + first.name) + ' comes first. ' + waitWords(first.waits) + '.</p>';
  return '<section><h2>Work now</h2>' + (M.upNext ? '<p class="now-batch"><button class="link strong" data-act="show-batch" data-i="' + M.upNext.index + '">' + esc(M.upNext.name) + '</button><br>Up next</p>' : '') + (M.working ? '<p class="now-batch"><button class="link strong" data-act="show-batch" data-i="' + M.working.index + '">' + esc(M.working.name) + '</button><br>' + esc(batchState(M.working)) + '</p>' : '') +
    (active.length ? '<ul class="rows">' + active.map(i => row(i)).join('') + '</ul>' : '<p>Nothing is being built now.</p>') + '<h3>Build next</h3>' + next +
    (!req.length ? '' : '<h3>' + S.milestone + '</h3><p>' + reqDone + ' of ' + req.length + ' required releases are done.</p><progress max="' + req.length + '" value="' + reqDone + '">' + reqDone + '</progress>') + '</section>';
}
/* What changed since he last cleared the list. meta/seen keeps a short print of each card. */
const hash = t => { let h = 0; for (const c of String(t || '')) h = (h * 31 + c.charCodeAt(0)) | 0; return h.toString(36); };
const printItem = i => [i.status, prOf(i).map(l => l.n).join(','), hash(i.evidence), hash(i.notes)].join('|');
const printBatch = b => (b.startedAt ? 's' : '') + (b.acceptedAt ? 'a' : '') + '|' + b.ids.join(',');
const printQuestion = q => q.answeredAt ? 'answered' : 'open';
function seenNow() {
  return {at: now(), items: Object.fromEntries(M.items.map(i => [i.id, printItem(i)])), batches: Object.fromEntries(M.batches.map(b => [b.name, printBatch(b)])), questions: Object.fromEntries(M.questions.map(q => [q.id, printQuestion(q)])), tasks: Object.fromEntries(taskAll().map(t => [t.id, 1]))};
}
function changes() {
  const s = M.seen, out = [];
  if (!s?.items) return out;
  for (const q of M.questions) if (s.questions?.[q.id] === undefined && !q.answeredAt) out.push({html: 'New question ' + esc(q.num || q.id) + ': <a href="' + href('questions') + '">' + esc(q.title || q.text) + '</a>'});
  for (const t of M.tasks) if (t.addedBy === 'claude' && (s.tasks ? !s.tasks[t.id] : s.at && t.addedAt > s.at)) out.push({html: 'New task: <button class="link" data-act="task-show" data-id="' + esc(t.id) + '">' + esc(t.title) + '</button>'});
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
  const list = changes(), cards = newCards(), first = list.slice(0, 8), rest = list.slice(8), li = x => '<li>' + x.html + '</li>';
  return '<section><div class="head"><h2>What changed</h2>' + (list.length || cards ? '<button data-act="seen">Mark all as seen</button>' : '') + '</div>' +
    (M.seen?.at ? '<p class="soft">Since ' + esc(when(M.seen.at)) + '. Your own changes are not listed.</p>' : '') +
    (list.length ? '<ul class="plain">' + first.map(li).join('') + '</ul>' + (rest.length ? fold('changes', false, 'Show ' + rest.length + ' more', '<ul class="plain">' + rest.map(li).join('') + '</ul>') : '') : '<p>Nothing new.</p>') + cards + '</section>';
}
function newCards() {
  const known = Array.isArray(M.review.baselineIds) ? new Set(M.review.baselineIds) : null;
  const fresh = M.items.filter(i => !M.seen?.cards?.[i.id] && (known ? !known.has(i.id) : !!i.added) && !['reviewed', 'stopped'].includes(i.review?.state) && !['reviewed', 'stopped'].includes(M.review.items?.[i.id]?.state));
  return fresh.length ? '<h3>New cards to read</h3><ul class="plain">' + fresh.map(i => '<li>' + link(i.id, show(i.id) + ' ' + i.name) + ' <button class="small" data-act="reviewed" data-id="' + esc(i.id) + '">Reviewed</button></li>').join('') + '</ul>' : '';
}
function reminders() {
  const all = Array.isArray(M.personal.reminders) ? M.personal.reminders : [], t = today();
  const open = all.filter(r => !r.done).sort((a, b) => Number(!!b.high) - Number(!!a.high) || String(a.due || '9999').localeCompare(String(b.due || '9999')) || String(a.added || '').localeCompare(String(b.added || '')));
  const done = all.filter(r => r.done).sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')));
  return '<section><h2>My reminders</h2><form class="rem-add" data-form="reminder"><input id="rem-new" maxlength="200" placeholder="Add a reminder" aria-label="New reminder"><input id="rem-date" type="date" aria-label="Due date, optional"><label><input id="rem-high" type="checkbox"> High</label><button>Add</button></form>' +
    (open.length ? '<ul class="rems">' + open.map(r => '<li' + (r.due && r.due < t ? ' class="late"' : '') + '><label><input type="checkbox" data-rem="done" data-id="' + esc(r.id) + '"> <span>' + esc(r.text) + '</span></label>' + (r.due ? '<small>' + esc(day(r.due + 'T12:00:00')) + '</small>' : '') + '<button class="star" data-act="rem-high" data-id="' + esc(r.id) + '" aria-pressed="' + !!r.high + '" aria-label="High priority">' + (r.high ? '★' : '☆') + '</button><button class="small" data-act="rem-task" data-id="' + esc(r.id) + '">Make it a task</button></li>').join('') + '</ul>' : '<p>No reminders.</p>') +
    (done.length ? fold('rems', false, 'Done (' + done.length + ')', '<ul class="rems">' + done.map(r => '<li><span>' + esc(r.text) + '</span><button class="small" data-act="rem-undo" data-id="' + esc(r.id) + '">Undo</button><button class="small" data-act="rem-delete" data-id="' + esc(r.id) + '">Delete</button></li>').join('') + '</ul>') : '') + '</section>';
}
function notes() {
  return '<section><div class="head"><h2>My notes</h2><small id="notes-saved">' + (M.personal.notesAt ? 'Saved ' + esc(when(M.personal.notesAt)) : '') + '</small></div><textarea id="my-notes" rows="6" aria-label="My notes" placeholder="It saves as you type.">' + esc(M.personal.notes || '') + '</textarea></section>';
}
/* ---------- sessions ---------- */
/* meta/sessions = {updatedAt, list: [{name, state: working|you|hold|done, now, next, you, task, report: {at, done, issues, next, you, questions}}]}.
   Only the main Claude session writes it. The page only shows it. */
const SESSION_STATES = {working: ['Working', 'build'], you: ['Waits for you', 'check'], hold: ['On hold', 'hold'], done: ['Finished', 'done']};
const REPORT_PARTS = [['done', 'Done'], ['issues', 'Issues and fixes'], ['next', 'Next'], ['you', 'You must do'], ['questions', 'Questions for you']];
function homeSessions() {
  const s = T.get('meta/sessions') || {}, list = taskList(s.list).filter(x => x.name);
  if (!list.length) return '';
  const old = Date.now() - new Date(s.updatedAt) > 864e5;
  return '<section class="wrap home-tasks home-sessions"><div class="head"><h2>Sessions</h2><small>Updated by ' + AI + ' ' + esc(when(s.updatedAt)) + (old ? '. It can be out of date' : '') + '</small></div><ul class="rows">' + list.map((x, n) => {
    const [word, tone] = SESSION_STATES[x.state] || SESSION_STATES.hold, t = x.task && taskById(x.task), r = x.report;
    return '<li class="task-row"><div class="row-main"><b>' + esc(x.name) + '</b><p>' + esc(x.now || '') + '</p>' + (x.you ? '<p><b>You:</b> ' + esc(x.you) + '</p>' : '') + (x.next ? '<p class="soft">Next: ' + esc(x.next) + '</p>' : '') +
      (t ? '<p><button class="link" data-act="task-show" data-id="' + esc(t.id) + '">Task: ' + esc(t.title) + '</button></p>' : '') +
      (r ? fold('session-' + n, false, 'Last report' + (r.at ? ', ' + esc(day(r.at)) : ''), REPORT_PARTS.map(([k, label]) => '<h3>' + label + '</h3>' + (Array.isArray(r[k]) && r[k].length ? '<ul class="plain">' + r[k].map(v => '<li>' + esc(v) + '</li>').join('') + '</ul>' : '<p>None</p>')).join('')) : '') +
      '</div><div class="row-end"><span class="pill ' + tone + '">' + word + '</span></div></li>';
  }).join('') + '</ul></section>';
}
const homePage = () => (M.items.length ? '<div class="wrap strip-box">' + buildStrip(M) + '</div>' : '') + track() + yourTurn() + firstSteps() + homeSessions() + homeTasks() + '<div class="wrap two">' + workNow() + activity() + '</div>' +
  '<div class="wrap mine-fold">' + fold('mine', false, 'My reminders and notes' + (listOf(M.personal.reminders).filter(r => !r.done).length ? ' <span class="count">' + listOf(M.personal.reminders).filter(r => !r.done).length + '</span>' : ''), '<div class="two mine">' + reminders() + notes() + '</div>', 'group') + '</div>';

/* ---------- Batches ---------- */
/* A session sets plannedAt on the batch in meta/runsheet when its questions are answered. The mark stays until work on the first release starts, also when the owner started the batch and it waits in line. */
const plannedMark = b => b.plannedAt && !b.finished && b.list.every(i => i.status === 'Not started') ? ' <span class="pill planned" title="Its plan is confirmed. No release is in work yet.">Planned</span>' : '';
function batchCard(b, first) {
  const waits = b.finished ? [] : batchWaits(b), needs = batchNeeds(b), done = b.list.filter(i => i.status === 'Done').length;
  const checks = b.list.filter(i => i.status === CHECK).length;
  const size = ['S', 'M', 'L'].map(s => [b.list.filter(i => i.size === s).length, s]).filter(x => x[0]).map(x => x[0] + ' ' + x[1]).join(', ');
  const early = !b.begun && M.batches.slice(0, b.index).find(x => x.ids.length && !x.finished);
  const fit = batchFree(b);
  const line = (k, v) => v ? '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>' : '';
  const dot = b.name.indexOf(' · ');
  const name = dot < 0 ? '<b>' + esc(b.name) + '</b>' :
    '<b>' + esc(b.name.slice(0, dot)) + '</b> ' + esc(b.name.slice(dot + 3));
  return '<details class="batch' + focusClass(b) + '" id="batch-' + b.index + '" data-key="batch-' + esc(b.name) + '"' + (isOpen('batch-' + b.name, first) ? ' open' : '') + '><summary><span class="batch-name">' + name + focusMark(b) + plannedMark(b) + batchTags(b) + (fit ? ' ' + freePill(fit.grade) : '') + '</span>' + segBar(b.list) + '<span class="batch-state">' + esc(batchState(b)) + '</span></summary><div class="batch-body">' + batchBody(b) + '</div></details>';
}
function batchBody(b) {
  const waits = b.finished ? [] : batchWaits(b), needs = batchNeeds(b), done = b.list.filter(i => i.status === 'Done').length;
  const checks = b.list.filter(i => i.status === CHECK).length;
  const size = ['S', 'M', 'L'].map(s => [b.list.filter(i => i.size === s).length, s]).filter(x => x[0]).map(x => x[0] + ' ' + x[1]).join(', ');
  const early = !b.begun && M.batches.slice(0, b.index).find(x => x.ids.length && !x.finished);
  const fit = batchFree(b);
  const line = (k, v) => v ? '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>' : '';
  return '<dl>' +
    line('Goal', esc(b.goal)) + line('Size', b.ids.length ? plural(b.ids.length, 'release') + ': ' + size + '. ' + done + ' accepted.' : 'No releases yet') + line('Waits for', waits.length ? waitWords(waits).replace('Waits for ', '').replace(/^your/, 'Your') + '.' : '') + line('Needs from you', needs ? needs + '.' : b.finished ? '' : 'Nothing now.') + line(S.grades?.name, fit ? fit.text[0].toUpperCase() + fit.text.slice(1) + '.' : '') + '</dl>' +
    (b.ids.length && !b.finished ? '<div class="acts">' + (b.begun ? '' : '<button class="primary" data-act="start-batch" data-i="' + b.index + '">Start batch</button>') + (b.allDone ? '<button class="primary" data-act="accept-batch" data-i="' + b.index + '">Accept batch</button>' : '') +
      (checks ? '<button data-act="queue" data-i="' + b.index + '">Check ' + plural(checks, 'release') + '</button>' : '') + (b.begun && !b.allDone ? '<button data-act="copy-batch" data-i="' + b.index + '">Copy request for ' + AI + '</button>' : '') +
      '<small>' + (b.startedAt ? 'Started ' + esc(when(b.startedAt)) : b.begun ? '' : 'Start saves your decision and copies the request for ' + AI + '.' + (early ? ' ' + esc(shortBatch(early.name)) + ' is not accepted yet.' : '')) + '</small></div>' : '') +
    '<ul class="rows">' + b.list.map(i => row(i, '', false)).join('') + '</ul>' + (S.root || b.finished ? '' : batchTools(b)) + (b.finished ? '' : fold('edit-' + b.name, false, S.root ? 'Change the name' : 'Change the name or goal', '<form class="inline" data-form="rename" data-i="' + b.index + '"><input id="rename-' + b.index + '" maxlength="80" aria-label="Batch name" value="' + esc(b.name) + '">' + (S.root ? '' : '<input id="batch-goal-' + b.index + '" maxlength="400" aria-label="Goal of the batch" placeholder="What works when this batch is done" value="' + esc(b.goal) + '">') + '<button>' + (S.root ? 'Save name' : 'Save') + '</button></form>'));
}

/* Board view: one column for each state, one card for each batch. A card opens the batch in the side panel. */
const BOARD = [['next', 'Not started'], ['build', 'Building'], ['between', 'In progress'], ['check', 'Needs you'], ['built', "Built, Can't Test"], ['done', 'Finished']];
/* Rules in order: any release Building -> Building; any built but not testable -> Built, Can't Test; started with releases still not started -> In progress; else any to check (or all done) -> Needs you. */
function boardCol(b) {
  if (b.finished) return 'done';
  if (b.list.some(i => i.status === 'Building')) return 'build';
  if (b.list.some(i => i.status === BUILT)) return 'built';
  const left = b.list.some(i => i.status === 'Not started');
  if (b.begun && left) return 'between';
  if (b.allDone || b.list.some(i => i.status === CHECK)) return 'check';
  return b.begun ? 'between' : 'next';
}
function boardCard(b) {
  const tags = batchTags(b), needs = tags ? '' : batchNeeds(b), dot = b.name.indexOf(' · ');
  return '<li><button class="bcard' + focusClass(b) + (batchPanel === b.index ? ' on' : '') + '" data-act="batch-open" data-i="' + b.index + '" aria-label="' + esc(b.name + '. ' + batchState(b) + '. Open details') + '">' +
    '<span class="bcard-name"><b>' + esc(dot < 0 ? b.name : b.name.slice(0, dot)) + '</b>' + focusMark(b) + plannedMark(b) + '</span>' +
    (dot < 0 ? '' : '<span class="bcard-goal">' + esc(b.name.slice(dot + 3)) + '</span>') + segBar(b.list) +
    (tags ? '<span class="bcard-tags">' + tags + '</span>' : '') + (needs ? '<span class="bcard-needs">' + esc(needs.replace(/<[^>]+>/g, '')) + '</span>' : '') + '</button></li>';
}
function boardView(list) {
  return '<div class="board">' + BOARD.map(([k, name]) => { const in_ = list.filter(b => boardCol(b) === k); return '<section class="bcol bcol-' + k + '"><h3>' + name + ' <small>' + in_.length + '</small></h3>' + (in_.length ? '<ul class="bcards">' + (k === 'done' ? [...in_].reverse() : in_).map(boardCard).join('') + '</ul>' : '<p class="soft">None</p>') + '</section>'; }).join('') + '</div>';
}
let batchPanel = null;
function drawBatchPanel(el) {
  const b = M.batches[batchPanel];
  if (!b) { batchPanel = null; return false; }
  el.hidden = false; document.body.classList.add('has-panel');
  el.innerHTML = '<div class="panel-top"><div class="panel-title"><div><h2 id="panel-title" tabindex="-1">' + esc(b.name) + '</h2><p class="soft">' + esc(batchState(b)) + '</p></div><button class="close" data-act="batch-close" aria-label="Close the batch">×</button></div></div><div class="panel-body batch-panel">' + segBar(b.list) + batchBody(b) + '</div><div class="panel-foot"></div>';
  placePanelControls(el, fullScreenPanel.matches);
  return true;
}
function batchesPage() {
  const done = M.batches.filter(b => b.finished), rest = M.batches.filter(b => !b.finished), free = M.items.filter(i => !inBatch(i) && i.status !== 'Done');
  const asBoard = ui.batchView === 'board', views = '<div class="views batch-views" role="group" aria-label="View"><button data-act="batch-view" data-to="list" aria-pressed="' + !asBoard + '">List</button><button data-act="batch-view" data-to="board" aria-pressed="' + asBoard + '">Board</button></div>';
  if (asBoard) return '<div class="wrap page batch-page"><div class="head"><h2>Batches</h2><p>' + done.length + ' finished, ' + rest.length + ' to go</p>' + views + '</div>' + boardView(M.batches) + '<div class="acts foot"><button data-act="new-batch">Add a batch</button>' + (free.length ? '<button data-act="no-batch">' + plural(free.length, 'open release') + ' with no batch</button>' : '') + '</div></div>';
  return '<div class="wrap page batch-page"><div class="head"><h2>Batches</h2><p>' + done.length + ' finished, ' + rest.length + ' to go</p>' + views + foldBar() + '</div>' +
    (done.length ? fold('finished', false, plural(done.length, 'finished batch', 'finished batches'), done.map(b => batchCard(b, false)).join(''), 'group') : '') + rest.map(b => batchCard(b, b === (M.working || M.upNext) || (!S.root && rest.length === 1))).join('') +
    '<div class="acts foot"><button data-act="new-batch">Add a batch</button>' + (free.length ? '<button data-act="no-batch">' + plural(free.length, 'open release') + ' with no batch</button>' : '') + '</div></div>';
}

/* ---------- Releases ---------- */
const VIEWS = {'My checks': 'Waits for your check', 'Next 3 batches': 'Open work in the next batches', Blocked: 'Waits for another release'};
function nextThree() { return M.batches.filter(b => b.ids.length && !b.finished && !b.allDone).filter(b => b.list.some(i => i.status === 'Not started' || i.status === 'Building')).slice(0, 3).map(b => b.index); }
function filtered() {
  const f = ui.filters, three = f.view === 'Next 3 batches' ? nextThree() : null;
  return M.items.filter(i => {
    if (f.view === 'My checks' && i.status !== CHECK) return false;
    if (f.view === 'Blocked' && !(i.waits.length && i.status === 'Not started')) return false;
    if (three && !three.includes(i.batchAt)) return false;
    if (i.status === 'Done' && !f.done && !f.status.includes('Done')) return false;
    const name = inBatch(i)?.name || 'No batch';
    return (!f.status.length || f.status.includes(i.status)) && (!f.batch.length || f.batch.includes(name)) && (!f.category.length || f.category.includes(i.category)) && (!f.gate.length || f.gate.includes(i.gate)) && (!f.size.length || f.size.includes(i.size)) && (!f.tags.length || tagsOf(i).some(t => f.tags.includes(t.id))) && (!S.grades || !f.free.length || (isOpenWork(i) && f.free.includes(FIT[freeOf(i).grade])));
  }).sort((a, b) => a.place - b.place);
}
function filterBar(count) {
  const f = ui.filters, tagName = v => liveTags().find(t => t.id === v)?.name || 'Removed tag', active = ['status', 'batch', 'category', 'gate', 'size', 'free', 'tags'].flatMap(k => f[k].map(v => [k, v]));
  const pick = (key, label, values, word = v => v) => '<details class="menu pick" data-key="pick-' + key + '" data-pop' + (isOpen('pick-' + key) ? ' open' : '') + '><summary>' + label + (f[key].length ? ' (' + f[key].length + ')' : '') + '</summary><div class="menu-box">' + values.map(v => '<label><input type="checkbox" data-filter="' + key + '" value="' + esc(v) + '"' + (f[key].includes(v) ? ' checked' : '') + '> ' + esc(word(v)) + '</label>').join('') + '</div></details>';
  return '<div class="views" role="group" aria-label="Saved views"><button data-act="view" data-view="" aria-pressed="' + !f.view + '">All</button>' + Object.keys(VIEWS).map(v => '<button data-act="view" data-view="' + v + '" aria-pressed="' + (f.view === v) + '" title="' + VIEWS[v] + '">' + v + '</button>').join('') +
    '<span class="gap"></span><button data-act="layout" data-to="list" aria-pressed="' + (f.layout === 'list') + '">List</button><button data-act="layout" data-to="board" aria-pressed="' + (f.layout === 'board') + '">Board</button></div>' +
    '<div class="filters">' + pick('status', 'Status', STATUSES) + pick('batch', 'Batch', [...M.batches.filter(b => b.ids.length).map(b => b.name), 'No batch']) + pick('category', 'Category', [...new Set(M.items.map(i => i.category))].sort()) + pick('gate', 'Type', ['Required', 'Later']) + pick('size', 'Size', ['S', 'M', 'L']) + (liveTags().length ? pick('tags', 'Tags', liveTags().map(t => t.id), tagName) : '') + (S.grades ? pick('free', S.grades.name, Object.values(FIT)) : '') +
    '<label class="tick"><input type="checkbox" data-filter-done' + (f.done ? ' checked' : '') + '> Show done</label></div>' +
    '<p class="chips"><span>' + plural(count, 'release') + '</span>' + active.map(([k, v]) => '<button class="chip" data-act="unfilter" data-k="' + k + '" data-v="' + esc(v) + '" aria-label="Remove filter ' + esc(k === 'tags' ? tagName(v) : v) + '">' + esc(k === 'batch' ? shortBatch(v) : k === 'size' ? 'Size ' + v : k === 'tags' ? 'Tag: ' + tagName(v) : k === 'free' ? S.grades?.name + ': ' + v : v) + ' ×</button>').join('') + (active.length || f.view || f.done ? '<button class="link" data-act="clear-filters">Clear all</button>' : '') + '</p>';
}
function releasesPage() {
  const list = filtered(), f = ui.filters;
  const count = list.length;
  if (card && revealedCard === card && M.by[card] && !list.some(i => i.id === card)) {
    list.push(M.by[card]);
    list.sort((a, b) => a.place - b.place);
  }
  let body = M.items.length ? '<p>No release fits these filters. Use Clear all to see every open release.</p>' : emptyReleases();
  if (list.length && f.layout === 'board') {
    body = '<div class="board">' + STATUSES.filter(s => list.some(i => i.status === s)).map(s => { const lane = list.filter(i => i.status === s); return '<section class="lane ' + TONE[s] + '"><h3>' + statusLabel(s) + ' <small>' + lane.length + '</small></h3>' + lane.map(i => '<button class="tile" data-card="' + esc(i.id) + '"><b>' + esc(show(i.id)) + '</b> ' + esc(i.name) + '<small>' + esc(inBatch(i) ? shortBatch(inBatch(i).name) : 'No batch') + (i.waits.length ? ', waits for ' + plural(i.waits.length, 'release') : '') + '</small></button>').join('') + '</section>'; }).join('') + '</div>';
  } else if (list.length) {
    const groups = Map.groupBy(list, i => i.batchAt ?? -1);
    const narrow = f.view || ['status', 'batch', 'category', 'gate', 'size', 'free', 'tags'].some(k => f[k].length), near = nextThree();
    body = [...groups].map(([at, items]) => { const b = M.batches[at]; return fold((narrow ? 'found-' : 'group-') + (b?.name || 'none'), narrow || (b && (near.includes(at) || b.list.some(i => i.status === CHECK))), esc(b?.name || 'Not in a batch') + ' <small>' + items.length + (b && items.length !== b.ids.length ? ' of ' + b.ids.length : '') + '</small>' + (b ? cells(b) : ''), '<ul class="rows">' + items.map(i => row(i, '', false)).join('') + '</ul>', 'group-list'); }).join('');
  }
  return '<div class="wrap page"><div class="head"><h2>Releases</h2>' + (f.view === 'My checks' && count ? '<button class="primary" data-act="queue">Start checking</button>' : '') + addButton('rel-new', 'Add a release', relEdit) + (list.length && f.layout !== 'board' ? foldBar() : '') + '</div>' + (relEdit ? relForm() : '') + (M.items.length ? filterBar(count) + tagEditor() : '') + body + '</div>';
}

/* ---------- Questions ---------- */
function questionCard(q) {
  const opts = Array.isArray(q.options) ? q.options : [], editing = !q.answeredAt || isOpen('q-' + q.id), draft = drafts['pick-' + q.id] ?? q.answer ?? q.recommended;
  const optText = k => opts.find(o => o.key === k)?.text || '';
  return '<article id="ask-' + esc(q.id) + '" class="question' + (q.answeredAt ? '' : ' open') + '"><h3><span class="code">' + esc(q.num || q.id) + '</span> ' + esc(q.title || q.text) + '</h3>' + (q.title && q.text ? '<p>' + esc(q.text) + '</p>' : '') + (q.why ? '<p class="soft">' + esc(q.why) + '</p>' : '') +
    (M.by[q.release] ? '<p>About ' + link(q.release, show(q.release) + ' ' + M.by[q.release].name) + '</p>' : '') +
    (q.answeredAt ? '<p class="answer"><b>Your answer:</b> ' + esc([q.answer, optText(q.answer)].filter(Boolean).join('. ')) + (q.answerText ? ' ' + esc(q.answerText) : '') + '</p><p class="soft">Sent ' + esc(when(q.answeredAt)) + '. ' + (q.readAt ? AI + ' read it ' + esc(when(q.readAt)) + '.' : AI + ' has not read it yet.') + '</p>' : '') +
    (editing ? '<form data-form="answer" data-id="' + esc(q.id) + '">' + (opts.length ? '<fieldset><legend class="sr">Choose an answer</legend>' + opts.map(o => '<label class="opt"><input type="radio" name="pick-' + esc(q.id) + '" value="' + esc(o.key) + '"' + (draft === o.key ? ' checked' : '') + '><span><b>' + esc(o.key) + '.</b> ' + esc(o.text) + (o.key === q.recommended ? ' <em>Recommended</em>' : '') + '</span></label>').join('') + '</fieldset>' : q.recommended ? '<p><em>Recommended</em> ' + esc(q.recommended) + '</p>' : '') +
      '<label>' + (opts.length ? 'Add a comment, if you want' : 'Your answer') + '<textarea id="answer-' + esc(q.id) + '" rows="2" maxlength="4000">' + esc(q.answerText || '') + '</textarea></label><button class="primary">' + (q.answeredAt ? 'Save new answer' : 'Send answer') + '</button></form>' : '<button data-act="change-answer" data-id="' + esc(q.id) + '">Change answer</button>') + '</article>';
}
/* Every question is in one group. A question of a batch that is in work is always a blocker, unless it is about a fix. Claude writes the group of the others. */
const ASK_GROUPS = {
  blocker: ['Blockers', 'Your answer is needed to finish a batch or a release that is already in work.'],
  planning: ['Planning', 'These complete the plan of a batch that is on the schedule and not started.'],
  fix: ['Fixes', 'These are about a repair of an earlier release or test.'],
  feature: ['New/Improved Feature', 'These are about things that were not on the schedule and are added now.']};
function askGroup(q) {
  const b = M.by[q.release] && inBatch(M.by[q.release]);
  if (q.group === 'fix' || q.answeredAt) return ASK_GROUPS[q.group] ? q.group : 'planning';
  return b?.begun && !b.finished ? 'blocker' : ASK_GROUPS[q.group] ? q.group : 'planning';
}
function askRow(q) {
  const key = 'qa-' + q.id, b = M.by[q.release] && inBatch(M.by[q.release]), need = b && needWords(b);
  return '<details class="source ask-row' + (need ? ' now' : '') + '" data-key="' + esc(key) + '"' + (isOpen(key) ? ' open' : '') + '><summary><span class="act-main"><b><span class="code">' + esc(q.num || q.id) + '</span> ' + esc(q.title || q.text) + '</b>' + (q.recommended ? '<span class="act-line">Recommended: ' + esc([q.recommended, listOf(q.options).find(o => o.key === q.recommended)?.text].filter(Boolean).join('. ')) + '</span>' : '') + '</span>' + (b ? '<span class="pill ' + (need ? 'check' : '') + '">' + esc(need || shortBatch(b.name)) + '</span>' : '') + '</summary><div class="source-body">' + questionCard(q) + '</div></details>';
}
function questionsPage() {
  const done = M.questions.filter(q => q.answeredAt).reverse(), view = ASK_GROUPS[ui.askView] ? ui.askView : '', of = (list, g) => list.filter(q => askGroup(q) === g), shown = view ? of(done, view) : done;
  const place = q => { const b = M.by[q.release] && inBatch(M.by[q.release]); return b ? b.index : 999; };
  const list = g => of(M.open, g).sort((a, b) => place(a) - place(b) || String(a.num || a.id).localeCompare(String(b.num || b.id), undefined, {numeric: true}));
  return '<div class="wrap page"><div class="head"><h2>Questions</h2><p>' + (M.open.length ? plural(M.open.length, 'open question') : '') + '</p>' + (M.open.length ? foldBar() : '') + addButton('ask-new', 'Add a question', askEdit) + '</div>' + (askEdit ? askForm() : '') +
    '<div class="views" role="group" aria-label="Show">' + [['', 'All', M.open.length], ...Object.entries(ASK_GROUPS).map(([k, [name]]) => [k, name, of(M.open, k).length])].map(([k, name, n]) => '<button data-act="ask-view" data-view="' + k + '" aria-pressed="' + (k === view) + '">' + name + ' <small>' + n + '</small></button>').join('') + '</div>' +
    (view ? [view] : Object.keys(ASK_GROUPS)).map(g => { const l = list(g), [name, help] = ASK_GROUPS[g]; return '<section class="act-group"><h3>' + name + ' <small>' + l.length + '</small></h3><p class="soft">' + (l.length ? help : 'None open.') + '</p>' + (l.length ? '<div class="act-list">' + l.map(askRow).join('') + '</div>' : '') + '</section>'; }).join('') +
    (shown.length ? fold('answered', false, 'Answered (' + shown.length + ')', shown.map(questionCard).join(''), 'group') : '') + '</div>';
}

/* ---------- Tasks ---------- */
/* One saved document for each task: tasks/{id} = {title, why, steps: [{text, done}], links: [{label, url}], doneWhen, owner: you|claude, due, high, type, release,
   status: todo|doing|waiting|done, waitFor, snooze, notes: [{at, by, text}], addedAt, addedBy, updatedAt, doneAt, removed}. Dates are YYYY-MM-DD.
   Claude may add and update tasks. Only the owner of this page marks his own tasks Done. Never save a password, key or token here. */
const TASK_STATES = {todo: 'To do', doing: 'Doing', waiting: 'Waiting', done: 'Done'};
const TASK_TONE = {todo: '', doing: 'build', waiting: 'hold', done: 'done'};
const TASK_TYPES = ['Approval', 'Account or key', 'Test', 'Decision', 'Next work', 'Other'];
const TASK_VIEWS = {all: 'All open', you: 'Yours', claude: AI, waiting: 'Waiting', done: 'Done'};
const TASK_FIELDS = ['task-title', 'task-why', 'task-steps', 'task-links', 'task-when', 'task-owner', 'task-due', 'task-high', 'task-type', 'task-release'];
let taskEdit = null, taskAsk = null;   // taskEdit = {id}: the open form. taskAsk = {id, what}: a small form or question on a card
const later = (days, from = new Date()) => { const d = new Date(from); d.setDate(d.getDate() + days); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const taskList = v => Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [];
const taskById = id => { const t = T.get('tasks/' + id); return t?.title ? {...t, id, status: TASK_STATES[t.status] ? t.status : 'todo', owner: t.owner === 'claude' ? 'claude' : 'you', steps: taskList(t.steps), links: taskList(t.links), notes: taskList(t.notes)} : null; };
const taskAll = () => T.ids('tasks').map(taskById).filter(Boolean).sort(taskOrder);
const isAsleep = t => t.status !== 'done' && !!t.snooze && t.snooze > today();
const isSoon = t => !!t.due && t.due <= later(7);
function taskRank(t) { return isAsleep(t) ? 5 : t.status === 'waiting' && !isSoon(t) ? 4 : isSoon(t) ? 0 : t.high ? 1 : t.status === 'doing' ? 2 : 3; }
function taskOrder(a, b) { return taskRank(a) - taskRank(b) || String(a.due || '9999').localeCompare(String(b.due || '9999')) || Number(!!b.high) - Number(!!a.high) || (a.order ?? 999) - (b.order ?? 999) || String(a.addedAt || '').localeCompare(String(b.addedAt || '')); }
function dueWords(t) {
  if (!t.due) return '';
  const left = Math.round((new Date(t.due + 'T12:00:00') - new Date(today() + 'T12:00:00')) / 864e5), date = day(t.due + 'T12:00:00');
  if (t.status === 'done') return 'Due ' + esc(date);
  const text = left < 0 ? 'Late, was due ' + date : left === 0 ? 'Due today' : left === 1 ? 'Due tomorrow' : 'Due ' + date + (left <= 7 ? ', in ' + left + ' days' : '');
  return left <= 7 ? '<b class="over">' + esc(text) + '</b>' : esc(text);
}
function taskFacts(t) {
  const n = t.steps.filter(s => s.done).length;
  return [dueWords(t), t.owner === 'claude' ? AI : 'You', t.steps.length ? n + ' of ' + plural(t.steps.length, 'step') : '', isAsleep(t) ? 'Snoozed until ' + esc(day(t.snooze + 'T12:00:00')) : '', t.status === 'waiting' && t.waitFor ? 'Waits for: ' + esc(t.waitFor) : ''].filter(Boolean).join('<i></i>');
}
const taskPill = t => '<span class="pill ' + TASK_TONE[t.status] + '">' + TASK_STATES[t.status] + '</span>';
const taskFlag = t => t.high && t.status !== 'done' ? '<em>High</em> ' : '';
function homeTasks() {
  const open = M.tasks.filter(t => t.status !== 'done' && !isAsleep(t)), top = open.slice(0, 5);
  return '<section class="wrap home-tasks"><div class="head"><h2>Tasks</h2><div class="acts"><button data-act="task-new">Add a task</button><a class="btn" href="' + href('tasks') + '">' + (open.length > top.length ? 'See all ' + open.length : 'Open Tasks') + '</a></div></div>' +
    (top.length ? '<ul class="rows">' + top.map(t => '<li class="task-row"><div class="row-main"><button class="link strong" data-act="task-show" data-id="' + esc(t.id) + '">' + esc(t.title) + '</button><p class="facts">' + taskFacts(t) + '</p></div><div class="row-end">' + taskFlag(t) + taskPill(t) + '</div></li>').join('') + '</ul>' : '<p>No open task.</p>') + '</section>';
}
function taskCard(t) {
  if (taskEdit?.id === t.id) return taskForm(t);
  const id = esc(t.id);
  return '<details class="source task" id="task-' + id + '" data-key="task-' + id + '"' + (isOpen('task-' + t.id) ? ' open' : '') + '><summary><span class="batch-name">' + esc(t.title) + '</span>' + taskFlag(t) + taskPill(t) + '<span class="facts">' + taskFacts(t) + '</span></summary><div class="source-body">' + taskBody(t) + '</div></details>';
}
/* The inside of a task card. Required Actions shows it too. */
function taskBody(t) {
  const id = esc(t.id), done = t.status === 'done', ask = taskAsk?.id === t.id ? taskAsk.what : '', btn = (act, label, cls = '') => '<button' + (cls ? ' class="' + cls + '"' : '') + ' data-act="' + act + '" data-id="' + id + '">' + label + '</button>';
  const rel = M.by[t.release], left = t.steps.filter(s => !s.done).length;
  return (t.why ? lines(t.why) : '') +
    (t.steps.length ? '<h3>How to do it</h3><ol class="task-steps">' + t.steps.map((s, n) => '<li><label><input type="checkbox" id="step-' + id + '-' + n + '" data-task="' + id + '" data-n="' + n + '" data-text="' + esc(s.text) + '"' + (s.done ? ' checked' : '') + (done ? ' disabled' : '') + '><span>' + linked(s.text) + '</span></label>' + stepTools(s) + '</li>').join('') + '</ol>' : '') +
    (t.links.length ? '<h3>Links</h3><ul class="plain">' + t.links.map(l => { const u = webLink(l.url); return '<li>' + (u ? '<a target="_blank" rel="noopener noreferrer" href="' + esc(u) + '">' + esc(l.label || hostOf(u)) + '</a>' : esc(l.label || l.url)) + '</li>'; }).join('') + '</ul>' : '') +
    (t.doneWhen ? '<h3>Done when</h3>' + lines(t.doneWhen) : '') +
    '<p class="facts task-meta">' + [t.type ? esc(t.type) : '', rel ? 'About ' + link(t.release, show(t.release) + ' ' + rel.name) : '', t.addedAt ? 'Added ' + esc(day(t.addedAt)) + (t.addedBy === 'claude' ? ' by ' + AI : '') : '', done && t.doneAt ? 'Done ' + esc(day(t.doneAt)) : ''].filter(Boolean).join('<i></i>') + '</p>' +
    (ask === 'done' ? '<div class="call" role="alertdialog" aria-label="Mark as done"><p>' + plural(left, 'step is', 'steps are') + ' not checked. Mark this task as done?</p><div class="acts">' + btn('task-done-yes', 'Mark as done', 'primary') + btn('task-ask-no', 'Not yet') + '</div></div>' : '') +
    (ask === 'remove' ? '<div class="call bad" role="alertdialog" aria-label="Remove this task"><p>Remove this task? You can put it back later.</p><div class="acts">' + btn('task-remove-yes', 'Remove', 'primary') + btn('task-ask-no', 'Keep it') + '</div></div>' : '') +
    (ask === 'wait' ? '<form class="inline call" data-form="task-wait" data-id="' + id + '"><input id="task-wait-text" maxlength="200" aria-label="What does it wait for?" placeholder="What does it wait for?" value="' + esc(t.waitFor || '') + '"><button class="primary">Save</button><button type="button" data-act="task-ask-no">Cancel</button></form>' : '') +
    (ask === 'snooze' ? '<form class="call" data-form="task-snooze" data-id="' + id + '"><p>Hide it until</p><div class="acts">' + [[1, 'Tomorrow'], [3, '3 days'], [7, '1 week']].map(([n, w]) => '<button type="button" data-act="task-snooze-for" data-id="' + id + '" data-days="' + n + '">' + w + '</button>').join('') + '<input type="date" id="task-snooze-date" aria-label="Date" min="' + later(1) + '"><button class="primary">Use date</button><button type="button" data-act="task-ask-no">Cancel</button></div></form>' : '') +
    '<div class="acts">' + (done ? btn('task-back', 'Open again') : btn('task-done', 'Done', 'primary') + (t.status === 'todo' ? btn('task-start', 'Start') : '') + (t.status === 'waiting' ? btn('task-start', 'Stop waiting') : btn('task-wait', 'Waiting')) + (isAsleep(t) ? btn('task-wake', 'Show now') : btn('task-snooze', 'Snooze'))) + btn('task-copy', 'Copy for ' + AI) + btn('task-edit', 'Edit') + btn('task-remove', 'Remove') + '</div>' +
    '<h3>Notes</h3>' + t.notes.map(n => '<p class="task-note"><small>' + esc(when(n.at)) + ', ' + (n.by === 'claude' ? AI : 'You') + '</small><br>' + esc(n.text) + '</p>').join('') +
    '<form class="inline" data-form="task-note" data-id="' + id + '"><input id="task-note-' + id + '" maxlength="1000" aria-label="Add a note" placeholder="Add a note"><button>Add note</button></form>';
}
function taskForm(t) {
  const opt = (v, w, on) => '<option value="' + esc(v) + '"' + (on ? ' selected' : '') + '>' + esc(w) + '</option>';
  const area = (id, label, value, rows, hint) => '<label>' + label + '<textarea id="' + id + '" rows="' + rows + '" maxlength="4000" placeholder="' + esc(hint) + '">' + esc(value || '') + '</textarea></label>';
  return '<form class="source source-form" id="task-form" data-form="task" novalidate><h3>' + (t ? 'Edit the task' : 'Add a task') + '</h3><p class="call">Do not type a password, a key or a code here.</p>' +
    '<label>Task<input id="task-title" maxlength="140" autocomplete="off" placeholder="What must be done" value="' + esc(t?.title || '') + '"></label><div class="form-grid">' +
    '<label>Who does it<select id="task-owner">' + opt('you', 'You', t?.owner !== 'claude') + opt('claude', AI, t?.owner === 'claude') + '</select></label><label>Due date, optional<input type="date" id="task-due" value="' + esc(t?.due || '') + '"></label>' +
    '<label>Type<select id="task-type">' + TASK_TYPES.map(x => opt(x, x, (t?.type || 'Other') === x)).join('') + '</select></label><label>Release, optional<select id="task-release">' + opt('', 'None', !t?.release) + M.order.map(i => opt(i.id, show(i.id) + ' ' + i.name, t?.release === i.id)).join('') + '</select></label></div>' +
    '<label class="tick"><input type="checkbox" id="task-high"' + (t?.high ? ' checked' : '') + '> High priority</label>' +
    area('task-why', 'Why it matters', t?.why, 2, 'One or two sentences') + area('task-steps', 'Steps, one on each line', t?.steps.map(s => s.text).join('\n'), 4, 'First step\nSecond step') + area('task-links', 'Links, one on each line', t?.links.map(l => (l.label ? l.label + ' | ' : '') + l.url).join('\n'), 2, 'Name | https://example.com') + area('task-when', 'Done when', t?.doneWhen, 2, 'How you know that it worked') +
    '<div class="acts"><button class="primary">Save</button><button type="button" data-act="task-cancel">Cancel</button></div></form>';
}
function tasksPage() {
  const view = TASK_VIEWS[ui.taskView] ? ui.taskView : 'all', open = M.tasks.filter(t => t.status !== 'done'), done = M.tasks.filter(t => t.status === 'done').sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')));
  const pool = {all: open, you: open.filter(t => t.owner === 'you'), claude: open.filter(t => t.owner === 'claude'), waiting: open.filter(t => t.status === 'waiting'), done}, list = pool[view];
  const groups = view === 'done' ? [['', list]] : [['Due in the next 7 days', list.filter(t => taskRank(t) === 0)], ['To do', list.filter(t => [1, 2, 3].includes(taskRank(t)))], ['Waiting', list.filter(t => taskRank(t) === 4)], ['Snoozed', list.filter(t => taskRank(t) === 5)]];
  return '<div class="wrap page"><div class="head"><h2>Tasks</h2>' + (taskEdit ? '' : '<button class="primary" data-act="task-new">Add a task</button>') + (list.length ? foldBar() : '') + '</div><p class="soft">Work that is not a release. Releases to check and questions stay on their own pages.</p>' +
    '<div class="views" role="group" aria-label="Show">' + Object.entries(TASK_VIEWS).map(([k, w]) => '<button data-act="task-view" data-view="' + k + '" aria-pressed="' + (k === view) + '">' + w + ' (' + pool[k].length + ')</button>').join('') + '</div>' +
    (taskEdit && !taskEdit.id ? taskForm(null) : '') + (list.length ? groups.filter(g => g[1].length).map(([name, items]) => (name ? '<h3>' + name + ' <small>' + items.length + '</small></h3>' : '') + items.map(taskCard).join('')).join('') : '<p class="call">No task here.</p>') +
    (M.tasksGone.length ? fold('tasks-gone', false, 'Removed (' + M.tasksGone.length + ')', '<ul class="plain">' + M.tasksGone.map(t => '<li>' + esc(t.title) + ' <button class="small" data-act="task-restore" data-id="' + esc(t.id) + '">Put back</button></li>').join('') + '</ul>', 'group') : '') + '</div>';
}
const setTask = (id, change) => T.commit('tasks/' + id, d => { change(d); d.updatedAt = now(); });
function taskSleep(id, date) {
  const t = taskById(id); taskAsk = null; drop('task-snooze-date');
  if (setTask(id, d => { d.snooze = date; })) toast('Snoozed until ' + day(date + 'T12:00:00') + '.' + (t.due && date > t.due ? ' That is after its due date, ' + day(t.due + 'T12:00:00') + '.' : ''));
}
const newTaskId = title => { const base = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'task'; return base + '-' + Date.now().toString(36); };
function taskShow(id) {
  const t = taskById(id); if (!t) return;
  if (taskEdit) { toast('Save or cancel the open form first.'); return; }
  ui.open['task-' + id] = true; ui.taskView = t.status === 'done' ? 'done' : 'all'; remember(); query = $('#search').value = '';
  const go = () => { const el = document.getElementById('task-' + id); el?.scrollIntoView({block: 'start'}); el?.querySelector('summary')?.focus({preventScroll: true}); };
  if (page === 'tasks' && !card) { draw(); go(); } else { location.hash = hashOf('tasks'); setTimeout(go, 60); }
}
function taskOpenForm(id) {
  if (taskEdit) { toast('Save or cancel the open form first.'); $('#task-form')?.scrollIntoView({block: 'start'}); return; }
  drop(...TASK_FIELDS); taskEdit = {id}; taskAsk = null; query = $('#search').value = '';
  const go = () => { $('#task-form')?.scrollIntoView({block: 'start'}); $('#task-title')?.focus({preventScroll: true}); };
  if (page === 'tasks' && !card) { draw(); go(); } else { location.hash = hashOf('tasks'); setTimeout(go, 60); }
}
function taskSave() {
  const id = taskEdit.id, was = id ? taskById(id) : null, bad = (el, text) => { toast('Not saved. ' + text); document.getElementById(el)?.focus(); };
  const rows = el => val(el).split('\n').map(x => x.trim()).filter(Boolean);
  if (!val('task-title')) return bad('task-title', 'Write the task.');
  for (const el of ['task-title', 'task-why', 'task-steps', 'task-links', 'task-when']) for (const text of rows(el)) { const s = secretIn(text, true); if (s) return bad(el, s + ' Keep it in your password manager.'); }
  const links = rows('task-links').map(x => { const at = x.lastIndexOf('|'); return at < 0 ? {label: '', url: x} : {label: x.slice(0, at).trim(), url: x.slice(at + 1).trim()}; });
  if (links.some(l => !webLink(l.url))) return bad('task-links', 'Write each link as Name | https://example.com.');
  const next = {title: val('task-title'), why: val('task-why'), doneWhen: val('task-when'), owner: val('task-owner'), due: val('task-due'), high: $('#task-high').checked, type: val('task-type'), release: val('task-release'), links: links.map(l => ({label: l.label, url: webLink(l.url)}))};
  const texts = rows('task-steps'), stepsChanged = !was || JSON.stringify(texts) !== JSON.stringify(was.steps.map(s => s.text)), at = id || newTaskId(next.title);
  const changed = Object.keys(next).filter(k => JSON.stringify(next[k]) !== JSON.stringify(was ? was[k] ?? (k === 'high' ? false : k === 'links' ? [] : '') : undefined));
  if (was && !changed.length && !stepsChanged) { taskEdit = null; drop(...TASK_FIELDS); draw(); return toast('Nothing changed.'); }
  const time = now();
  if (!setTask(at, d => {
    for (const k of changed) d[k] = JSON.parse(JSON.stringify(next[k]));
    if (stepsChanged) { const old = taskList(d.steps).slice(); d.steps = texts.map(text => { const n = old.findIndex(s => s.text === text); return n < 0 ? {text, done: false} : {...old.splice(n, 1)[0], text}; }); }
    if (!was) { d.status ??= 'todo'; d.addedAt ??= time; d.addedBy ??= 'you'; }
  })) return toast('Not saved. Reload the page and try again.');
  taskEdit = null; drop(...TASK_FIELDS); toast('Task saved.'); taskShow(at);
}
const taskPrompt = t => PROMPTS.task(t) + '\n' + (t.due ? 'Due: ' + t.due + '\n' : '') + 'Who does it: ' + (t.owner === 'claude' ? AI : 'me, with your help') + '\n' + (t.release ? 'Release: ' + show(t.release) + '\n' : '') + (t.why ? 'Why: ' + t.why + '\n' : '') +
  (t.steps.length ? 'Steps:\n' + t.steps.map((s, n) => (n + 1) + '. ' + (s.done ? '[done] ' : '') + s.text).join('\n') + '\n' : '') + (t.links.length ? 'Links:\n' + t.links.map(l => '- ' + (l.label ? l.label + ': ' : '') + l.url).join('\n') + '\n' : '') + (t.doneWhen ? 'Done when: ' + t.doneWhen + '\n' : '') + (t.waitFor && t.status === 'waiting' ? 'Waits for: ' + t.waitFor + '\n' : '') + (t.notes.length ? 'Notes:\n' + t.notes.map(n => '- ' + day(n.at) + ', ' + (n.by === 'claude' ? AI : 'me') + ': ' + n.text).join('\n') + '\n' : '') +
  'Help me with this task. Tell me one step at a time what to do, or do the parts that you can do. Ask me before you delete, send or connect something. ' + (T.local ? '' : 'Add a note to the task (' + T.path('tasks/' + t.id) + ') with the result. ') + (t.owner === 'claude' ? '' : 'I mark it Done.');

/* ---------- Data sources ---------- */
/* One saved document for each tool: sources/{id} = {name, order, start, domain, login, ids: [{label, value}], keys: [{name, can, where, ends}],
   manager, state, lastCheck, loaded, notes, updatedAt, removed}. Dates are YYYY-MM-DD. A key's end date can be "none". An empty field shows as "To fill in".
   Never save the value of a password, key or token here. */
const SRC_STATES = {connected: 'Connected', fix: 'Needs a fix', off: 'Not connected'};
const SRC_TONE = {connected: 'done', fix: 'check', off: 'hold'};
const SRC_TEXT = ['name', 'start', 'domain', 'login', 'manager', 'state', 'lastCheck', 'loaded', 'notes'];
const srcList = v => Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [];
let srcEdit = null, srcRemove = null;  // srcEdit = {id, isNew, was, data}: the open form
/* secretIn() is in shared.js, because tracker.js uses it too. */
/* Returns a safe http or https address, or ''. */
function webLink(value) {
  let text = String(value ?? '').trim();
  if (!text || /\s/.test(text)) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = 'https://' + text;
  try { const u = new URL(text); return /^https?:$/.test(u.protocol) && !u.username && !u.password && (u.hostname.includes('.') || u.hostname === 'localhost') ? u.href : ''; } catch { return ''; }
}
const hostOf = v => { const u = webLink(v); return u ? new URL(u).host : ''; };
const srcDay = v => /^\d{4}-\d\d-\d\d$/.test(v || '') ? new Date(v + 'T12:00:00').toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'}) : '';
const srcById = id => { const s = T.get('sources/' + id); return s ? {...s, id, ids: srcList(s.ids), keys: srcList(s.keys)} : null; };
const srcAll = () => T.ids('sources').map(srcById).filter(s => s?.name).sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || String(a.name).localeCompare(String(b.name)));
/* The first problem in a field, in plain words, or ''. path is a field name, or ids.0.value, or keys.0.name. */
function srcProblem(data, path) {
  const [list, at, key] = path.split('.'), value = String((key ? data[list][at]?.[key] : data[path]) ?? '').trim();
  if (!value) return path === 'name' ? 'Write the name of the tool.' : key === 'name' && ['can', 'where', 'ends'].some(k => data.keys[at][k]) ? 'Write the name of the key.' : key === 'label' && data.ids[at].value ? 'Write what this ID is.' : '';
  const secret = secretIn(value, path === 'notes') || (key === 'value' && /pass(word|code)|secret|token|(api|private) ?key|(recovery|backup) code/i.test(data.ids[at].label || '') ? 'A password, key or token does not belong here.' : '');
  if (secret) return secret + ' It is not saved. Keep it in your password manager.';
  if ((path === 'start' || path === 'manager') && !webLink(value)) return 'Use a link that starts with https:// or http://.';
  if (path === 'domain' && !hostOf(value)) return 'Write a domain, for example example.com.';
  return '';
}
const srcPaths = d => [...SRC_TEXT, ...d.ids.flatMap((x, n) => ['ids.' + n + '.label', 'ids.' + n + '.value']), ...d.keys.flatMap((x, n) => ['name', 'can', 'where', 'ends'].map(k => 'keys.' + n + '.' + k))];
const srcFieldId = path => 'src-' + path.replace(/\./g, '-');
function srcGaps(s) {
  return ['start', 'domain', 'login', 'manager', 'state', 'lastCheck', 'loaded'].filter(k => !s[k]).length + s.ids.filter(x => !x.value).length + (s.keys.length ? s.keys.reduce((n, k) => n + ['can', 'where', 'ends'].filter(f => !k[f]).length, 0) : 1);
}
function sourceCard(s) {
  if (srcEdit?.id === s.id) return sourceForm();
  const gap = (path, what) => '<button class="gap-fill" data-act="src-edit" data-id="' + esc(s.id) + '" data-path="' + path + '" aria-label="Fill in: ' + esc(what) + '">To fill in</button>';
  const line = (k, v, path) => '<div><dt>' + esc(k) + '</dt><dd>' + (v || gap(path, k)) + '</dd></div>';
  const out = (v, label) => { const u = webLink(v); return !v ? '' : u ? '<a target="_blank" rel="noopener noreferrer" href="' + esc(u) + '">' + esc(label || v) + '</a>' : esc(v) + ' <small>This is not a safe link.</small>'; };
  const start = webLink(s.start), gaps = srcGaps(s), state = SRC_STATES[s.state], t = today(), soon = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
  const ends = (k, n) => k.ends === 'none' ? 'No end date' : !srcDay(k.ends) ? 'Ends: ' + gap('keys.' + n + '.ends', k.name + ' end date') : k.ends < t ? '<b class="over">Ended ' + srcDay(k.ends) + '</b>' : k.ends <= soon ? '<b class="over">Ends soon, ' + srcDay(k.ends) + '</b>' : 'Ends ' + srcDay(k.ends);
  return '<details class="source" id="source-' + esc(s.id) + '" data-key="source-' + esc(s.id) + '"' + (isOpen('source-' + s.id, true) ? ' open' : '') + '><summary><span class="batch-name">' + esc(s.name) + '</span>' + (state ? '<span class="pill ' + SRC_TONE[s.state] + '">' + state + '</span>' : '<span class="pill">Status to fill in</span>') + '<span class="batch-state">' + (gaps ? plural(gaps, 'field') + ' to fill in' : 'Complete') + '</span>' +
    (start ? '<a class="btn primary" target="_blank" rel="noopener noreferrer" href="' + esc(start) + '" aria-label="Open ' + esc(s.name) + '">Open</a>' : '') + '</summary><div class="source-body"><div class="source-cols"><dl>' +
    line('Start page', out(s.start), 'start') + line('Domain', out(s.domain), 'domain') + line('Login', esc(s.login), 'login') + s.ids.map((x, n) => line(x.label || 'ID', esc(x.value), 'ids.' + n + '.value')).join('') + line('Password manager', out(s.manager, 'Open the saved item'), 'manager') +
    line('Last check', srcDay(s.lastCheck), 'lastCheck') + line('Data loaded', esc(s.loaded), 'loaded') + '</dl><section><h3>Keys</h3>' +
    (s.keys.length ? '<ul class="plain keys">' + s.keys.map((k, n) => '<li><code>' + esc(k.name) + '</code><p class="facts">' + [k.can ? esc(k.can) : 'Can do: ' + gap('keys.' + n + '.can', k.name + ' can do'), k.where ? esc(k.where) : 'Saved in: ' + gap('keys.' + n + '.where', k.name + ' saved in'), ends(k, n)].join('<i></i>') + '</p></li>').join('') + '</ul>' : '<p>' + gap('add-key', 'Keys') + '</p>') + '</section></div>' +
    (s.notes ? '<h3>Notes</h3>' + String(s.notes).split(/\n+/).map(p => '<p>' + esc(p) + '</p>').join('') : '') +
    (srcRemove === s.id ? '<div class="call bad" role="alertdialog" aria-label="Remove ' + esc(s.name) + '"><p>Remove <b>' + esc(s.name) + '</b> from this page? Nothing changes in the tool. You can put it back later.</p><div class="acts"><button class="primary" id="src-remove-yes" data-act="src-remove-yes" data-id="' + esc(s.id) + '">Remove</button><button data-act="src-remove-no">Keep it</button></div></div>' :
      '<div class="acts"><button data-act="src-edit" data-id="' + esc(s.id) + '" data-path="name">Edit</button><button data-act="src-remove" data-id="' + esc(s.id) + '">Remove</button>' + (s.updatedAt ? '<small>Changed ' + esc(when(s.updatedAt)) + '</small>' : '') + '</div>') + '</div></details>';
}
function sourceForm() {
  const d = srcEdit.data;
  const err = path => { const p = (srcEdit.shown.has(path) && srcProblem(d, path)) || ''; return '<small class="field-bad" id="' + srcFieldId(path) + '-bad" role="alert">' + esc(p) + '</small>'; };
  const get = path => { const [l, n, k] = path.split('.'); return k ? d[l][n][k] || '' : d[path] || ''; };
  const at = path => ' id="' + srcFieldId(path) + '" data-src="' + path + '" aria-describedby="' + srcFieldId(path) + '-bad" autocomplete="off"';
  const field = (path, label, hint = '', type = 'text', max = 300) => '<div><label>' + label + '<input type="' + type + '"' + at(path) + ' maxlength="' + max + '" placeholder="' + esc(hint) + '" value="' + esc(get(path)) + '"></label>' + err(path) + '</div>';
  return '<form class="source source-form" id="source-form" data-form="source" novalidate><h3>' + (srcEdit.isNew ? 'Add a source' : 'Edit ' + esc(srcEdit.was.name)) + '</h3><p class="call">Do not type a password, a key value, a token, a client secret or a recovery code here.</p><div class="form-grid">' +
    field('name', 'Tool', 'For example Zendesk', 'text', 80) + '<div><label>Status<select' + at('state') + '><option value="">To fill in</option>' + Object.entries(SRC_STATES).map(([k, v]) => '<option value="' + k + '"' + (d.state === k ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></label></div>' +
    field('start', 'Start page', 'https://', 'text', 2000) + field('domain', 'Domain', 'example.com') + field('login', 'Login email or username') + field('manager', 'Password manager link', 'https://', 'text', 2000) + field('lastCheck', 'Last check', '', 'date') + field('loaded', 'Data loaded', 'For example 48 accounts') + '</div>' +
    '<fieldset><legend>IDs</legend>' + d.ids.map((x, n) => '<div class="form-row two-in">' + field('ids.' + n + '.label', 'What it is', 'Org ID, site, project', 'text', 60) + field('ids.' + n + '.value', 'Value') + '<button type="button" data-act="src-drop" data-list="ids" data-n="' + n + '" aria-label="Remove this ID">Remove</button></div>').join('') + '<button type="button" id="src-add-ids" data-act="src-add" data-list="ids">Add an ID</button></fieldset>' +
    '<fieldset><legend>Keys: names only, never the value</legend>' + d.keys.map((k, n) => '<div class="form-row">' + field('keys.' + n + '.name', 'Key name', '', 'text', 120) + field('keys.' + n + '.can', 'What it can do', 'Read, write') + field('keys.' + n + '.where', 'Where it is saved') +
      '<div><label>End date<input type="date"' + at('keys.' + n + '.ends') + ' value="' + esc(k.ends === 'none' ? '' : k.ends || '') + '"' + (k.ends === 'none' ? ' disabled' : '') + '></label><label class="tick"><input type="checkbox" id="src-none-' + n + '" data-none="' + n + '"' + (k.ends === 'none' ? ' checked' : '') + '> No end date</label></div><button type="button" data-act="src-drop" data-list="keys" data-n="' + n + '" aria-label="Remove this key">Remove</button></div>').join('') + '<button type="button" id="src-add-keys" data-act="src-add" data-list="keys">Add a key</button></fieldset>' +
    '<label>Notes<textarea' + at('notes') + ' rows="3" maxlength="4000">' + esc(d.notes || '') + '</textarea></label>' + err('notes') + '<div class="acts"><button class="primary">Save</button><button type="button" data-act="src-cancel">Cancel</button></div></form>';
}
function sourcesPage() {
  const all = srcAll(), on = all.filter(s => !s.removed), gone = all.filter(s => s.removed);
  return '<div class="wrap page"><div class="head"><h2>' + S.sourcesLabel + '</h2>' + (srcEdit?.isNew ? '' : '<button data-act="src-new">Add source</button>') + '</div>' +
    '<p class="call"><b>No secrets on this page.</b> Keep passwords, key values, tokens, client secrets and recovery codes in your password manager. Save only the link to the item here. The page stops text that looks like a secret, but it cannot find every one.</p>' +
    (srcEdit?.isNew ? sourceForm() : '') + (on.length ? on.map(sourceCard).join('') : srcEdit ? '' : '<p>No data source yet. Use Add source to make the first card.</p>') +
    (gone.length ? fold('sources-gone', false, 'Removed (' + gone.length + ')', '<ul class="plain">' + gone.map(s => '<li>' + esc(s.name) + ' <button class="small" data-act="src-back" data-id="' + esc(s.id) + '">Put back</button></li>').join('') + '</ul>', 'group') : '') + '</div>';
}
function srcOpen(id, path) {
  if (srcEdit) { toast('Save or cancel the open form first.'); $('#source-form')?.scrollIntoView({block: 'start'}); return; }
  const s = id ? srcById(id) : {name: '', ids: [], keys: []}, copyOf = () => ({...Object.fromEntries(SRC_TEXT.map(k => [k, String(s[k] ?? '')])), ids: s.ids.map(x => ({...x})), keys: s.keys.map(x => ({...x}))});
  srcEdit = {id, isNew: !id, was: copyOf(), data: copyOf(), shown: new Set()}; srcRemove = null;
  if (path === 'add-key') { srcEdit.data.keys.push({name: '', can: '', where: '', ends: ''}); path = 'keys.0.name'; }
  draw(); $('#source-form').scrollIntoView({block: 'start'}); document.getElementById(srcFieldId(path || 'name'))?.focus();
}
function srcCheck(path) { srcEdit.shown.add(path); const el = document.getElementById(srcFieldId(path) + '-bad'), p = srcProblem(srcEdit.data, path); if (el) el.textContent = p; return p; }
/* A new error line moves the buttons, so during a click it waits until the click is done. */
function srcLater(path) {
  const run = () => { if (srcEdit && document.getElementById(srcFieldId(path))) srcCheck(path); };
  if (document.querySelector('button:active, label:active')) addEventListener('pointerup', () => setTimeout(run), {once: true}); else run();
}
function srcSave() {
  const {id, isNew, was, data} = srcEdit, bad = srcPaths(data).filter(srcCheck);
  if (bad.length) { document.getElementById(srcFieldId(bad[0]))?.focus(); toast('Not saved. ' + plural(bad.length, 'field') + ' to correct.'); return; }
  const tidy = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])), next = {...tidy(data), ids: data.ids.map(tidy).filter(x => x.label || x.value), keys: data.keys.map(tidy).filter(x => x.name)};
  for (const k of ['start', 'manager']) if (next[k]) next[k] = webLink(next[k]);
  if (next.domain) next.domain = hostOf(next.domain);
  if (srcAll().some(s => s.id !== id && !s.removed && s.name.toLowerCase() === next.name.toLowerCase())) { toast('Not saved. A source with this name is already here.'); return; }
  const changed = Object.keys(next).filter(k => JSON.stringify(next[k]) !== JSON.stringify(was[k])), known = T.ids('sources');
  if (!isNew && !changed.length) { srcEdit = null; draw(); return toast('Nothing changed.'); }
  let at = id;
  if (isNew) { const base = next.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'source'; at = base; for (let n = 2; known.includes(at); n++) at = base + '-' + n; }
  const order = Math.max(0, ...srcAll().map(s => s.order || 0)) + 1;
  srcEdit = null;
  if (!T.commit('sources/' + at, d => { for (const k of changed) d[k] = JSON.parse(JSON.stringify(next[k])); if (isNew) d.order ??= order; d.updatedAt = now(); })) { srcEdit = {id, isNew, was, data, shown: new Set()}; draw(); return toast('Not saved. Reload the page and try again.'); }
  ui.open['source-' + at] = true; remember(); draw(); document.getElementById('source-' + at)?.scrollIntoView({block: 'nearest'}); toast(next.name + ' is saved.');
}
/* What a page reload may keep: the open form, without a field that looks like a secret. */
function srcKeep(srcEdit) {
  if (!srcEdit) return null;
  const data = JSON.parse(JSON.stringify(srcEdit.data));
  for (const path of srcPaths(data)) { const [l, n, k] = path.split('.'); if (secretIn(k ? data[l][n][k] : data[path]) || (k === 'value' && srcProblem(data, path))) { if (k) data[l][n][k] = ''; else data[path] = ''; } }
  return {id: srcEdit.id, isNew: srcEdit.isNew, was: srcEdit.was, data};
}

/* ---------- the card ---------- */
const TABS = {summary: 'Summary', build: 'Build', plan: 'Plan', notes: 'Notes'};
function whatToCheck(i) {
  const own = i.evidence.match(/To check:\s*([^\n]+)/i)?.[1], plan = i.fields['How to check it'];
  return (own ? '<p><b>' + linked(own[0].toUpperCase() + own.slice(1)) + '</b></p>' : '') + (plan ? lines(plan) : own ? '' : '<p>Compare the change with the plan.</p>');
}
/* A release that waits for a check: the short box on top, everything else folded under it. progress/{id}.check = {new, where, first, do: [], see} or {none} */
const lookOf = i => i.status === CHECK && i.check && typeof i.check === 'object' && (i.check.none || i.check.see) ? i.check : null;
function lookBox(i, c) {
  const steps = Array.isArray(c.do) ? c.do : [];
  const path = c.where ? String(c.where).split(' > ').map(esc).join(' <span class="path-chevron" aria-hidden="true"></span> ') : '';
  return '<section class="look"><h3>What to look for' + (c.new ? ' <span class="pill">New</span>' : '') + '</h3>' + (c.none ? '<p><b>Nothing to do. You can accept it.</b></p><p>' + linked(c.none) + '</p>' :
    (path ? '<p class="path">' + path + '</p>' : '') + (c.first ? '<p class="soft">' + linked(c.first) + '</p>' : '') + (steps.length > 1 ? '<ol>' + steps.map(s => '<li>' + linked(s) + '</li>').join('') + '</ol>' : steps.map(s => '<p>' + linked(s) + '</p>').join(''))) + '</section>' +
    (c.none ? '' : '<section class="see"><h3>You should see</h3><p>' + linked(c.see) + '</p></section>');
}
function summaryTab(i) {
  const c = lookOf(i);
  return c ? lookBox(i, c) + fold('look-more-' + i.id, false, 'Proof and details', '<p class="goal">' + linked(goalOf(i)) + '</p>' + summaryRest(i), 'look-more') : summaryRest(i);
}
function summaryRest(i) {
  const q = M.open.filter(x => x.release === i.id), b = inBatch(i), waits = waitWords(i.waits), un = unlockWords(i);
  return (q.length ? '<p class="call">' + AI + ' asks: <a href="' + href('questions') + '">' + esc(q.map(x => (x.num || x.id) + ' ' + (x.title || '')).join(', ')) + '</a></p>' : '') +
    '<h3>What to check</h3>' + whatToCheck(i) + '<h3>Proof</h3>' + (prOf(i).length ? '<p>' + prLinks(i) + '</p>' : '') + githubState(i) + (i.evidence ? lines(i.evidence) : prOf(i).length ? '' : '<p>None yet. ' + AI + ' adds the PR, the test counts and what it checked.</p>') +
    (waits || un ? '<h3>Order</h3>' : '') + (waits ? '<p>' + waits + '.</p>' : '') + (un ? '<p>' + un + '.</p>' : '') +
    '<p class="soft">' + [b ? '<button class="link" data-act="show-batch" data-i="' + b.index + '">' + esc(b.name) + '</button>' : 'Not in a batch', 'Size ' + i.size, esc(i.gate), i.closedOut?.at ? 'Accepted ' + esc(when(i.closedOut.at)) : ''].filter(Boolean).join('<i></i>') + '</p>';
}
function githubState(i) {
  const rows = Object.entries(i.github || {}).filter(([k, v]) => v?.state && i.links.includes(k));
  return rows.length ? '<ul class="plain soft">' + rows.map(([k, v]) => '<li>' + esc(k.replace('pr:', 'PR ').replace('issue:', 'Issue ')) + ': ' + esc(v.state) + (v.title ? ', ' + esc(v.title) : '') + '. Seen ' + esc(day(v.checked)) + '</li>').join('') + '</ul>' : '';
}
const savedBuilder = i => M.settings.builders?.[i.id];
function builderOf(i) { const b = savedBuilder(i); const now = PROMPTS.oldKeys[b] || b; return PROMPTS.names[now] ? now : i.status === 'Done' ? '' : PROMPTS.lead || 'claude'; }
const stepsOf = i => T.get('steps/' + i.id) || {};
const touched = v => v && (v.checked || v.sentAt || v.copiedAt);
function promptCtx(i) {
  const steps = stepsOf(i);
  return {prs: i.dependencies.flatMap(d => prOf(M.by[d])).filter(l => l.kind === 'pr').map(l => l.n), pr: prOf(i).find(l => l.kind === 'pr')?.n || null, branch: PROMPTS.oldBranch(i, savedBuilder(i), ['prepare', 'build', 'finish'].some(k => touched(steps[k])))};
}
const OLD_STEPS = {prepare: 'Check before you start', start: 'Start', build: 'Build', verify: 'Verify', finish: 'Finish', release: 'Review', merge: 'Merge', rebuild: 'Rebuild after merge', 'live-verified': 'Live verified', session: 'Session', request: 'Request sent'};
function oldSteps(i, current) {
  const sets = [[i.id, ''], ...Object.entries(S.sessionSteps || {}).filter(([, ids]) => ids.includes(i.id)).map(([id, ids]) => [id, ' (session ' + ids.join(' and ') + ')'])];
  const rows = sets.flatMap(([id, tail]) => Object.entries(T.get('steps/' + id) || {}).filter(([k, v]) => touched(v) && !current.has(k)).map(([k, v]) => '<li>' + (v.checked ? '✓ ' : '') + esc((OLD_STEPS[k] || PROMPTS.oldSteps[k] || k.replace(/^.*_p(\d+)$/, (m, n) => 'Part ' + (Number(n) + 1))) + tail) + (v.copiedAt ? '<small> Copied ' + esc(when(v.copiedAt)) + '</small>' : '') + (v.sentAt ? '<small> Sent ' + esc(when(v.sentAt)) + '</small>' : '') + (v.prompt && v.copiedAt ? fold('old-' + id + k, false, 'Prompt text', '<pre>' + esc(v.prompt) + '</pre>') : '') + '</li>'));
  return rows.length ? fold('old-steps-' + i.id, false, 'Earlier steps (' + rows.length + ')', '<ul class="plain">' + rows.join('') + '</ul>') : '';
}
function buildTab(i) {
  const b = builderOf(i), own = PROMPTS.own(b), graded = S.grades?.builder === b ? esc(S.grades.name) : '', fit = freeOf(i), risk = PROMPTS.risk(i), ctx = promptCtx(i), saved = stepsOf(i);
  const many = Object.keys(PROMPTS.names).length > 1, picker = !many ? '' : (S.root ? '' : '<p class="builders-help"><b>Ready-made prompts.</b> Who builds it? Each tool has its own prompts. The page writes them from this card, so you only copy and paste.</p>') + '<div class="builders" role="group" aria-label="Who builds this release">' + Object.entries(PROMPTS.names).map(([k, n]) => '<button data-act="builder" data-b="' + k + '" data-id="' + esc(i.id) + '" aria-pressed="' + (b === k) + '">' + n + '</button>').join('') + '</div>';
  if (i.status === 'Done') return '<p>' + (b ? PROMPTS.names[b] + ' built this release.' : 'This release is done. No builder is recorded.') + '</p>' + oldSteps(i, new Set());
  const steps = PROMPTS.steps(i, b, ctx), not = PROMPTS.notReady(i, b, ctx), next = steps.find(s => !saved[s.id]?.checked)?.id;
  const warn = (!graded ? '' : fit.grade === 'no' ? '<p class="call bad"><b>Not for ' + graded + '.</b> ' + esc(fit.why) + ' Use ' + AI + ' or Codex.</p>' : fit.grade === 'part' ? '<p class="call"><b>Only a part is for ' + graded + '.</b> ' + esc(fit.parts) + ' Ask ' + AI + ' to put it on its own card first.</p>' :
      fit.grade === 'none' ? '<p class="call bad"><b>Not graded for ' + graded + '.</b> ' + (risk.length ? esc(joinWords(risk).replace(/^./, c => c.toUpperCase())) + '. ' : '') + 'Ask ' + AI + ' to grade it first.</p>' : '') + (not ? '<p class="call bad">' + esc(not) + '</p>' : '') +
    (i.waits.length ? '<p class="call">' + waitWords(i.waits) + '. Build it after that.</p>' : '');
  const approve = PROMPTS.approval?.builder === b ? approvalOf(i) : '';
  const setup = own ? fold('setup-' + b, !Object.values(saved).some(touched), 'Set up the clean folder (one time)', '<p>' + PROMPTS.setupNote(b) + '</p>' + code('setup-1', PROMPTS.setup(b)) + '<p>Then open ' + PROMPTS.openWith(b) + ' in that folder:</p>' + code('setup-2', PROMPTS.open(b)) + PROMPTS.setupMore(b)) : '';
  return picker + warn + approve + promptHelp(i, b, many) + setup + '<ol class="steps">' + steps.map(s => stepRow(i, s, saved[s.id] || {}, s.id === next, !!not && s.id !== 'release')).join('') + '</ol>' +
    (own ? fold('helpers', false, 'Helper prompts, when it goes wrong', '<ul class="plain helpers">' + PROMPTS.helpers(i, b, ctx).map(h => '<li><span>' + esc(h.label) + '</span><button data-act="copy-helper" data-id="' + esc(i.id) + '" data-h="' + h.id + '">Copy</button>' + fold(h.id, false, 'Read', '<pre>' + esc(h.text) + '</pre>') + '</li>').join('') + '</ul>') : '') + oldSteps(i, new Set(steps.map(s => s.id)));
}
const code = (id, text) => '<div class="code-line"><code id="' + id + '">' + esc(text) + '</code><button data-act="copy-code" data-from="' + id + '">Copy</button></div>';
function stepRow(i, s, v, next, blocked) {
  return '<li class="step' + (next ? ' next' : '') + (v.checked ? ' done' : '') + '"><div class="step-top"><div><b>' + esc(s.label) + '</b>' + (s.hint ? '<p>' + esc(s.hint) + '</p>' : '') + (v.copiedAt ? '<small>Copied ' + esc(when(v.copiedAt)) + '</small>' : '') + '</div>' +
    '<button' + (next ? ' class="primary"' : '') + ' data-act="copy-step" data-id="' + esc(i.id) + '" data-s="' + esc(s.id) + '"' + (blocked ? ' disabled' : '') + '>Copy prompt</button></div>' + (next ? '<p class="soft">' + esc(s.to) + '</p>' : '') +
    '<div class="step-foot"><label><input type="checkbox" data-step="' + esc(s.id) + '" data-id="' + esc(i.id) + '"' + (v.checked ? ' checked' : '') + '> Passed</label>' + fold('text-' + s.id, false, 'Read the prompt', '<pre>' + esc(s.text) + '</pre>') + '</div></li>';
}
function approvalOf(i) {
  const a = M.settings.approvals?.[i.id], name = PROMPTS.approval.name;
  return a?.approved ? '<p class="call">Approved for ' + name + ' ' + esc(when(a.at)) + (a.startedAt ? '. ' + name + ' started ' + esc(when(a.startedAt)) : '') + '. ' + (a.startedAt ? '' : '<button class="small" data-act="approval-undo" data-id="' + esc(i.id) + '">Undo</button>') + '</p>' : '<p class="call">' + name + ' starts only after you approve. <button class="small" data-act="approval-give" data-id="' + esc(i.id) + '">Approve for ' + name + '</button></p>';
}
function planTab(i) {
  const skip = new Set(['Fix', 'How to check it', 'Category', 'Size', 'Build order', 'Order priority', 'Order Priority', 'Status', 'Batch', 'Batch result', 'Touches', 'Build task', 'Goal', 'Parts']), parts = PROMPTS.parts(i);
  const first = ['Issue', 'Problem', 'Settled', 'Decided', 'Details', 'Files', 'Tests'], rest = Object.entries(i.fields).filter(([k, v]) => !skip.has(k) && String(v).trim()).sort((a, b) => (first.indexOf(a[0]) + 1 || 99) - (first.indexOf(b[0]) + 1 || 99));
  const b = inBatch(i), list = ids => ids.length ? '<ul class="plain">' + ids.map(id => '<li>' + link(id, show(id) + ' ' + M.by[id].name) + ' ' + pill(M.by[id].status) + '</li>').join('') + '</ul>' : '<p>None.</p>';
  const at = b ? b.ids.indexOf(i.id) : -1;
  return (S.root ? '' : '<div class="acts plan-edit"><button data-act="rel-edit" data-id="' + esc(i.id) + '">Edit this release</button></div>') + (i.fields['Build task'] || i.fields.Parts ? '<h3>Parts</h3><ol>' + parts.map(p => '<li>' + linked(p) + '</li>').join('') + '</ol>' : '') + rest.map(([k, v]) => '<h3>' + esc(k === 'Issue' ? 'Problem today' : k === 'Settled' ? 'Decided' : k) + '</h3>' + lines(String(v))).join('') +
    '<h3>Needs first</h3>' + list(i.dependencies) + '<h3>Unlocks</h3>' + list(i.unlocks) +
    (i.status === 'Done' ? '' : '<h3>Batch</h3><form class="inline" data-form="move" data-id="' + esc(i.id) + '"><select id="move-to" aria-label="Batch">' + (b ? '' : '<option value="">Choose a batch</option>') + M.batches.filter(x => !x.finished).map(x => '<option value="' + esc(x.name) + '"' + (x === b ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + (b ? '<option value="-">No batch</option>' : '') + '</select><button>Move</button>' + (at > 0 ? '<button type="button" data-act="move-up" data-id="' + esc(i.id) + '">Move up</button>' : '') + '</form>') +
    '<p class="soft">' + [i.owner ? 'Owner: ' + esc(i.owner) : '', i.touches ? 'Touches: ' + esc(i.touches) : '', i.areas ? 'Areas: ' + esc(i.areas) : '', esc(i.category), i.phase ? 'Phase ' + esc(i.phase) : ''].filter(Boolean).join('<br>') + '</p>';
}
function notesTab(i) {
  return '<form data-form="note" data-id="' + esc(i.id) + '"><label>Add a note<textarea id="note-' + esc(i.id) + '" rows="3" maxlength="2000"></textarea></label><button class="primary">Add note</button></form><h3>Notes</h3>' + (i.notes ? '<div class="notes">' + i.notes.split(/\n+/).filter(Boolean).reverse().map(n => '<p>' + linked(n) + '</p>').join('') + '</div>' : '<p>No notes yet.</p>') +
    fold('edit-card', false, 'Edit this card', '<form class="edit" data-form="edit" data-id="' + esc(i.id) + '"><label>Status<select id="edit-status">' + STATUSES.map(s => '<option' + (s === i.status ? ' selected' : '') + '>' + s + '</option>').join('') + '</select></label><label class="tick"><input type="checkbox" id="edit-urgent"' + (i.urgent ? ' checked' : '') + '> Urgent. It goes to the front of Build next.</label><label>PR and issue numbers, for example ' + (S.prExample || 'pr:12') + '<input id="edit-links" value="' + esc(i.links.join(', ')) + '"></label><label>Proof<textarea id="edit-evidence" rows="5">' + esc(i.evidence) + '</textarea></label><label>All notes<textarea id="edit-notes" rows="6">' + esc(i.notes) + '</textarea></label><button>Save card</button></form>');
}
function mainAction(i) {
  if (sendBack) return '<form class="back" data-form="send-back" data-id="' + esc(i.id) + '"><label>What must change?<textarea id="back-' + esc(i.id) + '" rows="3" maxlength="2000" required></textarea></label><div class="acts"><button class="primary">Send back</button><button type="button" data-act="cancel-back">Cancel</button></div></form>';
  const b = (act, label, cls = '') => '<button class="' + cls + '" data-act="' + act + '" data-id="' + esc(i.id) + '">' + label + '</button>';
  if (i.status === CHECK) return '<div class="acts">' + b('accept', 'Accept', 'primary') + b('ask-back', 'Send back') + '</div>';
  if (i.status === BUILT) return '<div class="acts">' + b('can-test', 'I can test it now', 'primary') + '</div>';
  if (i.status === 'Done') return '<div class="acts">' + b('reopen', 'Open again') + '</div>';
  if (i.status === 'On hold') return '<div class="acts">' + b('unhold', 'Take off hold', 'primary') + '</div>';
  if (i.waits.length && i.status === 'Not started') { const w = i.waits.find(id => M.by[id].status === CHECK) || i.waits[0]; return '<div class="acts"><button class="primary" data-card="' + esc(w) + '">' + (M.by[w].status === CHECK ? 'Check ' : 'Open ') + esc(show(w)) + ' first</button></div>'; }
  return tab === 'build' ? '' : '<div class="acts">' + b('to-build', 'Open the build prompts', 'primary') + '</div>';
}
/* The status in the card head is a menu, so he can change it from every tab. */
const statusMenu = i => '<details class="menu pick status-menu" data-key="set-' + esc(i.id) + '" data-pop' + (isOpen('set-' + i.id) ? ' open' : '') + '><summary id="set-status" class="pill ' + TONE[i.status] + '" title="Change the status">' + statusLabel(i.status) + '</summary><div class="menu-box">' + STATUSES.map(s => '<button data-act="set-status" data-id="' + esc(i.id) + '" data-to="' + s + '"' + (s === i.status ? ' aria-current="true"' : '') + '>' + statusLabel(s) + '</button>').join('') + '</div></details>';
function cardPosition(i) {
  const checking = queue?.includes(i.id);
  const ids = checking ? queue : inBatch(i)?.ids;
  if (!ids?.length) return null;
  const at = ids.indexOf(i.id);
  const eligible = id => !checking || M.by[id]?.status === CHECK;
  return {
    checking, label: (checking ? 'Check ' : '') + (at + 1) + ' of ' + ids.length,
    back: ids.slice(0, at).reverse().find(eligible),
    forward: ids.slice(at + 1).find(eligible)
  };
}
const closeButton = '<button class="close" data-act="close" aria-label="Close the card">×</button>';
function cardArrows(pos) {
  const arrow = (direction, id) => {
    const i = M.by[id], label = direction === 'back' ? 'Previous release' : 'Next release';
    return '<button id="card-' + direction + '" class="card-arrow" data-act="card-arrow" data-direction="' + direction + '" aria-label="' +
      esc(label + (i ? ': ' + show(i.id) + ' ' + i.name : '')) + '"' + (i ? '' : ' disabled') +
      '><span class="card-chevron" aria-hidden="true"></span>' +
      (i ? '<span><b>' + esc(show(i.id)) + '</b><small>' + esc(i.name) + '</small></span>' : '') + '</button>';
  };
  return '<div class="card-nav">' + arrow('back', pos.back) + '<span class="card-position' +
    (pos.checking ? ' queue pill check' : '') + '">' + pos.label + '</span>' + arrow('forward', pos.forward) + '</div>';
}
function drawPanel(keep) {
  const el = $('#panel'), i = card && M.by[card];
  if (!i) { if (batchPanel !== null && page === 'batches' && drawBatchPanel(el)) return; el.hidden = true; el.innerHTML = ''; document.body.classList.remove('has-panel'); return; }
  const top = keep ? el.querySelector('.panel-body')?.scrollTop || 0 : 0;
  const pos = cardPosition(i), body = {summary: summaryTab, build: buildTab, plan: planTab, notes: notesTab}[tab](i);
  const rename = fold('release-name-' + i.id, false, 'Change the name', '<form class="inline" data-form="release-name" data-id="' + esc(i.id) + '"><input id="release-name" maxlength="140" aria-label="Release name" value="' + esc(i.name) + '"><button id="save-release-name">Save name</button></form>');
  el.hidden = false; document.body.classList.add('has-panel');
  el.innerHTML = '<div class="panel-top">' + (pos ? '<div class="card-heading">' + cardArrows(pos) : '') +
    '<div class="panel-title"><div><h2 id="panel-title" tabindex="-1"><span class="code">' + esc(show(i.id)) + '</span> ' + esc(i.name) + '</h2>' + (i.name === i.title ? '' : '<p class="soft">' + esc(i.title) + '</p>') +
    '</div>' + (pos ? '</div>' + closeButton : closeButton) + '</div><div class="panel-controls"><div class="state">' + statusMenu(i) + tagMenu(i) + (i.urgent ? ' <b>Urgent</b>' : '') + (S.grades && isOpenWork(i) ? ' ' + freePill(freeOf(i).grade, true) : '') + '</div>' +
    '<div class="card-tabs" role="tablist">' + Object.entries(TABS).map(([k, n]) => '<button role="tab" aria-selected="' + (tab === k) + '" data-act="tab" data-tab="' + k + '">' + n + '</button>').join('') + '</div></div></div><div class="panel-body">' + ((tab === 'summary' && !lookOf(i)) || tab === 'plan' ? '<p class="goal">' + linked(goalOf(i)) + '</p>' + (S.grades && isOpenWork(i) ? '<p class="free-why">' + freeWhy(i) + '</p>' : '') : '') + body + rename + '</div><div class="panel-foot">' + mainAction(i) + '</div>';
  placePanelControls(el, fullScreenPanel.matches);
  el.querySelector('.panel-body').scrollTop = top;
}
function legend() {
  const words = {'Not started': 'It can start when the releases it needs are done.', Building: 'Work is going on now.', [CHECK]: AI + ' finished it and added the proof. You accept it or send it back.', [BUILT]: 'The work is finished, but something it needs for the test is missing. The notes say what.', Done: 'You accepted it.', 'On hold': 'Paused, or an idea for later.'};
  const codes = S.codes || {};
  return '<section class="wrap legend"><div class="head"><h2>What the words mean</h2><button data-act="legend">Close</button></div><div class="two"><dl>' + STATUSES.map(s => '<div><dt>' + pill(s) + '</dt><dd>' + words[s] + '</dd></div>').join('') + '<div><dt>Required</dt><dd>' + S.words.required + '</dd></div><div><dt>Later</dt><dd>' + S.words.later + '</dd></div>' + Object.entries(!S.grades ? {} : {yes: 'Low risk. ' + S.grades.name + ' can build all of it in small tasks. ' + AI + ' reviews it.', part: S.grades.name + ' can build only the part that the card names.', no: 'Use ' + AI + ' or Codex.'}).map(([k, v]) => '<div><dt>' + freePill(k) + '</dt><dd>' + v + '</dd></div>').join('') + '</dl><dl>' + Object.entries(codes).map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>').join('') + '</dl></div></section>';
}

/* ---------- draw ---------- */
let drawn = false;
/* ---------- audit ---------- */
/* One saved document for each finding: audit/{id} = {order, rate: must|later|drop, area, kind: fix|simplify|add, size, title, found, effect, fix, proof,
   relation: new|batch|cleanup, cards: [ids of the cards that hold this work already], and what the owner decides: decision: build|later|no, decidedAt, note, card, removedAt}.
   removedAt = the owner removed it from this list. That counts only while its card is in a batch or Done, so work that leaves its batch shows here again.
   card = the card that this page made for the finding. A finding in a batch shows the batch of its card, so a move on the Batches page shows here too.
   meta/audit = {at, version, tested: [text], releases: [{id, result: ok|tests|you|problem, note, findings}]}. */
const AU_RATE = {must: 'Must fix now', later: 'Later', drop: 'Can skip'};
const AU_KIND = {fix: 'Fix', simplify: 'Simplify', add: 'Add'};
const AU_VIEWS = {open: 'To decide', build: 'I want to build', batch: 'In a batch', later: 'Later', no: 'Not needed', removed: 'Removed', all: 'All'};
const AU_CHECK = {problem: ['Has a problem', 'check'], ok: ['It works', 'done'], tests: ['Only tests prove it', ''], you: ['Needs your live check', 'build']};
let auSel = new Set();
const auList = listOf;
const auWord = k => k === 'ok' && S.auditCheck || AU_CHECK[k]?.[0] || '';
const auCards = f => (f.card ? [f.card] : f.relation === 'new' ? [] : auList(f.cards)).filter(id => M.by[id]);
function auState(f) {
  const cards = auCards(f).map(id => M.by[id]);
  if (cards.length && cards.every(i => i.status === 'Done')) return 'done';
  if (cards.some(inBatch)) return 'batch';
  return ['build', 'later', 'no'].includes(f.decision) ? f.decision : 'open';
}
const auById = id => { const f = T.get('audit/' + id); return f?.title ? {...f, id, state: auState({...f})} : null; };
const auGone = f => !!f.removedAt && ['batch', 'done', 'no'].includes(f.state);
const auAll = () => T.ids('audit').map(auById).filter(Boolean).sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
/* A build can name its own headings for this tab in auditGroups. Without them the headings are the ratings. */
const auGroups = () => auList(S.auditGroups);
const auGroup = f => f.group || f.area;
const auFold = name => 'audit-group-' + name;
const auView = () => ({view: 'open', rate: '', area: '', kind: '', ...(ui.audit || {})});
const auTargets = () => M.batches.filter(b => !b.begun && !b.finished);
const auWhere = f => { const b = [...new Set(auCards(f).map(id => inBatch(M.by[id])).filter(Boolean))]; return b.map(x => '<button class="link" data-act="show-batch" data-i="' + x.index + '">' + esc(shortBatch(x.name)) + '</button>').join(', '); };
function auRow(f) {
  const line = (k, v) => v ? '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>' : '', id = esc(f.id), related = auList(f.cards).filter(c => M.by[c] && c !== f.card);
  const place = f.state === 'batch' ? 'In ' + auWhere(f) : f.state === 'done' ? 'Done' : f.state === 'open' ? '' : AU_VIEWS[f.state];
  const btn = (act, text, cls = '') => '<button class="' + cls + '" data-act="' + act + '" data-id="' + id + '">' + text + '</button>';
  const decide = (to, text) => '<button data-act="audit-decide" data-id="' + id + '" data-to="' + to + '" aria-pressed="' + (f.state === to) + '">' + text + '</button>';
  const made = f.card && M.by[f.card], gone = auGone(f);
  return '<li class="au" id="audit-' + id + '"><label class="au-tick"><input type="checkbox" id="au-pick-' + id + '" data-audit="' + id + '" aria-label="Select ' + esc(f.title) + '"' + (auSel.has(f.id) ? ' checked' : '') + (gone ? ' disabled' : '') + '></label>' +
    '<details data-key="audit-' + id + '"' + (isOpen('audit-' + f.id) ? ' open' : '') + '><summary><b>' + mark(f.title) + '</b><span class="facts">' + [esc(f.id), auGroups().length ? AU_RATE[f.rate] : esc(f.area), AU_KIND[f.kind] || '', 'Size ' + esc(f.size)].filter(Boolean).join('<i></i>') + '</span></summary><dl>' +
      line('What I found', mark(f.found)) + line('What it can do', mark(f.effect)) + line('My advice', mark(f.fix)) + line('Proof', mark(f.proof)) +
      line('In your plan', f.relation === 'cleanup' ? 'On the Cleanup list: ' + idList(related) : f.relation === 'batch' ? 'Has a card: ' + idList(related) : made ? 'New. Its card: ' + link(f.card) : related.length ? 'New. It is about ' + idList(related) : 'New. It has no card yet.') + '</dl>' +
      '<label class="au-note">Your note<textarea id="au-note-' + id + '" rows="2" maxlength="2000">' + esc(f.note || '') + '</textarea></label><div class="acts">' + (f.state === 'done' || gone ? '' : (f.state === 'batch' ? '' : decide('build', 'I want to build') + decide('later', 'Later') + decide('no', 'Not needed')) +
      btn('audit-move', f.state === 'batch' ? 'Move to another batch' : 'Move to a batch') + (f.state === 'batch' && made ? btn('audit-out', 'Take out of the batch') : '')) +
      (gone ? btn('audit-back', 'Put back in the list') : ['batch', 'done'].includes(f.state) ? btn('audit-remove', 'Remove from this list') : '') + btn('audit-note', 'Save note') + '</div></details>' +
    '<span class="row-end">' + (place ? '<small>' + place + '</small>' : '') + '</span></li>';
}
function auBar() {
  for (const id of [...auSel]) { const f = auById(id); if (!f || auGone(f)) auSel.delete(id); }
  if (!auSel.size) return '';
  const picked = [...auSel].map(auById), movable = picked.some(f => f.state !== 'done'), placed = picked.filter(f => ['batch', 'done', 'no'].includes(f.state)).length, fresh = picked.filter(f => !auCards(f).length).length, to = drafts['au-to'] ?? '+', targets = auTargets();
  const decide = (act, text) => picked.some(f => !['batch', 'done'].includes(f.state)) ? '<button type="button" data-act="audit-decide" data-to="' + act + '">' + text + '</button>' : '';
  return '<form class="au-bar" data-form="audit-move"><div class="wrap"><b role="status">' + plural(picked.length, 'finding') + ' selected</b>' + decide('build', 'I want to build') + decide('later', 'Later') + decide('no', 'Not needed') +
    (placed ? '<button type="button" data-act="audit-remove">Remove ' + (placed === picked.length ? '' : placed + ' ') + 'from this list</button>' : '') + '<span class="gap"></span>' + (movable ? '' +
    '<select id="au-to" aria-label="Move to this batch"><option value="+">New batch</option>' + targets.map(b => '<option value="' + esc(b.name) + '"' + (to === b.name ? ' selected' : '') + '>' + esc(b.name) + '</option>').join('') + '</select>' +
    (to === '+' || !targets.some(b => b.name === to) ? '<input id="au-name" maxlength="80" aria-label="Name of the new batch" value="' + esc(S.auditBatch || nextBatchName() + ' · Fixes') + '">' : '') +
    (fresh > 1 ? '<label class="tick"><input type="checkbox" id="au-one"> Make one card</label>' : '') + '<button class="primary">Move to batch</button>' : '') + '<button type="button" data-act="audit-clear">Clear</button></div></form>';
}
function auReleases(info) {
  const rows = auList(info.releases).filter(r => M.by[r.id]), left = rows.filter(r => M.by[r.id].status === CHECK), order = ['problem', 'you', 'tests', 'ok'];
  if (!left.length) return '';
  const n = k => left.filter(r => r.result === k).length;
  return fold('audit-releases', false, 'Notes for your release checks <small>' + left.length + ' wait for you</small>', '<p class="soft">' + order.filter(n).map(k => auWord(k) + ': ' + n(k)).join(', ') + '. Only you set a release to Done.</p><ul class="rows">' +
    [...left].sort((a, b) => order.indexOf(a.result) - order.indexOf(b.result)).map(r => '<li class="row"><span class="code">' + link(r.id) + '</span><div>' + esc(M.by[r.id].name) + '<p class="facts">' + esc(r.note) + (auList(r.findings).length ? ' See ' + auList(r.findings).map(x => '<button class="link" data-act="audit-show" data-id="' + esc(x) + '">' + esc(x) + '</button>').join(', ') + '.' : '') + '</p></div><span class="row-end"><span class="pill ' + (AU_CHECK[r.result]?.[1] || '') + '">' + auWord(r.result) + '</span></span></li>').join('') + '</ul>', 'group');
}
function auditPage() {
  const all = auAll(), v = auView(), info = T.get('meta/audit') || {};
  if (!all.length) return '<div class="wrap page"><div class="head"><h2>' + S.auditLabel + '</h2>' + addButton('find-new', 'Add a finding', findEdit) + '</div>' + (findEdit ? findForm() : '') + '<p>No findings are saved yet.' + (S.root ? '' : ' Test your build, and add each problem here. Then move it to a batch.') + '</p></div>';
  const fits = f => (!v.rate || f.rate === v.rate) && (!v.area || auGroup(f) === v.area) && (!v.kind || f.kind === v.kind), inView = (f, k) => auGone(f) ? k === 'removed' : k === 'all' || f.state === k || (k === 'batch' && f.state === 'done');
  const list = all.filter(f => fits(f) && inView(f, v.view)), count = k => all.filter(f => fits(f) && inView(f, k)).length;
  const pick = (k, name, options) => '<label class="au-pick">' + name + '<select id="au-f-' + k + '" data-auf="' + k + '"><option value="">All</option>' + options.map(([a, b]) => '<option value="' + esc(a) + '"' + (v[k] === a ? ' selected' : '') + '>' + esc(b) + '</option>').join('') + '</select></label>';
  const grouped = auGroups().length > 0, rates = Object.keys(AU_RATE), found = [...new Set(all.map(auGroup))].filter(Boolean).sort(), groups = grouped ? [...auGroups().filter(g => found.includes(g)), ...found.filter(g => !auGroups().includes(g))] : found;
  const heads = grouped ? groups.map(g => [g, '', list.filter(f => auGroup(f) === g).sort((a, b) => rates.indexOf(a.rate) - rates.indexOf(b.rate))]) : rates.map(r => [AU_RATE[r], r, list.filter(f => f.rate === r)]);
  const must = all.filter(f => f.rate === 'must' && !auGone(f)), waits = must.filter(f => f.state === 'open').length;
  return '<div class="wrap page"><div class="head"><h2>' + S.auditLabel + '</h2><p>' + (info.at ? 'Tested ' + esc(day(info.at)) + (info.version ? ', version ' + esc(info.version) : '') : '') + '</p>' + addButton('find-new', 'Add a finding', findEdit) + (list.length ? foldBar() : '') + '</div>' + (findEdit ? findForm() : '') +
    (must.length ? '<p>' + plural(must.length, 'finding') + ' ' + (S.auditGoal || 'that you must fix') + '. ' + (waits ? waits + ' of them ' + (waits === 1 ? 'waits' : 'wait') + ' for your decision.' : 'Each one has a decision.') + '</p>' : '') +
    (auList(info.tested).length ? fold('audit-tested', false, 'What was tested', '<ul class="sentences">' + info.tested.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>') : '') + auReleases(info) +
    '<div class="views" role="group" aria-label="Show findings">' + Object.keys(AU_VIEWS).map(k => '<button id="au-v-' + k + '" data-act="audit-view" data-view="' + k + '" aria-pressed="' + (v.view === k) + '">' + AU_VIEWS[k] + ' <small>' + count(k) + '</small></button>').join('') + '</div>' +
    '<div class="filters">' + pick('rate', 'Rating', Object.entries(AU_RATE)) + pick('area', grouped ? 'Group' : 'Area', groups.map(a => [a, a])) + pick('kind', 'Kind', Object.entries(AU_KIND)) + (list.some(f => !auGone(f)) ? '<button data-act="audit-all">Select all ' + list.filter(f => !auGone(f)).length + '</button>' : '') + '</div>' +
    (list.length ? heads.filter(([, , rows]) => rows.length).map(([name, r, rows]) => grouped ? fold(auFold(name), true, '<h3>' + esc(name) + ' <small>' + rows.length + '</small></h3>', '<ul class="rows">' + rows.map(auRow).join('') + '</ul>', 'au-group') : '<section><h3 class="au-head ' + r + '">' + esc(name) + ' <small>' + rows.length + '</small></h3><ul class="rows">' + rows.map(auRow).join('') + '</ul></section>').join('') :
      '<p class="call">' + (v.view === 'open' ? 'Nothing waits for a decision here.' : 'No finding fits this view.') + '</p>') + '</div>' + auBar();
}
function auShow(id) {
  const f = auById(id); if (!f) return; ui.audit = {view: auGone(f) ? 'removed' : 'all'}; ui.open['audit-' + id] = ui.open[auFold(auGroup(f))] = true; remember(); query = $('#search').value = '';
  const go = () => { const el = document.getElementById('audit-' + id); el?.scrollIntoView({block: 'start'}); el?.querySelector('summary').focus({preventScroll: true}); };
  if (page === 'audit' && !card) { draw(); go(); } else { location.hash = hashOf('audit'); setTimeout(go, 60); }
}
function auDecide(ids, to) {
  let n = 0;
  for (const id of ids) { const f = auById(id); if (!f || ['batch', 'done'].includes(f.state)) continue; const next = ids.length === 1 && f.state === to ? '' : to; if (T.commit('audit/' + id, d => { if (next) { d.decision = next; d.decidedAt = now(); } else { delete d.decision; delete d.decidedAt; } })) n++; }
  auSel.clear(); draw(); if (n) toast(plural(n, 'finding') + ': ' + (ids.length === 1 && auById(ids[0]).state === 'open' ? 'back to To decide.' : AU_VIEWS[to] + '.'));
}
/* Removes findings from this list only. The card, its batch and its status stay as they are. */
function auRemove(ids, back) {
  let n = 0;
  for (const id of ids) { const f = auById(id); if (!f || (back ? !f.removedAt : auGone(f) || !['batch', 'done', 'no'].includes(f.state))) continue; if (T.commit('audit/' + id, d => { if (back) delete d.removedAt; else d.removedAt = now(); })) n++; }
  auSel.clear(); draw(); if (n) toast(plural(n, 'finding') + (back ? ' put back in the list.' : ' removed from this list. A card in a batch stays there. You find ' + (n === 1 ? 'it' : 'them') + ' under Removed.'));
}
const auPlace = (list, id, deps) => { let at = 0; list.forEach((x, k) => { if (deps(id).includes(x)) at = k + 1; }); const next = list.findIndex((x, k) => k >= at && deps(x).includes(id)); list.splice(next < 0 ? list.length : next, 0, id); };
/* Moves the selected findings. A finding with a card moves that card. A new finding gets a card first. */
function auMove(to, name, one) {
  const picked = [...auSel].map(auById).filter(f => f && f.state !== 'done').sort((a, b) => (a.order ?? 999) - (b.order ?? 999)), fresh = picked.filter(f => !auCards(f).length);
  if (!picked.length) return;
  const isNew = to === '+' || !auTargets().some(b => b.name === to), target = isNew ? name : to;
  if (!target) return toast('Write a name for the new batch.');
  if (isNew && M.batches.some(b => b.name === target)) return toast('Another batch has that name. Choose it in the list, or write a new name.');
  const makes = one && fresh.length > 1 ? [fresh] : fresh.map(f => [f]), old = [...new Set(picked.flatMap(auCards))].filter(id => M.by[id].status !== 'Done'), late = old.filter(id => M.by[id].status !== 'Not started');
  if (late.length) return toast(joinWords(late.map(show)) + ' ' + (late.length === 1 ? 'is' : 'are') + ' started already, so I can\'t move ' + (late.length === 1 ? 'it' : 'them') + '.');
  const clash = makes.find(g => M.by[g[0].id]); if (clash) return toast('A card with the name ' + clash[0].id + ' exists already.');
  const deps = id => M.by[id]?.dependencies || [], moving = [...old, ...makes.map(g => g[0].id)];
  const change = batches => {
    if (isNew && !batches.some(b => b.name === target)) { let at = 0; batches.forEach((b, k) => { if (M.batches.find(x => x.name === b.name)?.begun) at = k + 1; }); batches.splice(at, 0, {name: target, ids: [], afterBaseline: false}); }
    const box = batches.find(b => b.name === target); if (!box) return false;
    for (const b of batches) b.ids = (b.ids || []).filter(x => !moving.includes(x));
    for (const id of moving) auPlace(box.ids, id, deps);
    delete box.plannedAt; return true;
  };
  /* No release comes before something it needs: try the new order on a copy first */
  const trial = JSON.parse(JSON.stringify((T.get('meta/runsheet') || {}).batches || [])); change(trial);
  const flat = trial.flatMap(b => b.ids);
  for (const id of moving) {
    const need = deps(id).find(x => M.by[x].status !== 'Done' && flat.indexOf(x) > flat.indexOf(id)); if (need) return toast(show(id) + ' needs ' + show(need) + ' first. Select ' + show(need) + ' too, or choose a later batch.');
    const user = (M.by[id]?.unlocks || []).find(x => flat.includes(x) && flat.indexOf(x) < flat.indexOf(id)); if (user) return toast(show(user) + ' needs ' + show(id) + ', and it is in an earlier batch. Choose an earlier batch.');
  }
  const text = (g, k) => g.length === 1 ? g[0][k] || '' : g.map((f, n) => (n + 1) + '. ' + f.title + ': ' + (f[k] || '')).join('\n');
  for (const g of makes) {
    const id = g[0].id, notes = g.filter(f => f.note).map(f => f.note).join('\n'), title = g.length === 1 ? g[0].title : g[0].title + ', and ' + plural(g.length - 1, 'more fix', 'more fixes');
    const size = g.length > 3 || g.some(f => f.size === 'L') ? 'L' : g.length > 1 || g[0].size === 'M' ? 'M' : 'S';
    if (!T.commit('plan/' + id, d => { for (const k of Object.keys(d)) delete d[k]; Object.assign(d, {id, title, short: g.length === 1 ? g[0].title : '', category: S.auditCategory?.[g[0].area] || (S.root ? 'Look and help' : Object.keys(S.categories).at(-1)), gate: g.some(f => f.rate === 'must') ? 'Pilot' : 'Future', status: 'Not started', dependencies: [], links: [], size, order: 101.5 + (g[0].order || 0) / 1000, touches: [...new Set(g.map(f => f.area))].join(', '), added: today(), new: true, audit: g.map(f => f.id),
      fields: {[S.root ? 'Issue' : 'Problem']: text(g, 'found') + (g.length === 1 && g[0].effect ? ' ' + g[0].effect : ''), [S.root ? 'Fix' : 'Goal']: text(g, 'fix') || title, 'How to check it': 'Repeat the audit test. ' + text(g, 'proof'), Size: size + '.', [S.root ? 'Settled' : 'Decided']: noteDay() + ', ' + S.owner + ': moved from the ' + S.auditLabel + '.' + (notes ? (S.noteWord || ' Note: ') + notes : '')}}); })) return;
    for (const f of g) T.commit('audit/' + f.id, d => { d.card = id; d.decision = 'build'; d.decidedAt = now(); });
  }
  if (!setRun(d => { const was = d.batches[d.active]?.name; change(d.batches); const at = d.batches.findIndex(b => b.name === was); if (at >= 0) d.active = at; })) return;
  for (const g of makes) setItem(g[0].id, d => { d.review = {state: 'reviewed', at: now()}; });
  for (const id of old) setItem(id, d => addNote(d, 'Moved to ' + target + ' from the ' + S.auditLabel + '.'));
  auSel.clear(); drop('au-to', 'au-name', 'au-one'); ui.open['batch-' + target] = true; remember(); draw();
  toast(plural(picked.length, 'finding') + (makes.length ? ' (' + plural(makes.length, 'new card') + ')' : '') + ' moved to ' + target + '.');
}
/* Takes back a card that this page made. The other findings on the same card come back too. */
function auOut(id) {
  const f = auById(id), cardId = f?.card, i = M.by[cardId]; if (!i) return;
  if (i.status !== 'Not started') return toast(show(cardId) + ' is started already, so it stays in its batch.');
  const same = auAll().filter(x => x.card === cardId);
  if (!setRun(d => { for (const b of d.batches) b.ids = (b.ids || []).filter(x => x !== cardId); })) return;
  for (const x of same) T.commit('audit/' + x.id, d => { delete d.card; delete d.removedAt; });
  T.commit('plan/' + cardId, d => { d.deleted = true; }); draw(); toast(plural(same.length, 'finding') + ' taken out. You find ' + (same.length === 1 ? 'it' : 'them') + ' under I want to build.');
}

const cardDraftKey = (id, field) => 'card:' + JSON.stringify([id, field]);
const draftKey = el => el.closest('#panel') ? cardDraftKey(card, el.id) : el.id;
function draw(keep = true) {
  countBuilds();
  enter(T.cur); if (T.cur) M = models[T.cur] || M;
  const focus = document.activeElement, id = focus?.id, sel = id && 'selectionStart' in focus && /^(text|search|textarea)$/.test(focus.type) ? [focus.selectionStart, focus.selectionEnd] : null;
  const y = scrollY, pages = {home: homePage, actions: actionsPage, required: requiredPage, tasks: tasksPage, batches: batchesPage, releases: releasesPage, questions: questionsPage, sources: sourcesPage, audit: auditPage, setup: setupPage, overview: overviewPage, new: newBuildPage};
  const searching = !!query.trim();
  let body;
  try { body = (T.cur ? buildNotes() : '') + (searching ? (T.cur ? searchPage() : searchBuilds()) : pages[page]()); }
  catch (e) { console.warn(e); body = '<div class="wrap call bad"><p>This page can not show, because one saved document has a wrong form. The other pages and builds still work.</p></div>'; }
  const main = $('#main');
  main.dataset.page = searching ? 'search' : page;
  main.innerHTML = pageNotes() + (legendOpen && T.cur ? legend() : '') + body;
  const views = main.querySelector('.views'), shown = views?.querySelector('[aria-pressed=true]');
  if (shown && views.scrollWidth > views.clientWidth) views.scrollLeft = shown.offsetLeft - views.offsetLeft - 40;
  if (card) for (const control of cardControls(card)) control.setAttribute('aria-current', 'true');
  if (T.cur && models[T.cur]) drawPanel(keep); else { $('#panel').hidden = true; $('#panel').innerHTML = ''; document.body.classList.remove('has-panel'); }
  syncPanelLayout();
  drawTabs();
  for (const el of document.querySelectorAll('input[id], textarea[id], select[id]')) {
    const value = drafts[draftKey(el)];
    if (value !== undefined) { if (el.type === 'checkbox') el.checked = value; else el.value = value; }
  }
  if (keep && id && document.activeElement !== document.getElementById(id)) { const el = document.getElementById(id); el?.focus({preventScroll: true}); if (sel && el) try { el.setSelectionRange(...sel); } catch { /* not a text field */ } }
  scrollTo(0, keep ? y : 0);
  const strip = $('.track'), here = $('.track .here'); if (strip && here) strip.scrollLeft = here.offsetLeft - strip.offsetLeft - strip.clientWidth / 2;
  $('#save-state').textContent = T.saveText;
  drawn = true;
}
let waiting = 0;
T.onChange(() => { if (drawn && !waiting) waiting = requestAnimationFrame(() => { waiting = 0; draw(); }); });

/* ---------- where am I ---------- */
const PAGES = ['home', 'actions', 'tasks', 'batches', 'releases', 'questions', 'sources', 'audit', 'setup'];
const hashOf = (name, id = T.cur) => !id ? ({new: 'start-build', required: 'required-actions'}[name] || 'overview') : T.isRoot(id) ? name : 'build-' + id + '-' + name;
const href = (name, id) => '#' + esc(hashOf(name, id));
/* Which build, page and card a link means. The longest build name wins, so "app" and "app-tasks" do not mix. */
function readHash() {
  let name = ''; try { name = decodeURIComponent(location.hash.slice(1)); } catch { /* a broken link opens Overview */ }
  if (name === 'start-build') return {id: '', page: 'new'};
  if (name === 'required-actions') return {id: '', page: 'required'};
  if (name.startsWith('build-')) {
    for (const b of allBuilds().filter(x => !x.root && name.startsWith('build-' + x.id + '-')).sort((a, c) => c.id.length - a.id.length)) {
      const rest = name.slice(7 + b.id.length);
      if (PAGES.includes(rest)) return {id: b.id, page: rest};
      if (rest.startsWith('card-')) return {id: b.id, card: rest.slice(5)};
    }
    return {id: '', page: 'overview'};
  }
  const own = allBuilds().find(b => b.root);
  if (own && PAGES.includes(name)) return {id: own.id, page: name};
  if (own && name.startsWith('card-')) return {id: own.id, card: name.slice(5)};
  return {id: '', page: 'overview'};
}
function route(first, direction) {
  const to = readHash(), wasPage = page, wasBuild = T.cur;
  switchBuild(to.id);
  const moved = wasBuild !== T.cur;
  if (moved || revealedCard !== to.card) revealedCard = null;
  if (to.card && T.plan.some(p => p.id === to.card)) {
    if (card !== to.card) {
      card = to.card;
      sendBack = !!direction && M.by[card]?.status === CHECK && drafts[cardDraftKey(card, 'back-' + card)] !== undefined;
    }
  }
  else { card = null; queue = null; sendBack = false; page = to.page || (PAGES.includes(page) ? page : 'home'); if (!first && (moved || wasPage !== page)) query = $('#search').value = ''; }
  if (T.cur && !PAGES.includes(page)) page = 'home';
  if (moved || page !== 'batches') batchPanel = null;
  draw(!first && !moved && (!!card || wasPage === page));
  if (T.cur && T.ready && !M.seen && T.loaded(T.cur)) { const s = seenNow(); T.commit('meta/seen', d => { if (!d.items) Object.assign(d, s); }); }
  if (card) {
    $('#panel .panel-body').scrollTop = 0;
    const arrow = direction && $('#card-' + direction + ':enabled');
    (arrow || $('#panel-title'))?.focus({preventScroll: true});
  }
  else {
    if (returnFocus) {
      const controls = cardControls(returnFocus.id), target = controls[returnFocus.index];
      (target?.getClientRects().length ? target : controls.find(el => el.getClientRects().length))?.focus({preventScroll: true});
    }
    lastFocus = returnFocus = null;
  }
}
const cardControls = id => [...document.querySelectorAll('#main [data-card="' + CSS.escape(id) + '"]')];
let lastFocus = null, returnFocus = null;
function openCard(id, inQueue, trigger) {
  if (!inQueue) queue = null;
  tab = 'summary'; sendBack = false;
  if (trigger?.closest('#main')) lastFocus = {id, index: cardControls(id).indexOf(trigger), build: T.cur, page};
  if (location.hash === '#' + hashOf('card-' + id)) { card = id; draw(); } else location.hash = hashOf('card-' + id);
}
function closeCard() {
  returnFocus = lastFocus?.build === T.cur && lastFocus.page === page ? lastFocus : {id: card, index: 0};
  queue = null; location.hash = hashOf(page);
}
function revealCardRow(id) {
  const controls = cardControls(id);
  const row = controls.find(el => el.matches('.row-main > [data-card], .tile')) || controls[0];
  if (!row) return;
  let changed = false;
  for (let fold = row.closest('details'); fold; fold = fold.parentElement.closest('details')) {
    if (fold.open) continue;
    fold.open = true;
    if (fold.dataset.key) {
      ui.open[fold.dataset.key] = true;
      changed = true;
    }
  }
  if (changed) remember();
  const rect = row.getBoundingClientRect();
  const top = fullScreenPanel.matches ? 0 : Math.max(0, $('.top').getBoundingClientRect().bottom);
  if (rect.top < top || rect.bottom > innerHeight || rect.left < 0 || rect.right > innerWidth) {
    row.scrollIntoView({block: 'center', inline: 'nearest'});
  }
}
function moveCard(id, direction) {
  const hash = '#' + hashOf('card-' + id);
  revealedCard = id;
  if (location.hash !== hash) history.pushState(null, '', hash);
  route(false, direction);
  revealCardRow(id);
  if (direction) $('#card-announcement').textContent = show(id) + ' ' + M.by[id].name + '. ' + cardPosition(M.by[id]).label + '.';
}
function useCardArrow(direction) {
  const next = card && M.by[card] && cardPosition(M.by[card])?.[direction];
  if (next) moveCard(next, direction);
}

/* ---------- save ---------- */
/* His own changes must not show in "What changed", so the print of that card is updated too. */
/* The same as mark, and a web address becomes a link that opens in a new tab. Never use it inside a button or a link. */
function linked(text) {
  return String(text ?? '').split(/(https?:\/\/[^\s<>"'`]+)/i).map((part, n) => {
    if (n % 2 === 0) return part ? mark(part) : '';
    let url = part.replace(/[.,;:!?*]+$/, '');
    while (/[)\]}]$/.test(url) && url.split(url.at(-1)).length > url.split({')': '(', ']': '[', '}': '{'}[url.at(-1)]).length) url = url.slice(0, -1).replace(/[.,;:!?*]+$/, '');
    const to = webLink(url);
    return (to ? '<a target="_blank" rel="noopener noreferrer" href="' + esc(to) + '">' + mark(url) + '</a>' : mark(url)) + mark(part.slice(url.length));
  }).join('');
}
function markSeen(fn) { if (M.seen?.items) T.commit('meta/seen', d => { fn(d); }); }
function setItem(id, change) { if (T.commit('progress/' + id, change)) { buildModel(); const p = printItem(M.by[id]); markSeen(d => { (d.items ??= {})[id] = p; }); return true; } return false; }
function setRun(change) {
  if (!T.commit('meta/runsheet', d => { d.batches ??= []; change(d); })) return false;
  buildModel(); const all = Object.fromEntries(M.batches.map(b => [b.name, printBatch(b)])); markSeen(d => { d.batches = all; }); return true;
}
const addNote = (d, text) => { d.notes = (d.notes ? d.notes + '\n' : '') + noteDay() + ': ' + text; };
const clearAccepted = id => { const b = inBatch(M.by[id]); if (b?.acceptedAt) setRun(d => { const x = d.batches.find(y => y.name === b.name); if (x) delete x.acceptedAt; }); };
function setStatus(id, status) {
  dropCard(id, 'edit-status');
  if (status === 'Done') return setItem(id, d => { d.status = 'Done'; d.closedOut = {at: now(), by: S.owner}; });
  if (M.by[id].status === 'Done') clearAccepted(id);
  return setItem(id, d => { d.status = status; delete d.closedOut; });
}
function afterDecision(id, text, accepted = false) {
  const needsCheck = id => M.by[id]?.status === CHECK;
  if (queue?.includes(id) && !needsCheck(id)) {
    const next = queue.slice(queue.indexOf(id) + 1).find(needsCheck);
    if (next) {
      toast(text + ' Next: ' + show(next) + '.');
      tab = 'summary';
      moveCard(next);
    } else {
      const left = queue.filter(needsCheck).length;
      toast(text + (left ? ' Still to check: ' + left + '.' : ' All releases in this check are checked.'));
      closeCard();
    }
    return;
  }
  const batch = accepted && !queue && inBatch(M.by[id]);
  if (batch) {
    const at = batch.ids.indexOf(id);
    const next = batch.ids.slice(at + 1).find(needsCheck) || batch.ids.slice(0, at).find(needsCheck);
    if (next) { toast(text + ' Next: ' + show(next) + '.'); tab = 'summary'; moveCard(next); return; }
    text += ' No more releases in this batch need a check.';
  }
  toast(text);
  draw();
}
const batchRequest = b => PROMPTS.batch(b, b.ids.map(show));
const updateSteps = (id, change) => T.commit('steps/' + id, change);
const personal = change => T.commit('meta/personal', d => { if (!Array.isArray(d.reminders)) d.reminders = []; change(d); });

/* ---------- clicks ---------- */
const actions = {
  export() { saveBackup(); },
  theme() { T.setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); },
  'import-no'() { pendingImport = null; draw(); },
  'import-yes'() { openBackup(); },
  legend() { legendOpen = !legendOpen; $('#more').open = false; draw(); if (legendOpen) scrollTo(0, 0); },
  'clear-search'() { query = $('#search').value = ''; draw(false); },
  close: closeCard,
  'batch-view'(t) { ui.batchView = t.dataset.to === 'board' ? 'board' : 'list'; if (ui.batchView === 'list') batchPanel = null; remember(); draw(); },
  'batch-open'(t) { batchPanel = Number(t.dataset.i); draw(); $('#panel-title')?.focus({preventScroll: true}); },
  'batch-close'() { const at = batchPanel; batchPanel = null; draw(); document.querySelector('[data-act="batch-open"][data-i="' + at + '"]')?.focus({preventScroll: true}); },
  tab(t) { tab = t.dataset.tab; sendBack = false; draw(); $('#panel .panel-body').scrollTop = 0; $('#panel [data-tab="' + tab + '"]').focus(); },
  'to-build'() { tab = 'build'; draw(); $('#panel .panel-body').scrollTop = 0; },
  queue(t) { const b = t.dataset.i !== undefined ? M.batches[t.dataset.i] : null; queue = (b ? b.list.filter(i => i.status === CHECK) : M.checks).map(i => i.id); if (queue.length) openCard(queue[0], true); },
  'card-arrow'(t) { useCardArrow(t.dataset.direction); },
  accept(t) { const id = t.dataset.id; if (M.by[id].status !== CHECK || !setStatus(id, 'Done')) return; const b = inBatch(M.by[id]); afterDecision(id, show(id) + ' is accepted.' + (b?.allDone && !b.finished ? ' You can now accept ' + shortBatch(b.name) + '.' : ''), true); },
  'set-status'(t) {
    const {id, to} = t.dataset, was = M.by[id].status; delete ui.open['set-' + id];
    if (to !== was) { sendBack = false; if (!setStatus(id, to)) return draw(); const b = inBatch(M.by[id]); afterDecision(id, show(id) + ' changed from ' + was + ' to ' + to + '.' + (to === 'Done' && b?.allDone && !b.finished ? ' You can now accept ' + shortBatch(b.name) + '.' : '')); } else draw();
    $('#set-status')?.focus({preventScroll: true});
  },
  'ask-back'(t) { sendBack = true; draw(); document.getElementById('back-' + t.dataset.id)?.focus(); },
  'cancel-back'() { sendBack = false; draw(); },
  'tag-list'() { delete ui.open['tags-' + card]; ui.open['tag-list'] = true; remember(); location.hash = hashOf('releases'); },
  'tag-remove'(t) { const id = t.dataset.id; if (saveTags(l => { const x = l.find(y => y.id === id); if (x) x.removed = true; })) { ui.filters.tags = ui.filters.tags.filter(v => v !== id); drop('tag-name-' + id, 'tag-color-' + id); remember(); draw(); toast('The tag is removed. You can put it back.'); } },
  'tag-back'(t) { const id = t.dataset.id; if (saveTags(l => { const x = l.find(y => y.id === id); if (x) delete x.removed; })) toast('The tag is back on its releases.'); },
  reopen(t) { if (setStatus(t.dataset.id, 'Building')) toast(show(t.dataset.id) + ' is open again, in Building.'); },
  'can-test'(t) { if (setStatus(t.dataset.id, CHECK)) toast(show(t.dataset.id) + ' now waits for your check.'); },
  unhold(t) { if (setStatus(t.dataset.id, 'Not started')) toast(show(t.dataset.id) + ' is off hold.'); },
  view(t) { ui.filters = {...ui.filters, status: [], batch: [], category: [], gate: [], size: [], free: [], tags: [], done: false, view: t.dataset.view}; remember(); query = $('#search').value = ''; if (page === 'releases' && !card) draw(); else location.hash = hashOf('releases'); },
  layout(t) { ui.filters.layout = t.dataset.to; remember(); draw(); },
  unfilter(t) { ui.filters[t.dataset.k] = ui.filters[t.dataset.k].filter(v => v !== t.dataset.v); remember(); draw(); },
  'clear-filters'() { ui.filters = {...NO_FILTERS, layout: ui.filters.layout}; remember(); draw(); },
  'no-batch'() { ui.filters = {...NO_FILTERS, layout: ui.filters.layout, batch: ['No batch']}; remember(); location.hash = hashOf('releases'); },
  'show-batch'(t) {
    const b = M.batches[t.dataset.i]; ui.open['batch-' + b.name] = true; if (b.finished) ui.open.finished = true; remember();
    query = $('#search').value = ''; const go = () => document.getElementById('batch-' + b.index)?.scrollIntoView({block: 'start'});
    if (page === 'batches' && !card) { draw(); go(); } else { location.hash = hashOf('batches'); setTimeout(go, 60); }
  },
  async 'start-batch'(t) { const b = M.batches[t.dataset.i]; if (b.startedAt || !setRun(d => { const x = d.batches.find(y => y.name === b.name); if (x && !x.startedAt) x.startedAt = now(); })) return; toast(await copy(batchRequest(b)) ? shortBatch(b.name) + ' is started. The request is copied. Paste it in ' + AI + '.' : shortBatch(b.name) + ' is started. Use Copy request for ' + AI + ', then paste it in ' + AI + '.'); },
  async 'copy-batch'(t) { toast(await copy(batchRequest(M.batches[t.dataset.i])) ? 'Copied. Paste it in ' + AI + '.' : 'The copy did not work. Try again.'); },
  'accept-batch'(t) { const b = M.batches[t.dataset.i]; if (b.allDone && setRun(d => { const x = d.batches.find(y => y.name === b.name); if (x) x.acceptedAt = now(); })) toast(shortBatch(b.name) + ' is accepted.'); },
  'new-batch'() {
    const name = nextBatchName();
    if (!setRun(d => { let at = 0; d.batches.forEach((b, k) => { if (/^batch\s+\d/i.test(b.name)) at = k + 1; }); d.batches.splice(at, 0, {name, ids: []}); if (d.active >= at) d.active++; })) return;
    ui.open['batch-' + name] = true; remember(); draw(); toast(name + ' is added. ' + (S.root ? 'Open a card and use Plan to move it here.' : 'Now add releases to it.'));
  },
  'move-up'(t) {
    const id = t.dataset.id, b = inBatch(M.by[id]), at = b.ids.indexOf(id), other = b.ids[at - 1];
    if (M.by[id].dependencies.includes(other)) return toast(show(id) + ' needs ' + show(other) + ' first, so it stays after it.');
    if (setRun(d => { const x = d.batches.find(y => y.name === b.name), k = x?.ids.indexOf(id); if (k > 0) [x.ids[k - 1], x.ids[k]] = [x.ids[k], x.ids[k - 1]]; })) toast(show(id) + ' moved up in ' + shortBatch(b.name) + '.');
  },
  seen() { const s = {...seenNow(), cards: Object.fromEntries(M.items.map(i => [i.id, 1]))}; if (T.commit('meta/seen', d => { Object.assign(d, s); })) toast('The list is clear.'); },
  reviewed(t) { const id = t.dataset.id, r = {state: 'reviewed', at: now()}; if (setItem(id, d => { d.review = r; })) T.commit('meta/review', d => { (d.items ??= {})[id] = r; }); },
  'rem-high'(t) { personal(d => { const r = d.reminders.find(x => x.id === t.dataset.id); if (r) r.high = !r.high; }); },
  'rem-undo'(t) { personal(d => { const r = d.reminders.find(x => x.id === t.dataset.id); if (r) { r.done = false; delete r.doneAt; } }); },
  'rem-delete'(t) { personal(d => { d.reminders = d.reminders.filter(x => x.id !== t.dataset.id); }); },
  builder(t) {
    const {id, b} = t.dataset, old = builderOf(M.by[id]); if (old === b) return;
    const begun = Object.values(stepsOf(M.by[id])).some(touched);
    if (T.commit('meta/settings', d => { (d.builders ??= {})[id] = b; if (b !== PROMPTS.approval?.builder && d.approvals?.[id] && !d.approvals[id].startedAt) delete d.approvals[id]; })) toast(PROMPTS.names[b] + ' builds ' + show(id) + '. The prompts are ready.' + (begun ? ' Work already started, so check that the last builder pushed its branch.' : ''));
  },
  async 'copy-step'(t) {
    const {id, s} = t.dataset, i = M.by[id], at = T.path('steps/' + id), step = PROMPTS.steps(i, builderOf(i), promptCtx(i)).find(x => x.id === s);
    if (!await copy(step.text)) return toast('The copy did not work. Open "Read the prompt" and copy the text.');
    T.raw.commit(at, d => { d[s] = {...d[s], checked: !!d[s]?.checked, copiedAt: now()}; }); toast('Copied. ' + step.to);
  },
  async 'copy-helper'(t) { const i = M.by[t.dataset.id], h = PROMPTS.helpers(i, builderOf(i), promptCtx(i)).find(x => x.id === t.dataset.h); toast(await copy(h.text) ? 'Copied.' : 'The copy did not work. Open Read and copy the text.'); },
  async 'copy-code'(t) { toast(await copy(document.getElementById(t.dataset.from).textContent) ? 'Copied. Paste it in ' + PROMPTS.terminal + '.' : 'The copy did not work.'); },
  async 'approval-give'(t) { const id = t.dataset.id; if (T.commit('meta/settings', d => { (d.approvals ??= {})[id] = {approved: true, at: now()}; })) toast(await copy('Go ' + id) ? 'Approved. "Go ' + id + '" is copied. Paste it in ' + PROMPTS.approval.where + '.' : 'Approved. Send "Go ' + id + '" in ' + PROMPTS.approval.where + '.'); },
  'approval-undo'(t) { T.commit('meta/settings', d => { if (d.approvals) delete d.approvals[t.dataset.id]; }); },
  'task-new'() { taskOpenForm(''); },
  'task-edit'(t) { taskOpenForm(t.dataset.id); },
  'task-cancel'() { taskEdit = null; drop(...TASK_FIELDS); draw(); },
  'task-show'(t) { taskShow(t.dataset.id); },
  'task-mine'() { ui.taskView = 'you'; remember(); location.hash = hashOf('tasks'); },
  'task-view'(t) { if (taskEdit) return toast('Save or cancel the open form first.'); ui.taskView = t.dataset.view; taskAsk = null; remember(); draw(); },
  'task-start'(t) { if (setTask(t.dataset.id, d => { d.status = 'doing'; delete d.waitFor; })) toast('Task started.'); },
  'task-done'(t) { const x = taskById(t.dataset.id); if (x.steps.some(s => !s.done)) { taskAsk = {id: x.id, what: 'done'}; draw(); document.querySelector('[data-act=task-done-yes]')?.focus(); } else actions['task-done-yes'](t); },
  'task-done-yes'(t) { taskAsk = null; if (setTask(t.dataset.id, d => { d.status = 'done'; d.doneAt = now(); delete d.snooze; delete d.waitFor; })) toast('Task done. You find it under Done.'); },
  'task-back'(t) { if (setTask(t.dataset.id, d => { d.status = 'todo'; delete d.doneAt; })) toast('The task is open again.'); },
  'task-wait'(t) { taskAsk = {id: t.dataset.id, what: 'wait'}; draw(); $('#task-wait-text')?.focus(); },
  'task-snooze'(t) { taskAsk = {id: t.dataset.id, what: 'snooze'}; draw(); document.querySelector('[data-act=task-snooze-for]')?.focus(); },
  'task-snooze-for'(t) { taskSleep(t.dataset.id, later(Number(t.dataset.days))); },
  'task-wake'(t) { if (setTask(t.dataset.id, d => { delete d.snooze; })) toast('The task shows again.'); },
  'task-remove'(t) { taskAsk = {id: t.dataset.id, what: 'remove'}; draw(); document.querySelector('[data-act=task-remove-yes]')?.focus(); },
  'task-remove-yes'(t) { taskAsk = null; if (setTask(t.dataset.id, d => { d.removed = true; })) toast('Task removed. You can put it back under Removed.'); },
  'task-ask-no'() { taskAsk = null; drop('task-wait-text', 'task-snooze-date'); draw(); },
  'task-restore'(t) { if (setTask(t.dataset.id, d => { delete d.removed; })) toast('The task is back.'); },
  async 'task-copy'(t) { toast(await copy(taskPrompt(taskById(t.dataset.id))) ? 'Copied. Paste it in ' + AI + '.' : 'The copy did not work. Try again.'); },
  'rem-task'(t) {
    const r = M.personal.reminders.find(x => x.id === t.dataset.id), secret = r && secretIn(r.text, true), time = now(); if (!r) return;
    if (secret) return toast(secret + ' It stays in your reminders.');
    if (T.commit('tasks/rem-' + r.id, d => { if (d.title) return; Object.assign(d, {title: r.text, due: r.due || '', high: !!r.high, owner: 'you', type: 'Other', status: 'todo', addedAt: time, addedBy: 'you', updatedAt: time}); })) { personal(d => { d.reminders = d.reminders.filter(x => x.id !== r.id); }); toast('It is a task now.'); }
  },
  'audit-view'(t) { ui.audit = {...auView(), view: t.dataset.view}; auSel.clear(); remember(); draw(); },
  'fold-all'(t) { foldAll(t.dataset.to === 'open'); },
  'audit-show'(t) { auShow(t.dataset.id); },
  'audit-decide'(t) { auDecide(t.dataset.id ? [t.dataset.id] : [...auSel], t.dataset.to); },
  'audit-move'(t) { auSel.clear(); auSel.add(t.dataset.id); draw(); $('#au-to')?.focus(); },
  'audit-out'(t) { auOut(t.dataset.id); },
  'audit-remove'(t) { auRemove(t.dataset.id ? [t.dataset.id] : [...auSel]); },
  'audit-back'(t) { auRemove([t.dataset.id], true); },
  'audit-clear'() { auSel.clear(); draw(); },
  'audit-all'() { for (const el of document.querySelectorAll('[data-audit]:not(:disabled)')) auSel.add(el.dataset.audit); draw(); },
  'audit-note'(t) { const id = t.dataset.id, el = 'au-note-' + id, text = val(el), s = secretIn(text, true); if (s) return toast(s + ' It is not saved.'); if (T.commit('audit/' + id, d => { d.note = text; })) { drop(el); toast('Note saved.'); } },
  'src-new'() { srcOpen('', 'name'); },
  'src-edit'(t) { srcOpen(t.dataset.id, t.dataset.path); },
  'src-cancel'() { srcEdit = null; draw(); },
  'src-add'(t) { const l = t.dataset.list, list = srcEdit.data[l]; list.push(l === 'ids' ? {label: '', value: ''} : {name: '', can: '', where: '', ends: ''}); draw(); document.getElementById(srcFieldId(l + '.' + (list.length - 1) + (l === 'ids' ? '.label' : '.name')))?.focus(); },
  'src-drop'(t) { const l = t.dataset.list; srcEdit.data[l].splice(Number(t.dataset.n), 1); srcEdit.shown.clear(); draw(); document.getElementById('src-add-' + l)?.focus(); },
  'src-remove'(t) { srcRemove = t.dataset.id; draw(); $('#src-remove-yes')?.focus(); },
  'src-remove-no'() { srcRemove = null; draw(); },
  'src-remove-yes'(t) { const s = srcById(t.dataset.id); srcRemove = null; if (s && T.commit('sources/' + s.id, d => { d.removed = true; d.updatedAt = now(); })) toast(s.name + ' is removed. You can put it back under Removed.'); },
  'src-back'(t) { const s = srcById(t.dataset.id); if (s && T.commit('sources/' + s.id, d => { delete d.removed; d.updatedAt = now(); })) toast(s.name + ' is back.'); },
  'change-answer'(t) { ui.open['q-' + t.dataset.id] = true; draw(); }
};
document.addEventListener('click', e => {
  for (const d of document.querySelectorAll('details.menu[open]')) if (!d.contains(e.target)) { d.open = false; if (d.dataset.key) ui.open[d.dataset.key] = false; }
  const t = e.target.closest('[data-act],[data-card]');
  if (!t || t.disabled) return;
  /* Overview shows work of many builds. A click first goes to the build of that work. */
  const host = t.closest('[data-build]')?.dataset.build;
  if (host !== undefined && host !== T.cur) { switchBuild(host); page = 'home'; M = models[host]; }
  if (t.dataset.act) actions[t.dataset.act]?.(t); else openCard(t.dataset.card, false, t);
});
document.addEventListener('toggle', e => { const key = e.target.dataset?.key; if (key && e.target.isConnected && ui.open[key] !== e.target.open) { ui.open[key] = e.target.open; if (!e.target.hasAttribute('data-pop')) remember(); } }, true);

/* ---------- forms ---------- */
const val = id => (document.getElementById(id)?.value || '').trim();
const drop = (...ids) => { for (const id of ids) delete drafts[id]; };
const dropCard = (id, ...fields) => drop(...fields.map(field => cardDraftKey(id, field)));
const forms = {
  tag(f) {
    const id = f.dataset.id, key = id || 'new', name = val('tag-name-' + key).slice(0, 30), color = val('tag-color-' + key);
    if (!name) return toast('Write a name for the tag.');
    if (allTags().some(t => t.id !== id && t.name.toLowerCase() === name.toLowerCase())) return toast('Another tag has that name.');
    const made = id || 't' + Date.now().toString(36);
    drop('tag-name-' + key, 'tag-color-' + key);
    if (saveTags(l => { const x = l.find(y => y.id === made); if (x) Object.assign(x, {name, color}); else l.push({id: made, name, color}); })) toast(id ? 'Saved.' : 'The tag is added.');
  },
  'release-name'(f) {
    const id = f.dataset.id, name = val('release-name').slice(0, 140);
    if (!name) { toast('Write the name of the release.'); $('#release-name').focus(); return; }
    if (name === M.by[id].name) return;
    if (T.commit('progress/' + id, d => { d.displayName = name; })) {
      dropCard(id, 'release-name');
      $('#release-name').value = name;
      toast('Saved.');
    }
  },
  reminder() { const text = val('rem-new').slice(0, 200), due = val('rem-date'), high = $('#rem-high').checked; if (!text) return; const r = {id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text, due, high, done: false, added: now()}; drop('rem-new', 'rem-date', 'rem-high'); personal(d => { if (!d.reminders.some(x => x.id === r.id)) d.reminders.push({...r}); }); $('#rem-new').value = ''; },
  rename(f) {
    const b = M.batches[f.dataset.i], name = val('rename-' + b.index).slice(0, 80), goal = S.root ? b.goal : val('batch-goal-' + b.index);
    if (goal !== b.goal) { drop('batch-goal-' + b.index); if (setRun(d => { const x = d.batches.find(y => y.name === b.name); if (x) x.goal = goal; })) toast('Saved.'); }
    if (!name || name === b.name) return; if (M.batches.some(x => x.name === name)) return toast('Another batch has that name.'); drop('rename-' + b.index); ui.open['batch-' + name] = true; remember(); if (setRun(d => { const x = d.batches.find(y => y.name === b.name); if (x) x.name = name; })) toast('Saved.');
  },
  move(f) {
    const id = f.dataset.id, to = val('move-to'), i = M.by[id], from = inBatch(i); if (!to || to === from?.name) return; dropCard(id, 'move-to');
    if (!setRun(d => { const target = d.batches.find(b => b.name === to); if (to !== '-' && !target) return; for (const b of d.batches) b.ids = (b.ids || []).filter(x => x !== id); if (target) { let at = 0; target.ids.forEach((x, k) => { if (i.dependencies.includes(x)) at = k + 1; }); const next = target.ids.findIndex((x, k) => k >= at && M.by[x]?.dependencies.includes(id)); target.ids.splice(next < 0 ? target.ids.length : next, 0, id); } })) return;
    const text = to === '-' ? 'Taken out of ' + from.name + '.' : 'Moved ' + (from ? 'from ' + from.name + ' ' : '') + 'to ' + to + '.'; setItem(id, d => addNote(d, text)); toast(show(id) + ': ' + text);
  },
  note(f) { const id = f.dataset.id, text = val('note-' + id); if (!text) return; if (setItem(id, d => addNote(d, text))) { dropCard(id, 'note-' + id); toast('Note added.'); } },
  'send-back'(f) { const id = f.dataset.id, text = val('back-' + id); if (!text) return; if (setItem(id, d => { d.status = 'Building'; delete d.closedOut; addNote(d, 'Sent back: ' + text); })) { dropCard(id, 'back-' + id); sendBack = false; afterDecision(id, show(id) + ' is sent back.'); } },
  edit(f) {
    const id = f.dataset.id, i = M.by[id], links = [...new Set(val('edit-links').toLowerCase().split(/[\s,]+/).filter(Boolean))], status = val('edit-status'), urgent = $('#edit-urgent').checked, evidence = val('edit-evidence'), text = val('edit-notes');
    if (links.length > 20 || links.some(l => !/^(pr|issue):[1-9]\d{0,8}$/.test(l))) return toast('Write each number as pr:155 or issue:12.');
    dropCard(id, 'edit-links', 'edit-status', 'edit-urgent', 'edit-evidence', 'edit-notes');
    if (status !== i.status) setStatus(id, status);
    if (setItem(id, d => { if (links.join() !== i.links.join()) d.links = links; if (urgent !== !!i.urgent) d.urgent = urgent; if (evidence !== i.evidence.trim()) d.evidence = evidence; if (text !== i.notes.trim()) d.notes = text; })) toast('Card saved.');
  },
  source() { if (srcEdit) srcSave(); },
  'audit-move'() { auMove($('#au-to').value, val('au-name'), !!$('#au-one')?.checked); },
  task() { if (taskEdit) taskSave(); },
  'task-note'(f) { const id = f.dataset.id, el = 'task-note-' + id, text = val(el), at = now(); if (!text) return; const s = secretIn(text, true); if (s) return toast(s + ' It is not saved.'); drop(el); document.getElementById(el).value = ''; if (setTask(id, d => { (d.notes ??= []).push({at, by: 'you', text}); })) toast('Note added.'); },
  'task-wait'(f) { const text = val('task-wait-text'), s = secretIn(text, true); if (s) return toast(s + ' It is not saved.'); drop('task-wait-text'); taskAsk = null; if (setTask(f.dataset.id, d => { d.status = 'waiting'; d.waitFor = text; })) toast('The task waits.'); },
  'task-snooze'(f) { const date = val('task-snooze-date'); if (!date || date <= today()) return toast('Choose a date after today.'); taskSleep(f.dataset.id, date); },
  answer(f) {
    const id = f.dataset.id, q = M.questions.find(x => x.id === id), pick = f.querySelector('input[type=radio]:checked')?.value || '', text = val('answer-' + id);
    if (!pick && !text) return toast('Choose or write an answer.');
    drop('answer-' + id, 'pick-' + id); ui.open['q-' + id] = false; remember();
    if (T.commit('questions/' + id, d => { if (d.answeredAt) (d.earlier ??= []).push({answer: d.answer || '', answerText: d.answerText || '', answeredAt: d.answeredAt}); d.answer = pick; d.answerText = text; d.answeredAt = now(); d.status = 'answered'; delete d.readAt; })) { markSeen(d => { (d.questions ??= {})[id] = 'answered'; }); toast('Answer sent for ' + (q.num || id) + '.'); }
  }
};
document.addEventListener('submit', e => { e.preventDefault(); forms[e.target.dataset.form]?.(e.target); });
let notesTimer = 0;
function saveNotes() { clearTimeout(notesTimer); const text = drafts['my-notes']; if (text === undefined) return; delete drafts['my-notes']; personal(d => { d.notes = text.slice(0, 20000); d.notesAt = now(); }); }
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.src) { if (!srcEdit) return; const path = t.dataset.src, [l, n, k] = path.split('.'); if (k) srcEdit.data[l][n][k] = t.value; else srcEdit.data[path] = t.value; if (srcEdit.shown.has(path) || secretIn(t.value, path === 'notes')) srcCheck(path); return; }
  if (t.dataset.none || t.dataset.audit || t.dataset.auf) return;
  if (t.id === 'search') { query = t.value; if (card) { history.replaceState(null, '', '#' + hashOf(page)); card = null; queue = null; } draw(); if (query) scrollTo(0, 0); return; }
  if (t.name?.startsWith('pick-')) { drafts[t.name] = t.value; return; }
  if (t.id && !t.dataset.filter && t.type !== 'file') drafts[draftKey(t)] = t.type === 'checkbox' ? t.checked : t.value;
  if (t.id === 'my-notes') { clearTimeout(notesTimer); notesTimer = setTimeout(saveNotes, 800); }
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.filter) { const f = ui.filters, k = t.dataset.filter; f[k] = t.checked ? [...f[k], t.value] : f[k].filter(v => v !== t.value); remember(); const v = t.value; draw(); document.querySelector('[data-filter="' + k + '"][value="' + CSS.escape(v) + '"]')?.focus(); }
  if (t.hasAttribute('data-filter-done')) { ui.filters.done = t.checked; remember(); draw(); }
  if (t.dataset.tag) { const {tag, id} = t.dataset, on = t.checked; delete drafts[draftKey(t)]; if (!setItem(id, d => { d.tags = listOf(d.tags).filter(x => x !== tag); if (on) d.tags.push(tag); })) draw(); }
  if (t.dataset.audit) { if (t.checked) auSel.add(t.dataset.audit); else auSel.delete(t.dataset.audit); draw(); }
  if (t.dataset.auf) { delete drafts[t.id]; ui.audit = {...auView(), [t.dataset.auf]: t.value}; auSel.clear(); remember(); draw(); }
  if (t.id === 'au-to') draw();
  if (t.dataset.src && srcEdit) srcLater(t.dataset.src);
  if (t.dataset.none && srcEdit) { srcEdit.data.keys[t.dataset.none].ends = t.checked ? 'none' : ''; draw(); }
  if (t.dataset.task) { const {task, text} = t.dataset, n = Number(t.dataset.n), on = t.checked; delete drafts[t.id]; setTask(task, d => { const list = taskList(d.steps), s = list[n]?.text === text ? list[n] : list.find(x => x.text === text); if (s) s.done = on; }); }
  if (t.dataset.rem) { personal(d => { const r = d.reminders.find(x => x.id === t.dataset.id); if (r) { r.done = true; r.doneAt = now(); } }); }
  if (t.dataset.step) { const {id, step} = t.dataset, on = t.checked; updateSteps(id, d => { d[step] = {...d[step], checked: on}; }); }
  if (t.id === 'import' || t.id === 'import-2') {
    const file = t.files[0]; t.value = ''; if (!file) return;
    try { const raw = JSON.parse(await file.text()); pendingImport = {name: file.name, ...readBackup(raw)}; $('#more').open = false; draw(); scrollTo(0, 0); } catch { toast('This file is not a Build Tracker backup. Nothing changed.'); }
  }
});
document.addEventListener('keydown', e => {
  if (card && M.by[card] && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
      !e.defaultPrevented && !e.isComposing && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey &&
      !e.target.isContentEditable && !e.target.closest?.('input, textarea, select, [role=tablist], [role=textbox], .menu') &&
      !pendingImport && ![...document.querySelectorAll('details.menu[open], dialog[open], [role=alertdialog], [role=dialog]:not(#panel)')]
        .some(el => el.getClientRects().length)) {
    const direction = e.key === 'ArrowLeft' ? 'back' : 'forward';
    if (cardPosition(M.by[card])?.[direction]) {
      e.preventDefault();
      if (!e.repeat) useCardArrow(direction);
    }
  }
  if (e.key === 'Escape') { const m = document.querySelector('details.menu[open]'); if (m) { m.open = false; m.querySelector('summary').focus(); } else if (card) closeCard(); else if (batchPanel !== null && page === 'batches') actions['batch-close'](); else if (query) actions['clear-search'](); }
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { e.preventDefault(); $('#search').focus(); }
});
addEventListener('hashchange', () => route());

/* ---------- start ---------- */
const fullScreenPanel = matchMedia('(max-width:760px)');
function placePanelControls(panel, phone) {
  const dock = panel.querySelector('.panel-dock');
  if (phone === Boolean(dock)) return;
  const top = panel.querySelector('.panel-top'), body = panel.querySelector('.panel-body');
  const foot = panel.querySelector('.panel-foot'), nav = panel.querySelector('.card-nav');
  const close = panel.querySelector('.close'), focus = document.activeElement;
  if (phone) {
    const controls = document.createElement('div'), row = document.createElement('div');
    controls.className = 'panel-dock';
    row.className = 'panel-dock-row';
    body.prepend(top);
    if (nav) row.append(nav);
    row.append(close);
    controls.append(foot, row);
    panel.append(controls);
  } else {
    const heading = top.querySelector('.card-heading');
    if (nav) heading.prepend(nav);
    (heading || top.querySelector('.panel-title')).append(close);
    panel.prepend(top);
    dock.replaceWith(foot);
  }
  if (panel.contains(focus) && document.activeElement !== focus) focus.focus({preventScroll: true});
}
function syncPanelLayout() {
  const panel = $('#panel'), modal = !panel.hidden && fullScreenPanel.matches;
  if (!panel.hidden) placePanelControls(panel, modal);
  $('.top').inert = $('#main').inert = modal;
  panel.setAttribute('aria-modal', String(modal));
  if (modal && !panel.contains(document.activeElement)) $('#panel-title')?.focus({preventScroll: true});
}
fullScreenPanel.addEventListener('change', syncPanelLayout);
new ResizeObserver(([entry]) => {
  document.documentElement.style.setProperty('--header-height', entry.contentRect.height + 'px');
}).observe($('.top'));
const cleanDrafts = all => Object.fromEntries(Object.entries(all).filter(([k, v]) => typeof v !== 'string' || !v.split('\n').some(x => secretIn(x, true))));
window.claude?.hot?.snapshot?.(() => { const state = keepPlace(); return {build: T.cur, places: {...Object.fromEntries([...places].map(([id, p]) => [id, keepable(p)])), [T.cur]: keepable(state)}, query, tab, queue}; });
function start(old) {
  Object.assign(actions, moreActions, actActions); Object.assign(forms, moreForms);
  for (const [id, p] of Object.entries(old?.places || {})) places.set(id, {...newPlace(), ...p, srcEdit: p.srcEdit ? {...p.srcEdit, shown: new Set()} : null, auSel: new Set()});
  T.use(''); usePlace(places.get('') || newPlace()); places.delete('');
  if (!location.hash && old?.build === undefined) page = 'overview';
  route(true);
  if (old) { query = $('#search').value = old.query || ''; tab = TABS[old.tab] ? old.tab : 'summary'; queue = old.queue || null; draw(); }
}
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data);
