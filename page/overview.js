'use strict';
/* Everything that is about more than one build: Overview, ideas, Start New Build, build settings, the tabs, backups and the example.
   It also holds the forms that a new build has and the build in the root collections does not: add a release, a question, a finding.
   app.js starts the page and uses the functions here. */

/* ---------- builds ---------- */
const TYPES = {
  app: ['App', ['Setup', 'Features', 'Data', 'Look and feel', 'Testing', 'Release']],
  website: ['Website', ['Setup', 'Pages', 'Content', 'Look and feel', 'Testing', 'Launch']],
  document: ['Document', ['Research', 'Outline', 'Writing', 'Review', 'Publishing']],
  other: ['Other', ['Plan', 'Work', 'Check', 'Finish']]
};
const MORE_TABS = {
  questions: ['Questions', 'Decisions that wait for you, with choices and your answer.'],
  sources: ['Sources', 'Links, logins and key names of the tools you use. Never a password.'],
  audit: ['Audit', 'Problems that a test found, to sort and move into a batch.']
};
const STAGES = ['Idea', 'Thinking', 'Ready'];
/* A plain https address with no login, or ''. */
function safeRepo(value) {
  let text = String(value ?? '').trim().replace(/\.git$/, '').replace(/\/+$/, '');
  if (text && !/^https?:\/\//i.test(text)) text = 'https://' + text;
  return /^https:\/\/[\w-]+(\.[\w-]+)+(\/[\w.~-]+)+$/.test(text) ? text : '';
}
const textOf = (v, max = 400) => typeof v === 'string' ? v.slice(0, max) : '';
function info(id) {
  const root = T.isRoot(id), saved = T.raw.get('builds/' + id), own = root ? window.OWN : null;
  if (!root && !saved) return null;
  const d = {...own, ...saved}, type = Object.hasOwn(TYPES, d.type) ? d.type : 'other', names = Array.isArray(saved?.categories) && saved.categories.length ? saved.categories.map(String) : TYPES[type][1], tabs = listOf(d.tabs);
  const b = {owner: 'the owner', milestone: 'Required releases', auditLabel: 'Audit', sourcesLabel: 'Sources', words: {required: 'It must be done before the build is finished.', later: 'It can wait.'}, ...own,
    id, root, type, name: textOf(d.name, 80) || id, goal: textOf(d.goal), repo: safeRepo(d.repo), folder: textOf(d.folder), check: textOf(d.check), tabs, archived: d.archived === true, example: d.example === true, addedAt: textOf(d.addedAt),
    categories: own?.categories || Object.fromEntries(names.map(c => [c, []])), has: tab => !Object.hasOwn(MORE_TABS, tab) || tabs.includes(tab)};
  b.prompts = own?.prompts || makePrompts(b);
  return b;
}
function allBuilds() {
  const ids = new Set(T.raw.ids('builds/')); if (window.OWN) ids.add(OWN.id);
  return [...ids].map(info).filter(Boolean).sort((a, b) => Number(b.root) - Number(a.root) || a.addedAt.localeCompare(b.addedAt) || a.id.localeCompare(b.id));
}
const setBuild = (id, change) => T.raw.commit('builds/' + id, change);

/* ---------- which build is on the screen ---------- */
let models = {}, active = [];
const places = new Map();             // build id, or '' for Overview -> what is typed and open there
let relEdit = null, askEdit = false, findEdit = false, ideaEdit = null, fromIdea = '', tabsOpen = false, archiveAsk = false;
function enter(id) { const b = id ? info(id) : null; T.use(b ? id : ''); S = b || {}; PROMPTS = b?.prompts || {}; if (!b && PAGES.includes(page)) page = 'overview'; }
/* Runs fn as if another build is on the screen. */
function inBuild(id, fn) { const was = [T.cur, S, PROMPTS, M]; try { T.use(id); S = info(id); PROMPTS = S.prompts; if (models[id]) M = models[id]; return fn(); } finally { T.use(was[0]); [, S, PROMPTS, M] = was; } }
const newPlace = () => ({drafts: {}, taskEdit: null, taskAsk: null, srcEdit: null, srcRemove: null, auSel: new Set(), relEdit: null, askEdit: false, findEdit: false, ideaEdit: null, fromIdea: '', tabsOpen: false, archiveAsk: false});
const keepPlace = () => ({drafts, taskEdit, taskAsk, srcEdit, srcRemove, auSel, relEdit, askEdit, findEdit, ideaEdit, fromIdea, tabsOpen, archiveAsk});
const keepable = p => ({...p, drafts: cleanDrafts(p.drafts), srcEdit: srcKeep(p.srcEdit), auSel: null});
function usePlace(p) { ({drafts, taskEdit, taskAsk, srcEdit, srcRemove, auSel, relEdit, askEdit, findEdit, ideaEdit, fromIdea, tabsOpen, archiveAsk} = p); ui = readView(); }
function switchBuild(id) {
  if (id === T.cur) return;
  saveNotes(); places.set(T.cur, keepPlace());
  enter(id); usePlace(places.get(T.cur) || newPlace());
  card = null; queue = null; sendBack = false; tab = 'summary'; legendOpen = false; query = $('#search').value = '';
}
/* Reads every active build one time for each drawing. A build with a broken document does not stop the others. */
function countBuilds() {
  models = {}; active = [];
  for (const b of allBuilds()) {
    if (b.archived && b.id !== T.cur) continue;
    try {
      inBuild(b.id, () => {
        buildModel(); models[b.id] = M;
        const accept = M.batches.filter(x => x.allDone && !x.finished), decide = auAll().filter(f => f.rate === 'must' && f.state === 'open').length;
        const due = M.tasks.filter(t => t.status !== 'done' && t.due).map(t => t.due).sort()[0] || '';
        Object.assign(b, {accept, decide, due, n: M.checks.length + M.open.length + M.myTasks.length + accept.length, done: M.items.filter(i => i.status === 'Done').length, total: M.items.length, batch: M.working || M.upNext, batchNext: !!M.upNext, first: actionRows().filter(a => a.group === 'first').length});
      });
    } catch (e) { console.warn(e); b.broken = true; b.n = 0; }
    if (!b.archived) active.push(b);
  }
}

/* ---------- tabs and notes on top of the page ---------- */
const countMark = (n, title) => n ? ' <span class="count" title="' + title + '">' + n + '</span>' : '';
function drawTabs() {
  const on = (yes) => yes && !query.trim() ? ' aria-current="page"' : '', b = T.cur ? S : null;
  const all = [...active, ...(b?.archived ? [b] : [])], waitsAll = all.reduce((n, x) => n + (x.n || 0), 0);
  const nowName = b ? esc(b.name) + countMark(b.n, 'waiting for you') : page === 'required' ? 'All builds' : page === 'new' ? 'New build' : 'Overview' + countMark(waitsAll, 'waiting for you in all builds');
  $('#main-tabs').innerHTML = '<a id="mt-ov-btn" class="btn new-build-btn" href="#overview"' + (!T.cur && page === 'overview' ? ' aria-current="page"' : '') + '>Overview</a><a id="mt-req" class="btn new-build-btn" href="#required-actions"' + (!T.cur && page === 'required' ? ' aria-current="page"' : '') + '><span class="wide">Required Actions</span><span class="thin">Actions</span>' + countMark(all.reduce((n, x) => n + (x.first || 0), 0), 'to do first in all builds') + '</a><details class="menu pick build-pick"><summary aria-label="Pick a build. Now: ' + esc(b ? b.name : 'Overview') + '"><span class="pick-app">Build Tracker</span><span class="pick-now">' + nowName + '</span></summary><div class="menu-box">' +
    '<a id="mt-overview" href="#overview"' + (!T.cur && page === 'overview' ? ' aria-current="page"' : '') + '>Overview' + countMark(waitsAll, 'waiting for you in all builds') + '</a>' +
    all.map(x => '<a id="mt-' + esc(x.id) + '" href="' + href('home', x.id) + '"' + (x.id === T.cur ? ' aria-current="page"' : '') + '>' + esc(x.name) + countMark(x.n, 'waiting for you') + '</a>').join('') +
    (b ? '<hr><a id="st-setup" class="add" href="' + href('setup') + '"' + on(page === 'setup') + '>Build settings</a><button id="st-add" class="add" data-act="tabs-open" aria-expanded="' + tabsOpen + '">Add or hide a tab</button>' : '') + '</div></details><a id="mt-new" class="btn new-build-btn" href="#start-build"' + (page === 'new' ? ' aria-current="page"' : '') + '>+ New build</a>';
  const bar = $('#tabs'); bar.hidden = !b || !models[T.cur];
  if (!bar.hidden) {
    const counts = {actions: [all.find(x => x.id === T.cur)?.first || 0, 'to do first'], questions: [M.open.length, 'open questions'], releases: [M.checks.length, 'waiting for your check'], tasks: [M.myTasks.length, 'tasks for you'], audit: [auAll().filter(f => f.rate === 'must' && f.state === 'open').length, 'must-fix findings to decide']};
    const names = {sources: S.sourcesLabel === 'Sources' ? 'Sources' : '<span class="wide">' + S.sourcesLabel + '</span><span class="thin">Sources</span>', audit: S.auditLabel, actions: 'Required Actions'};
    bar.innerHTML = ['home', 'actions', 'tasks', 'batches', 'releases', 'questions', 'sources', 'audit'].filter(p => S.has(p) || p === page).map(p => '<a id="st-' + p + '" href="' + href(p) + '"' + on(p === page) + '>' + (names[p] || p[0].toUpperCase() + p.slice(1)) + countMark(...(counts[p] || [0, ''])) + '</a>').join('');
  }
  for (const nav of [$('#main-tabs'), bar]) { const here = nav.querySelector('[aria-current]'), at = nav.id + (here?.id || ''); if (here && drawTabs[nav.id] !== at && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = here.offsetLeft - nav.offsetLeft - 40; drawTabs[nav.id] = at; }
  $('#search').placeholder = T.cur ? S.searchHint || 'Search releases, batches, tasks, notes' : 'Search all builds and ideas';
  $('#search-name').textContent = T.cur ? 'Search everything in ' + S.name : 'Search all builds and ideas';
  $('#words').hidden = !T.cur;
}
function pageNotes() {
  return (T.readOnly ? '<p class="wrap call bad">' + (T.why ? 'This page can not save: ' + esc(T.why) : 'The saved data did not load, so this page shows only the first plan and saves nothing. Reload the page to try again.') + '</p>' : '') +
    (T.trouble ? '<div class="wrap call bad"><p>' + esc(T.trouble) + '</p><div class="acts"><button class="primary" data-act="export">Save a backup</button></div></div>' : '') +
    (pendingImport ? '<div class="wrap call bad"><p>Open the backup <b>' + esc(pendingImport.name) + '</b>? ' + esc(pendingImport.what) + (T.local || T.tool ? '' : ' This changes the saved data on every device.') + '</p><div class="acts"><button class="primary" data-act="import-yes">Replace with the backup</button><button data-act="import-no">Cancel</button></div></div>' : '');
}
const tabRows = () => '<ul class="plain tab-rows">' + Object.entries(MORE_TABS).map(([k, [name, line]]) => { const on = S.has(k); return '<li><div><b>' + (k === 'audit' ? S.auditLabel : k === 'sources' ? S.sourcesLabel : name) + '</b><p class="soft">' + line + '</p></div><button id="tab-' + k + '" data-act="tab-set" data-tab="' + k + '" data-to="' + (on ? 'off' : 'on') + '"' + (on ? '' : ' class="primary"') + '>' + (on ? 'Hide' : 'Add') + '</button></li>'; }).join('') + '</ul>';
function buildNotes() {
  const b = S;
  return (b.example ? '<div class="wrap call"><p><b>This is an example.</b> The work in it is invented. Try the page with it.</p><div class="acts"><button data-act="example-remove">Remove the example</button></div></div>' : '') +
    (b.archived ? '<div class="wrap call"><p><b>This build is archived.</b> Nothing is deleted.</p><div class="acts"><button data-act="build-back" data-id="' + esc(b.id) + '">Bring it back</button></div></div>' : '') +
    (T.loaded(b.id) ? '' : '<p class="wrap call">The data of this build is loading.</p>') +
    (!S.has(page) ? '<div class="wrap call"><p>This tab is hidden. Its data is still here.</p><div class="acts"><button data-act="tab-set" data-tab="' + page + '" data-to="on">Show the tab</button></div></div>' : '') +
    (tabsOpen ? '<section class="wrap tab-box" aria-label="Tabs of this build"><div class="head"><h2>Add or hide a tab</h2><button data-act="tabs-open">Close</button></div><p class="soft">Home, Tasks, Batches and Releases are always on. A hidden tab keeps its data.</p>' + tabRows() + '</section>' : '');
}

/* ---------- Overview ---------- */
const doneWords = b => b.total ? b.done + ' of ' + plural(b.total, 'release') + ' done' : 'No releases yet';
function buildCard(b) {
  if (!b.broken && models[b.id]?.items.length) return buildStripCard(b);
  if (b.broken) return '<article class="build-card"><h3><a href="' + href('home', b.id) + '">' + esc(b.name) + '</a></h3><p>One saved document of this build has a wrong form, so it can not be counted.</p></article>';
  const m = models[b.id], waits = [m.checks.length ? m.checks.length + ' to check' : '', m.open.length ? plural(m.open.length, 'question') : '', m.myTasks.length ? plural(m.myTasks.length, 'task') : '', b.accept.length ? plural(b.accept.length, 'batch', 'batches') + ' to accept' : ''].filter(Boolean);
  return '<article class="build-card"><h3><a class="strong" href="' + href('home', b.id) + '">' + esc(b.name) + '</a></h3>' + (b.goal ? '<p>' + esc(b.goal) + '</p>' : '') +
    '<p class="soft">' + doneWords(b) + '</p><progress max="' + (b.total || 1) + '" value="' + b.done + '" aria-label="Progress of ' + esc(b.name) + '"></progress><dl><div><dt>' + (b.batchNext ? 'Up next' : 'Batch') + '</dt><dd>' + (b.batch ? esc(b.batch.name) + '<br><small>' + esc(b.batch.ids.length ? batchState(b.batch) : 'No releases in it yet') + '</small>' : 'None open') + '</dd></div>' +
    '<div><dt>Waits for you</dt><dd>' + (waits.length ? '<b>' + waits.join(', ') + '</b>' : 'Nothing') + (b.decide ? '<br><small>' + plural(b.decide, 'finding') + ' to decide</small>' : '') + '</dd></div>' + (b.due ? '<div><dt>Next date</dt><dd>' + esc(day(b.due + 'T12:00:00')) + '</dd></div>' : '') + '</dl>' +
    '<div class="acts"><a class="btn primary" href="' + href('home', b.id) + '">Open</a><button data-act="starter-copy" data-id="' + esc(b.id) + '">Copy starter prompt</button></div></article>';
}

function buildStripCard(b) {
  const m = models[b.id], waits = [m.checks.length ? m.checks.length + ' to check' : '', m.open.length ? plural(m.open.length, 'question') : '', m.myTasks.length ? plural(m.myTasks.length, 'task') : '', b.accept.length ? plural(b.accept.length, 'batch', 'batches') + ' to accept' : ''].filter(Boolean);
  const head = '<div class="strip-head"><div><h3><a class="strong" href="' + href('home', b.id) + '">' + esc(b.name) + '</a></h3>' + (b.goal ? '<p class="soft">' + esc(b.goal) + '</p>' : '') + '</div><div class="acts"><a class="btn primary" href="' + href('home', b.id) + '">Open</a><button data-act="starter-copy" data-id="' + esc(b.id) + '">Copy starter prompt</button></div></div>';
  return inBuild(b.id, () => buildStrip(m, {head, cls: 'build-strip', waits: b.n, waitsText: waits.join(', ') + (b.decide ? (waits.length ? '. ' : '') + plural(b.decide, 'finding') + ' to decide' : '') + (b.due ? (waits.length || b.decide ? '. ' : '') + 'Next date ' + esc(day(b.due + 'T12:00:00')) : '')}));
}
const ideaById = id => { const d = T.raw.get('ideas/' + id); return d && typeof d.name === 'string' ? {...d, id, name: textOf(d.name, 80), line: textOf(d.line), stage: STAGES.includes(d.stage) ? d.stage : 'Idea'} : null; };
const allIdeas = () => T.raw.ids('ideas/').map(ideaById).filter(Boolean).sort((a, b) => STAGES.indexOf(b.stage) - STAGES.indexOf(a.stage) || String(a.addedAt || '').localeCompare(String(b.addedAt || '')));
function ideaForm(i) {
  return '<form class="source source-form" data-form="idea" id="idea-form"><h3>' + (i ? 'Edit the idea' : 'Add an idea') + '</h3><div class="form-grid"><label>Name<input id="idea-name" maxlength="80" autocomplete="off" value="' + esc(i?.name || '') + '"></label><label>Stage<select id="idea-stage">' + STAGES.map(s => '<option' + ((i?.stage || 'Idea') === s ? ' selected' : '') + '>' + s + '</option>').join('') + '</select></label></div>' +
    '<label>In one line<input id="idea-line" maxlength="400" autocomplete="off" placeholder="What it is and why" value="' + esc(i?.line || '') + '"></label><div class="acts"><button class="primary">Save</button><button type="button" data-act="idea-cancel">Cancel</button></div></form>';
}
function ideasList() {
  const all = allIdeas(), on = all.filter(i => !i.archived), gone = all.filter(i => i.archived), btn = (act, i, text) => '<button class="small" data-act="' + act + '" data-id="' + esc(i.id) + '">' + text + '</button>';
  return '<section class="wrap ov"><div class="head"><h2>Ideas</h2>' + (ideaEdit ? '' : '<button data-act="idea-new">Add an idea</button>') + '</div><p class="soft">Things you think about building.</p>' + (ideaEdit && !ideaEdit.id ? ideaForm(null) : '') +
    (on.length ? '<ul class="rows">' + on.map(i => ideaEdit?.id === i.id ? '<li>' + ideaForm(i) + '</li>' : '<li class="task-row idea"><div class="row-main"><b>' + esc(i.name) + '</b> <span class="pill' + (i.stage === 'Ready' ? ' done' : i.stage === 'Thinking' ? ' build' : '') + '">' + i.stage + '</span>' + (i.line ? '<p>' + esc(i.line) + '</p>' : '') + '</div><div class="row-end">' + btn('idea-build', i, 'Turn into a build') + btn('idea-edit', i, 'Edit') + btn('idea-archive', i, 'Archive') + '</div></li>').join('') + '</ul>' : ideaEdit ? '' : '<p>No ideas yet.</p>') +
    (gone.length ? fold('ideas-gone', false, 'Archived ideas (' + gone.length + ')', '<ul class="plain">' + gone.map(i => '<li>' + esc(i.name) + (i.build && info(i.build) ? ' <small>It is a build now.</small>' : '') + ' ' + btn('idea-back', i, 'Bring back') + '</li>').join('') + '</ul>', 'group') : '') + '</section>';
}
function overviewPage() {
  const old = allBuilds().filter(b => b.archived), start = '<a class="btn primary" href="#start-build">Start New Build</a>';
  return (active.length ? '' : '<section class="turn"><div class="wrap"><h2>Welcome</h2><p class="big words">Track what you build, one step at a time.</p><p class="acts"><a class="btn primary" href="#start-build">Start New Build</a><button data-act="example-add">Show an example</button></p></div></section>') +
    (active.length ? '<section class="wrap ov"><div class="head"><h2>Builds</h2>' + start + '</div><div class="build-cards">' + active.map(buildCard).join('') + '</div></section>' + firstList() : '') + ideasList() +
    (old.length ? '<div class="wrap ov">' + fold('builds-gone', false, 'Archived builds (' + old.length + ')', '<ul class="plain">' + old.map(b => '<li><a href="' + href('home', b.id) + '">' + esc(b.name) + '</a> <button class="small" data-act="build-back" data-id="' + esc(b.id) + '">Bring back</button></li>').join('') + '</ul>', 'group') + '</div>' : '') +
    (T.local && !T.readOnly ? '<div class="wrap ov call"><p><b>Your data stays in this browser, on this computer.</b> Nobody else gets it. If you clear the browser data or move this folder, it can be lost, so save a backup often.</p><div class="acts"><button data-act="export">Save a backup</button><label class="btn">Open a backup<input id="import-2" type="file" accept=".json" hidden></label></div></div>' : '');
}
function searchBuilds() {
  const terms = searchTerms(), ideas = allIdeas().filter(i => terms.every(t => (i.name + ' ' + i.line + ' ').toLowerCase().includes(t)));
  const found = active.filter(b => !b.broken).map(b => [b, inBuild(b.id, searchIn)]).filter(x => x[1].total), total = found.reduce((n, x) => n + x[1].total, 0) + ideas.length;
  return '<div class="wrap page"><div class="head"><h2>' + (total ? plural(total, 'result') : 'No results') + '</h2><button data-act="clear-search">Clear search</button></div>' + (total ? '' : '<p>Try fewer words.</p>') +
    (ideas.length ? '<h3>Ideas</h3><ul class="rows">' + ideas.map(i => '<li><b>' + mark(i.name) + '</b><p class="snip">' + mark(i.line) + '</p></li>').join('') + '</ul>' : '') +
    found.map(([b, r]) => '<section class="found" data-build="' + esc(b.id) + '"><h2>' + esc(b.name) + ' <small>' + r.total + '</small></h2>' + r.html + '</section>').join('') + '</div>';
}

/* ---------- Start New Build and build settings ---------- */
const buildFields = (p, b = {}) => {
  const field = (id, label, hint, max = 400) => '<label>' + label + '<input id="' + p + id + '" maxlength="' + max + '" autocomplete="off" placeholder="' + esc(hint) + '" value="' + esc(b[id] || '') + '"></label>';
  return field('name', 'Name', 'For example Garden club website', 80) + field('goal', 'Goal, in one line', 'What works when it is done') + '<div class="form-grid"><label>Type<select id="' + p + 'type">' + Object.entries(TYPES).map(([k, [name]]) => '<option value="' + k + '"' + ((b.type || 'app') === k ? ' selected' : '') + '>' + name + '</option>').join('') + '</select></label>' +
    field('repo', 'GitHub address, optional', 'https://github.com/name/project') + field('folder', 'Folder on your computer, optional', 'For example C:\\projects\\garden') + (p === 'set-' ? field('check', 'Check command, optional', 'For example npm test') : '') + '</div><p class="soft">With a GitHub address, each release also gets ready prompts for the other AI tools. Without it, for ' + AI + ' only.</p>';
};
function newBuildPage() {
  return '<div class="wrap page narrow"><h2>Start New Build</h2><form class="new-build" data-form="build-new" novalidate>' + buildFields('nb-') + '<fieldset><legend>Tabs</legend><p>Home, Tasks, Batches and Releases are on. Add more if you need them. You can change this later.</p>' +
    Object.entries(MORE_TABS).map(([k, [name, line]]) => '<label class="opt"><input type="checkbox" id="nb-tab-' + k + '"><span><b>' + name + '</b><br>' + line + '</span></label>').join('') + '</fieldset><div class="acts"><button class="primary">Create the build</button><a class="btn" href="#overview" data-act="build-cancel">Cancel</a></div></form></div>';
}
function setupPage() {
  const b = S, text = starterPrompt(b);
  return '<div class="wrap page narrow"><h2>Build settings</h2><form class="new-build" data-form="build-save" novalidate>' + buildFields('set-', b) + '<div class="acts"><button class="primary">Save</button></div></form>' +
    '<section><h3>Tabs</h3><p class="soft">Home, Tasks, Batches and Releases are always on. A hidden tab keeps its data.</p>' + tabRows() + '</section>' +
    '<section><h3>Starter prompt</h3><p>Paste it in a new ' + AI + ' session. ' + (T.local ? 'It tells ' + AI + ' about this build and what a card needs. ' + AI + ' can not read this page, so it gives you the text to add.' : 'It tells ' + AI + ' where the data is, what a card needs and how to write to it.') + '</p><div class="acts"><button class="primary" data-act="starter-copy" data-id="' + esc(b.id) + '">Copy starter prompt</button></div>' + fold('starter', false, 'Read the prompt', '<pre>' + esc(text) + '</pre>') + '</section>' +
    (b.archived ? '' : '<section><h3>Archive</h3>' + (archiveAsk ? '<div class="call" role="alertdialog" aria-label="Archive this build"><p>Archive <b>' + esc(b.name) + '</b>? It leaves the main tabs. Nothing is deleted, and you can bring it back from Overview.</p><div class="acts"><button class="primary" id="archive-yes" data-act="build-archive">Archive</button><button data-act="archive-no">Keep it</button></div></div>' : '<p>The build leaves the main tabs. Nothing is deleted, and it can come back.</p><div class="acts"><button data-act="archive-ask">Archive this build</button></div>') + '</section>') + '</div>';
}
/* Reads the shared fields of both forms. Returns null after it says what is wrong. */
function readBuild(p) {
  const bad = (id, text) => { toast('Not saved. ' + text); document.getElementById(p + id)?.focus(); return null; };
  const d = Object.fromEntries(['name', 'goal', 'type', 'repo', 'folder', ...(p === 'set-' ? ['check'] : [])].map(k => [k, val(p + k)]));
  if (!d.name) return bad('name', 'Write a name.');
  for (const k of ['name', 'goal', 'folder', 'check']) { const s = secretIn(d[k] || '', true); if (s) return bad(k, s + ' Keep it in your password manager.'); }
  if (d.repo) { d.repo = safeRepo(d.repo); if (!d.repo) return bad('repo', 'Write the address as https://github.com/name/project.'); }
  if (allBuilds().some(b => b.name.toLowerCase() === d.name.toLowerCase() && (p === 'nb-' || b.id !== T.cur))) return bad('name', 'Another build has that name.');
  return d;
}
function newBuildId(name) {
  return BT.buildId(name, allBuilds().map(b => b.id));
}
/* Writes the first documents of a build. docs = {'plan/R1': {...}}. */
function makeBuild(id, settings, docs = {}) {
  const time = now(), all = {'meta/runsheet': {batches: [{name: 'Batch 1', goal: '', ids: []}]}, 'meta/seen': {at: time, items: {}, batches: {'Batch 1': '|'}, questions: {}}, ...docs};
  if (!setBuild(id, d => { Object.assign(d, settings, {addedAt: time}); })) return false;
  for (const [path, value] of Object.entries(all)) T.raw.commit(T.path(path, id), d => { Object.assign(d, JSON.parse(JSON.stringify(value))); });
  return true;
}

/* ---------- what only a new build has on its pages ---------- */
const addButton = (act, text, open) => S.root || open ? '' : '<button class="primary" data-act="' + act + '">' + text + '</button>';
const nextBatchName = () => 'Batch ' + (Math.max(S.root ? 2 : 0, ...M.batches.map(b => Number(b.name.match(/^batch\s+(\d+)/i)?.[1] || 0))) + 1);
function firstSteps() {
  if (S.root || M.items.length) return '';
  return '<section class="wrap first"><h2>Start here</h2><ol class="sentences"><li><b>Add releases.</b> A release is one piece of work that you can check by yourself.</li><li><b>Fill Batch 1.</b> A batch is the set of releases that you do next.</li><li><b>Start the batch.</b> The page gives you a prompt to paste in ' + AI + '.</li></ol><div class="acts"><button class="primary" data-act="rel-new">Add a release</button><button data-act="starter-copy" data-id="' + esc(S.id) + '">Copy starter prompt</button><small>The starter prompt lets ' + AI + ' help you to make the plan.</small></div></section>';
}
const emptyReleases = () => S.root ? '<p>No releases yet.</p>' : relEdit ? '' : '<p>No releases yet. Add the first piece of work that you can check by yourself.</p>';
const batchTools = b => '<div class="acts"><button data-act="rel-new" data-batch="' + esc(b.name) + '">Add a release</button>' + (!b.ids.length && M.batches.length > 1 ? '<button data-act="batch-remove" data-i="' + b.index + '">Remove this batch</button>' : '') + (b.ids.length ? '' : '<small>This batch is empty.</small>') + '</div>';
function promptHelp(i, b, many) {
  if (S.root) return '';
  const need = PROMPTS.missing(i);
  return (need.length ? '<div class="call"><p><b>Add ' + joinWords(need) + ' first.</b> The prompts below use it.</p><div class="acts"><button data-act="rel-edit" data-id="' + esc(i.id) + '">Fill in the card</button></div></div>' : '') +
    (many ? '<p>' + (PROMPTS.own(b) ? 'Copy the prompts from top to bottom. Paste each one in ' + PROMPTS.names[b] + '. ' + AI + ' does only the last step.' : 'Copy the prompt and paste it in ' + AI + '. It does all the work.') + '</p>' : '<p class="soft">Add a GitHub address in <a href="' + href('setup') + '">Build settings</a> to get ready prompts for the other AI tools too.</p>');
}
const REL_FIELDS = ['rel-title', 'rel-goal', 'rel-check', 'rel-category', 'rel-size', 'rel-gate', 'rel-batch', 'rel-needs', 'rel-decided', 'rel-parts', 'rel-files', 'rel-tests'];
const choices = (list, on) => list.map(([v, w]) => '<option value="' + esc(v) + '"' + (v === on ? ' selected' : '') + '>' + esc(w) + '</option>').join('');
function relForm() {
  const i = relEdit.id ? M.by[relEdit.id] : null, f = (...keys) => { for (const k of keys) { const v = i?.fields[k]; if (v) return Array.isArray(v) ? v.join('\n') : String(v); } return ''; };
  const area = (id, label, value, rows, hint) => '<label>' + label + '<textarea id="' + id + '" rows="' + rows + '" maxlength="4000" placeholder="' + esc(hint) + '">' + esc(value) + '</textarea></label>';
  const cats = [...new Set([...Object.keys(S.categories), ...(i ? [i.category] : [])])], open = M.batches.filter(b => !b.finished);
  return '<form class="source source-form" id="rel-form" data-form="release" novalidate><h3>' + (i ? 'Edit ' + esc(show(i.id)) : 'Add a release') + '</h3><p class="soft">One piece of work that you can check by yourself.</p><label>Release<input id="rel-title" maxlength="140" autocomplete="off" placeholder="For example Contact page" value="' + esc(i?.title || '') + '"></label>' +
    area('rel-goal', 'Goal', f('Goal', 'Fix'), 2, 'What works when it is done') + area('rel-check', 'How to check it', f('How to check it'), 2, 'What you do, and what you must see') + '<div class="form-grid"><label>Category<select id="rel-category">' + choices(cats.map(c => [c, c]), i?.category || cats[0]) + '</select></label><label>Size<select id="rel-size">' + choices([['S', 'Small'], ['M', 'Medium'], ['L', 'Large']], i?.size || 'S') + '</select></label>' +
    '<label>Type<select id="rel-gate">' + choices([['Required', 'Required'], ['Later', 'Later']], i?.gate || 'Required') + '</select></label>' + (i ? '' : '<label>Batch<select id="rel-batch">' + choices([...open.map(b => [b.name, b.name]), ['', 'No batch']], relEdit.batch ?? open[0]?.name ?? '') + '</select></label>') +
    '<label>Needs first, optional<input id="rel-needs" autocomplete="off" placeholder="Codes, for example R1, R2" value="' + esc(i?.dependencies.join(', ') || '') + '"></label></div>' +
    '<details class="more-fields" data-key="rel-more"' + (isOpen('rel-more', !!relEdit.more) ? ' open' : '') + '><summary>Details for the builder prompts, optional</summary><p class="soft">The page puts these in the ready prompts' + ' for ' + joinWords(Object.values(PROMPTS.names)) + '. You do not write a prompt.</p>' + area('rel-parts', 'Parts, one on each line', PROMPTS.parts && i && (i.fields.Parts || i.fields['Build task']) ? PROMPTS.parts(i).join('\n') : '', 3, 'First part\nSecond part') + area('rel-files', 'Files it may change', f('Files'), 2, 'src/contact.html, src/contact.css') + area('rel-tests', 'Test files', f('Tests'), 1, 'test/contact.test.js') + area('rel-decided', 'Decided already', f('Decided', 'Settled'), 2, 'Choices that the builder must keep') + '</details>' +
    (relEdit.ask ? '<div class="call bad" role="alertdialog" aria-label="Remove this release"><p>Remove this release from the plan?</p><div class="acts"><button type="button" class="primary" data-act="rel-remove-yes">Remove</button><button type="button" data-act="rel-remove-no">Keep it</button></div></div>' : '<div class="acts"><button class="primary">Save</button><button type="button" data-act="rel-cancel">Cancel</button>' + (i ? '<button type="button" data-act="rel-remove">Remove</button>' : '') + '</div>') + '</form>';
}
function relOpen(edit) {
  if (relEdit) { toast('Save or cancel the open form first.'); } else { drop(...REL_FIELDS); relEdit = edit; }
  query = $('#search').value = '';
  const go = () => { $('#rel-form')?.scrollIntoView({block: 'start'}); $(edit.more ? '#rel-files' : '#rel-title')?.focus({preventScroll: true}); };
  if (page === 'releases' && !card) { draw(); go(); } else { page = 'releases'; location.hash = hashOf('releases'); setTimeout(go, 60); }
}
/* True if a needs b, also through other releases. */
const needsIt = (a, b, seen = new Set()) => a === b || (!seen.has(a) && !!seen.add(a) && !!M.by[a]?.dependencies.some(d => needsIt(d, b, seen)));
function relSave() {
  const old = relEdit.id ? M.by[relEdit.id] : null, bad = (el, text) => { toast('Not saved. ' + text); document.getElementById(el)?.focus(); };
  if (!val('rel-title')) return bad('rel-title', 'Write the name of the release.');
  for (const el of REL_FIELDS) for (const line of val(el).split('\n')) { const s = secretIn(line, true); if (s) return bad(el, s + ' Keep it in your password manager.'); }
  const codes = val('rel-needs').split(/[\s,]+/).filter(Boolean), needs = [...new Set(codes.map(c => Object.keys(M.by).find(id => id.toLowerCase() === c.toLowerCase()) || ''))], lost = codes.find(c => !Object.keys(M.by).some(id => id.toLowerCase() === c.toLowerCase()));
  if (lost) return bad('rel-needs', 'There is no release ' + lost + '.');
  if (old && needs.some(n => needsIt(n, old.id))) return bad('rel-needs', 'A release can not wait for itself.');
  const id = old?.id || 'R' + (Math.max(0, ...T.ids('plan').map(x => Number(/^R(\d+)$/.exec(x)?.[1] || 0))) + 1), parts = val('rel-parts').split('\n').map(x => x.trim().replace(/^\d+\.\s+/, '')).filter(Boolean), batch = old ? '' : val('rel-batch');
  const values = {title: val('rel-title'), category: val('rel-category'), size: val('rel-size'), gate: val('rel-gate'), dependencies: needs}, fields = {Goal: val('rel-goal'), 'How to check it': val('rel-check'), Decided: val('rel-decided'), Files: val('rel-files'), Tests: val('rel-tests'), Parts: parts.map((p, n) => (n + 1) + '. ' + p).join('\n')};
  const order = Math.max(0, ...M.items.map(i => Number(i.order) || 0)) + 1;
  if (!T.commit('plan/' + id, d => { Object.assign(d, values); d.fields = {...d.fields, ...fields}; delete d.fields.Fix; delete d.fields['Build task']; delete d.fields.Settled; if (!old) { d.order = order; d.added = today(); } })) return toast('Not saved. Reload the page and try again.');
  if (!old) { if (batch) setRun(d => { const b = d.batches.find(x => x.name === batch); if (b) auPlace(b.ids ??= [], id, x => x === id ? needs : M.by[x]?.dependencies || []); }); setItem(id, d => { d.review = {state: 'reviewed', at: now()}; }); }
  relEdit = null; drop(...REL_FIELDS); draw(); toast(show(id) + ' is saved' + (batch ? ' in ' + shortBatch(batch) : '') + '.');
}
function askForm() {
  return '<form class="source source-form" data-form="ask" novalidate><h3>Add a question</h3><label>Question<input id="ask-title" maxlength="300" autocomplete="off" placeholder="What must be decided"></label><label>Why it matters, optional<textarea id="ask-why" rows="2" maxlength="2000"></textarea></label><div class="form-grid"><label>Choices, one on each line, optional<textarea id="ask-options" rows="3" maxlength="2000"></textarea></label><label>Release, optional<select id="ask-release">' + choices([['', 'None'], ...M.order.map(i => [i.id, show(i.id) + ' ' + i.name])], '') + '</select></label><label>Group<select id="ask-group">' + choices(Object.entries(ASK_GROUPS).filter(([k]) => k !== 'blocker').map(([k, [name]]) => [k, name]), 'planning') + '</select></label></div><div class="acts"><button class="primary">Save</button><button type="button" data-act="ask-cancel">Cancel</button></div></form>';
}
function findForm() {
  return '<form class="source source-form" data-form="finding" novalidate><h3>Add a finding</h3><label>Finding<input id="find-title" maxlength="140" autocomplete="off" placeholder="What is wrong"></label><div class="form-grid"><label>Rating<select id="find-rate">' + choices(Object.entries(AU_RATE), 'must') + '</select></label><label>Area<select id="find-area">' + choices(Object.keys(S.categories).map(c => [c, c]), '') + '</select></label><label>Kind<select id="find-kind">' + choices(Object.entries(AU_KIND), 'fix') + '</select></label><label>Size<select id="find-size">' + choices([['S', 'Small'], ['M', 'Medium'], ['L', 'Large']], 'S') + '</select></label></div>' +
    '<label>What you saw<textarea id="find-found" rows="2" maxlength="2000"></textarea></label><label>What to do<textarea id="find-fix" rows="2" maxlength="2000"></textarea></label><div class="acts"><button class="primary">Save</button><button type="button" data-act="find-cancel">Cancel</button></div></form>';
}
const FORM_FIELDS = {ask: ['ask-title', 'ask-why', 'ask-options', 'ask-release', 'ask-group'], find: ['find-title', 'find-rate', 'find-area', 'find-kind', 'find-size', 'find-found', 'find-fix'], idea: ['idea-name', 'idea-line', 'idea-stage'], nb: ['nb-name', 'nb-goal', 'nb-type', 'nb-repo', 'nb-folder', 'nb-tab-questions', 'nb-tab-sources', 'nb-tab-audit'], set: ['set-name', 'set-goal', 'set-type', 'set-repo', 'set-folder', 'set-check']};
const secretField = ids => { for (const id of ids) for (const line of val(id).split('\n')) { const s = secretIn(line, true); if (s) { toast('Not saved. ' + s + ' Keep it in your password manager.'); document.getElementById(id)?.focus(); return true; } } return false; };
const nextCode = (col, letter) => letter + (Math.max(0, ...T.ids(col).map(x => Number(new RegExp('^' + letter + '(\\d+)$').exec(x)?.[1] || 0))) + 1);

/* ---------- backup ---------- */
/* One file: {app: 'build-tracker', version: 2, savedAt, data: {full path: document}}. */
async function saveBackup() {
  const data = JSON.stringify({app: 'build-tracker', version: 2, savedAt: now(), data: Object.fromEntries(T.raw.paths().sort().map(p => [p, T.raw.get(p)]))}, null, 1), filename = 'build-tracker-backup-' + today() + '.json';
  try {
    if (T.downloads) await T.downloads.save({filename, data});
    else if (!window.claude) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], {type: 'application/json'})); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
    else throw 0;
    toast('Backup saved.');
  } catch { toast(await copy(data) ? 'Backup copied. Paste it into a .json file to keep it.' : 'The backup was not saved.'); }
}
const {plainObject} = BT;
/* Checks a backup file and says what it will do. A file with one wrong path is refused as a whole. */
function readBackup(raw) {
  if (!window.OWN && BT.isOldBackup(raw)) {
    const r = BT.convertOldBackup(raw, allBuilds().map(b => b.id));
    return {docs: Object.entries(r.docs).sort((a, b) => a[0].split('/').length - b[0].split('/').length), what: 'It is from the first Build Tracker Template. It becomes the new build ' + r.name + '. Everything else stays. ' + r.notes.join(' ')};
  }
  if (raw?.version === 1 && plainObject(raw.items) && window.OWN) return {old: raw, what: 'It replaces the saved progress of ' + info(OWN.id).name + '.'};
  if (raw?.app !== 'build-tracker' || raw.version !== 2 || !plainObject(raw.data)) throw 0;
  const id = '[A-Za-z0-9][\\w.~:@+-]*', kinds = '(' + T.kinds.join('|') + ')', shared = new RegExp('^((builds|ideas)/[A-Za-z0-9][\\w-]*|builds/[A-Za-z0-9][\\w-]*/data/' + kinds + '\\.' + id + ')$'), rootPath = new RegExp('^' + kinds + '/' + id + '$');
  const all = Object.entries(raw.data);
  if (!all.every(([p, v]) => (shared.test(p) || rootPath.test(p)) && plainObject(v))) throw 0;
  const docs = all.filter(([p]) => window.OWN || shared.test(p)).sort((a, b) => a[0].split('/').length - b[0].split('/').length), n = docs.filter(([p]) => /^builds\/[^/]+$/.test(p)).length, ideas = docs.filter(([p]) => p.startsWith('ideas/')).length, left = all.length - docs.length;
  return {docs, what: 'It has ' + plural(n, 'build') + ' and ' + plural(ideas, 'idea') + '. It replaces what has the same name here. Everything else stays.' + (left ? ' ' + plural(left, 'document') + ' of a build that this copy does not have ' + (left === 1 ? 'is' : 'are') + ' left out.' : '')};
}
const replaceWith = value => d => { for (const k of Object.keys(d)) delete d[k]; Object.assign(d, JSON.parse(JSON.stringify(value))); };
function openBackup() {
  const {docs, old} = pendingImport; pendingImport = null;
  let ok = true;
  if (old) {
    const put = (path, value) => { ok = T.raw.commit(path, replaceWith(value)) && ok; }, known = new Set(inBuild(OWN.id, () => T.plan.map(i => i.id))), {steps, ...run} = old.runSheet || {};
    for (const [id, v] of Object.entries(old.items)) if (known.has(id)) put('progress/' + id, v);
    for (const [id, v] of Object.entries(steps || {})) put('steps/' + id, v);
    if (Array.isArray(run.batches)) put('meta/runsheet', run);
    if (old.weights && Object.keys(old.weights).length) put('meta/weights', {values: old.weights});
    for (const k of ['review', 'settings', 'personal', OWN.grades.doc.slice(5)]) if (old[k] && Object.keys(old[k]).length) put('meta/' + k, old[k]);
    for (const col of ['questions', 'sources', 'tasks', 'audit']) for (const [id, v] of Object.entries(old[col] || {})) put(col + '/' + id, v);
    if (old.auditInfo) put('meta/audit', old.auditInfo);
  } else for (const [path, value] of docs) ok = T.raw.commit(path, replaceWith(value)) && ok;
  draw(); toast(ok ? 'The backup is open.' : 'Not opened. This page can not save now.');
}

/* ---------- the example ---------- */
function exampleDocs() {
  const at = now(), rel = (title, category, size, order, goal, check, extra = {}) => ({title, category, size, gate: 'Required', order, dependencies: [], added: today(), fields: {Goal: goal, 'How to check it': check, ...extra.fields}, ...(extra.needs ? {dependencies: extra.needs} : {})}), seen = {state: 'reviewed', at};
  return {
    'plan/R1': rel('Home page with the next event', 'Pages', 'S', 1, 'A visitor sees the next event first.', 'Open the site. The next event is at the top.'),
    'plan/R2': rel('Event list', 'Pages', 'M', 2, 'All events of the year are on one page.', 'Open Events. You see 12 events, the next one first.', {needs: ['R1'], fields: {Parts: '1. Show the list\n2. Sort by date', Files: 'src/events.html, src/events.js'}}),
    'plan/R3': rel('Form to join the club', 'Content', 'M', 3, 'A person can ask to join.', 'Send the form with a test name. You see a thank-you text.', {needs: ['R1']}),
    'plan/R4': rel('Look on a phone', 'Look and feel', 'S', 4, 'Each page is easy to read on a phone.', 'Open each page on a phone. Nothing is cut off.', {needs: ['R2', 'R3']}),
    'progress/R1': {status: 'Done', closedOut: {at, by: 'the owner'}, evidence: 'Opened on a laptop and a phone. The next event shows first.', review: seen},
    'progress/R2': {status: 'Needs your check', evidence: '12 events show, in order. 6 tests passed, 0 failed.', review: seen, check: {where: 'Events page', do: ['Open Events.', 'Look at the first event.'], see: '12 events, and the next one is first.'}},
    'progress/R3': {status: 'Building', review: seen}, 'progress/R4': {review: seen},
    'questions/Q1': {num: 'Q1', title: 'Who gets the form to join?', why: 'The form must send the request to one person.', release: 'R3', options: [{key: 'A', text: 'The chair of the club'}, {key: 'B', text: 'A shared mailbox'}], recommended: 'B', askedAt: at},
    'tasks/photos': {title: 'Choose five photos', why: 'The home page needs them.', steps: [{text: 'Pick the photos', done: true}, {text: 'Ask the people in them', done: false}], links: [], owner: 'you', due: later(5), high: false, type: 'Other', status: 'doing', notes: [], addedAt: at, addedBy: 'you'},
    'meta/runsheet': {batches: [{name: 'Batch 1 · First pages', goal: 'Visitors find the next event.', ids: ['R1', 'R2'], startedAt: at}, {name: 'Batch 2 · Join and phone', goal: 'People can join, also from a phone.', ids: ['R3', 'R4']}]}
  };
}

/* ---------- clicks and forms ---------- */
const moreActions = {
  'tabs-open'() { tabsOpen = !tabsOpen; draw(); if (tabsOpen) scrollTo(0, 0); $('#st-add')?.focus({preventScroll: true}); },
  'tab-set'(t) {
    const {tab: name, to} = t.dataset, label = name === 'audit' ? S.auditLabel : name === 'sources' ? S.sourcesLabel : MORE_TABS[name][0], before = [...S.tabs];
    if (!setBuild(T.cur, d => { const list = new Set(Array.isArray(d.tabs) ? d.tabs : before); if (to === 'on') list.add(name); else list.delete(name); d.tabs = Object.keys(MORE_TABS).filter(k => list.has(k)); })) return;
    toast(to === 'on' ? label + ' is added.' : label + ' is hidden. Its data stays.');
    if (to === 'off' && page === name) location.hash = hashOf('home'); else draw();
  },
  async 'starter-copy'(t) { toast(await copy(starterPrompt(info(t.dataset.id))) ? 'Copied. Paste it in a new ' + AI + ' session.' : 'The copy did not work. Open Build settings and copy the text there.'); },
  'ask-show'(t) { ui.open['qa-' + t.dataset.id] = true; ui.askView = ''; remember(); const id = 'ask-' + t.dataset.id, go = () => document.getElementById(id)?.scrollIntoView({block: 'start'}); location.hash = hashOf('questions'); setTimeout(go, 60); },
  'idea-new'() { drop(...FORM_FIELDS.idea); ideaEdit = {id: ''}; draw(); $('#idea-name')?.focus(); },
  'idea-edit'(t) { drop(...FORM_FIELDS.idea); ideaEdit = {id: t.dataset.id}; draw(); $('#idea-name')?.focus(); },
  'idea-cancel'() { drop(...FORM_FIELDS.idea); ideaEdit = null; draw(); },
  'idea-archive'(t) { if (T.raw.commit('ideas/' + t.dataset.id, d => { d.archived = true; })) toast('The idea is archived. You can bring it back.'); },
  'idea-back'(t) { if (T.raw.commit('ideas/' + t.dataset.id, d => { delete d.archived; delete d.build; })) toast('The idea is back.'); },
  'idea-build'(t) { const i = ideaById(t.dataset.id); if (!i) return; drop(...FORM_FIELDS.nb); drafts['nb-name'] = i.name; drafts['nb-goal'] = i.line; fromIdea = i.id; location.hash = 'start-build'; },
  'build-cancel'() { drop(...FORM_FIELDS.nb); fromIdea = ''; },
  'archive-ask'() { archiveAsk = true; draw(); $('#archive-yes')?.focus(); },
  'archive-no'() { archiveAsk = false; draw(); },
  'build-archive'() { const b = S; archiveAsk = false; if (setBuild(b.id, d => { d.archived = true; d.archivedAt = now(); })) { toast(b.name + ' is archived. You can bring it back from Overview.'); location.hash = 'overview'; } },
  'build-back'(t) { const b = info(t.dataset.id); if (setBuild(b.id, d => { d.archived = false; delete d.archivedAt; })) toast(b.name + ' is back.'); },
  'example-add'() { if (info('example')) { location.hash = hashOf('home', 'example'); return; } if (makeBuild('example', {name: 'Example: Garden club website', goal: 'A small site where people find events and join the club.', type: 'website', tabs: ['questions'], example: true}, exampleDocs())) location.hash = hashOf('home', 'example'); },
  'example-remove'() { if (!S.example) return; const id = T.cur; location.hash = 'overview'; switchBuild(''); page = 'overview'; places.delete(id); T.removeBuild(id); toast('The example is removed.'); },
  'rel-new'(t) { relOpen({id: '', batch: t.dataset.batch}); },
  'rel-edit'(t) { const id = t.dataset.id, more = t.closest('.call') !== null; if (more && !relEdit) ui.open['rel-more'] = true; relOpen({id, more: more && PROMPTS.missing(M.by[id]).length === 1 && !PROMPTS.files(M.by[id]).length}); },
  'rel-cancel'() { relEdit = null; drop(...REL_FIELDS); draw(); },
  'rel-remove'() { relEdit.ask = true; draw(); $('[data-act=rel-remove-yes]')?.focus(); },
  'rel-remove-no'() { relEdit.ask = false; draw(); },
  'rel-remove-yes'() {
    const id = relEdit.id; if (!T.commit('plan/' + id, d => { d.deleted = true; })) return;
    setRun(d => { for (const b of d.batches) b.ids = listOf(b.ids).filter(x => x !== id); }); relEdit = null; drop(...REL_FIELDS); draw(); toast(show(id) + ' is removed.');
  },
  'batch-remove'(t) { const b = M.batches[t.dataset.i]; if (!b.ids.length && setRun(d => { d.batches = d.batches.filter(x => x.name !== b.name || listOf(x.ids).length); })) toast(b.name + ' is removed.'); },
  'ask-new'() { askEdit = true; draw(); $('#ask-title')?.focus(); },
  'ask-cancel'() { askEdit = false; drop(...FORM_FIELDS.ask); draw(); },
  'find-new'() { findEdit = true; draw(); $('#find-title')?.focus(); },
  'find-cancel'() { findEdit = false; drop(...FORM_FIELDS.find); draw(); }
};
const moreForms = {
  idea() {
    const id = ideaEdit?.id, d = {name: val('idea-name'), line: val('idea-line'), stage: val('idea-stage')}, time = now();
    if (!d.name) { toast('Not saved. Write a name.'); return $('#idea-name').focus(); }
    if (secretField(['idea-name', 'idea-line'])) return;
    if (T.raw.commit('ideas/' + (id || newTaskId(d.name)), x => { Object.assign(x, d); x.addedAt ??= time; })) { ideaEdit = null; drop(...FORM_FIELDS.idea); draw(); toast('Idea saved.'); }
  },
  'build-new'() {
    const d = readBuild('nb-'); if (!d) return;
    const id = newBuildId(d.name), tabs = Object.keys(MORE_TABS).filter(k => document.getElementById('nb-tab-' + k).checked), idea = fromIdea;
    if (!makeBuild(id, {...d, tabs})) return toast('Not saved. Reload the page and try again.');
    if (idea && ideaById(idea)) T.raw.commit('ideas/' + idea, x => { x.archived = true; x.build = id; });
    fromIdea = ''; drop(...FORM_FIELDS.nb); location.hash = hashOf('home', id); toast(d.name + ' is ready. Add the first release.');
  },
  'build-save'() { const d = readBuild('set-'); if (d && setBuild(T.cur, x => { Object.assign(x, d); })) { drop(...FORM_FIELDS.set); draw(); toast('Saved.'); } },
  release() { if (relEdit) relSave(); },
  ask() {
    const title = val('ask-title'), options = val('ask-options').split('\n').map(x => x.trim()).filter(Boolean).slice(0, 26), id = nextCode('questions', 'Q'), time = now(), why = val('ask-why'), release = val('ask-release'), group = val('ask-group') || 'planning';
    if (!title) { toast('Not saved. Write the question.'); return $('#ask-title').focus(); }
    if (secretField(['ask-title', 'ask-why', 'ask-options'])) return;
    if (T.commit('questions/' + id, d => { Object.assign(d, {num: id, title, why, release, group, options: options.map((text, n) => ({key: String.fromCharCode(65 + n), text})), askedAt: time}); })) { markSeen(d => { (d.questions ??= {})[id] = 'open'; }); askEdit = false; drop(...FORM_FIELDS.ask); draw(); toast('Question saved.'); }
  },
  finding() {
    const id = nextCode('audit', 'F'), d = {title: val('find-title'), rate: val('find-rate'), area: val('find-area'), kind: val('find-kind'), size: val('find-size'), found: val('find-found'), fix: val('find-fix'), effect: '', proof: '', relation: 'new', order: Number(id.slice(1)), addedAt: now()};
    if (!d.title) { toast('Not saved. Write the finding.'); return $('#find-title').focus(); }
    if (secretField(['find-title', 'find-found', 'find-fix'])) return;
    if (T.commit('audit/' + id, x => { Object.assign(x, d); })) { findEdit = false; drop(...FORM_FIELDS.find); draw(); toast('Finding saved.'); }
  }
};
