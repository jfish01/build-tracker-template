'use strict';
/* Required Actions: one list of everything that waits for the owner. It makes no data of its own. It reads:
   - tasks of the owner. t.type gives the word on the row. t.release or t.blocks gives the batch.
       t.blocks = 'Batch 6'  this batch can not be built well until the task is done
       t.after = [task ids]  these tasks come first, so this one waits
       a step can have link {label, url}, and copy ['text to paste']. Each task has 4 to 6 steps that say where to click.
       t.type = 'Approval', t.reply = the words to send, t.thread = {label, url}  a yes that a Claude session waits for
   - open questions, one row for each batch
   - batches that can start or can be accepted, and releases to check
   "Do first" = it blocks the batch that is in work or next, or it is late or due in two days. */
const ACT_KIND = {'Account or key': 'Set up', Test: 'Test', Decision: 'Decide', Approval: 'Approve'};
const ACT_GROUPS = [
  ['first', 'Do first', 'It blocks a build, or the date is near.'],
  ['wait', 'Can wait', 'Nothing stops if you do these later.'],
  ['check', 'Releases to check', 'The build goes on without these checks. A batch is finished only after them.'],
  ['later', 'Not yet', 'These wait for a date, or for another action on this page.']];
const actBatch = name => M.batches.find(b => b.name === name || shortBatch(b.name) === name);
const actNext = () => M.batches.find(b => b.ids.length && !b.begun);
const needWords = b => !b || b.finished ? '' : !b.begun && b === actNext() ? 'Needed to start ' + shortBatch(b.name) : actStops(b) ? 'Blocks ' + shortBatch(b.name) : '';
/* The link and the text to copy below one step. */
const stepTools = s => { const u = webLink(s.link?.url), c = listOf(s.copy); return u || c.length ? '<div class="step-tools">' + c.map(x => '<div class="code-line"><code>' + esc(x) + '</code><button class="small" data-act="act-copy">Copy</button></div>').join('') + (u ? '<a class="btn small" target="_blank" rel="noopener noreferrer" href="' + esc(u) + '">Open ' + esc(s.link.label || hostOf(u)) + '</a>' : '') + '</div>' : ''; };
const actStops = b => !!b && !b.finished && (b === actNext() || b.list.some(i => i.status === 'Building'));

/* All rows of the build on the screen, first the most urgent. */
function actionRows() {
  const out = [], next = actNext(), planned = M.batches.some(b => b.plannedAt), building = M.batches.some(b => b.list.some(i => i.status === 'Building'));
  const near = later(2);
  for (const t of M.tasks) {
    if (t.owner !== 'you' || t.status === 'done') continue;
    const blocks = actBatch(t.blocks), rel = M.by[t.release], b = blocks || (rel && inBatch(rel)), stops = actStops(blocks);
    const step = t.steps.find(s => !s.done), n = t.steps.filter(s => s.done).length, first = listOf(t.after).map(taskById).filter(x => x && !x.removed && x.status !== 'done'), asleep = isAsleep(t) || t.status === 'waiting' || !!first.length;
    const old = rel?.status === 'Done' && t.addedAt && doneDate(rel) > t.addedAt;
    out.push({key: 'task-' + t.id, group: !asleep && (stops || (t.due && t.due <= near)) ? 'first' : asleep ? 'later' : 'wait', kind: ACT_KIND[t.type] || 'Do', title: t.title, stops, before: blocks && !blocks.begun, high: t.high, due: t.due, dueHtml: dueWords(t),
      pill: stops ? needWords(b) : blocks ? 'Before ' + shortBatch(b.name) : b ? shortBatch(b.name) : '',
      line: t.status === 'waiting' ? 'Waits for: ' + (t.waitFor || 'something else') : isAsleep(t) ? 'Hidden until ' + day(t.snooze + 'T12:00:00') : first.length ? 'Do this first: ' + first.map(x => x.title).join('. ') : t.type === 'Approval' ? t.why || '' : step ? 'Next: ' + step.text : t.why || '',
      facts: [t.steps.length > 1 ? n + ' of ' + t.steps.length + ' steps done' : '', old ? show(rel.id) + ' is Done. Is this still needed?' : ''].filter(Boolean),
      body: () => (t.type === 'Approval' ? actReply(t) : '') + taskBody(t)});
  }
  const byBatch = new Map();
  for (const q of M.open) { const b = M.by[q.release] && inBatch(M.by[q.release]) || null; byBatch.set(b, [...(byBatch.get(b) || []), q]); }
  for (const [b, found] of byBatch) {
    const list = [...found].sort((x, y) => String(x.num || x.id).localeCompare(String(y.num || y.id), undefined, {numeric: true}));
    const stops = actStops(b);
    out.push({key: 'ask-' + (b ? b.name : 'all'), before: b && !b.begun, group: stops ? 'first' : 'wait', kind: 'Answer', title: 'Answer ' + plural(list.length, 'question') + (b ? ' for ' + b.name : ''), stops, order: b ? b.index : -1,
      pill: stops ? needWords(b) : b && !b.begun ? 'Before ' + shortBatch(b.name) : b ? shortBatch(b.name) : '',
      line: list.length > 6 ? list.slice(0, 1).concat(list.slice(-1)).map(q => q.num || q.id).join(' to ') + '. Each one has a recommended answer.' : list.map(q => (q.num || q.id) + ' ' + (q.title || q.text)).join(' '),
      facts: [], body: () => '<p>Open a question, keep the recommended answer or choose another one, and click Send answer. This row goes away after the last answer.</p><div class="act-list">' + list.map(askRow).join('') + '</div>'});
  }
  if (next && !M.open.some(q => next.ids.includes(q.release)) && (next.plannedAt || !planned)) {
    const waits = batchWaits(next), free = !building && !waits.length;
    out.push({key: 'start-' + next.name, group: free ? 'first' : 'wait', kind: 'Start', title: 'Start ' + next.name, stops: free, order: next.index, pill: free ? 'Next batch' : '', line: waits.length ? 'It needs ' + waits.slice(0, 4).map(show).join(', ') + ' first.' : 'Its questions are answered. ' + plural(next.ids.length, 'release') + ' to build.', facts: [],
      body: () => (next.goal ? '<p>' + esc(next.goal) + '</p>' : '') + '<div class="acts"><button class="primary" data-act="start-batch" data-i="' + next.index + '">Start batch</button><button data-act="show-batch" data-i="' + next.index + '">Open the batch</button></div>'});
  }
  for (const b of M.batches) {
    if (b.allDone && !b.finished) out.push({key: 'accept-' + b.name, group: 'wait', kind: 'Accept', title: 'Accept ' + b.name, order: b.index, pill: '', line: 'Every release in it is Done.', facts: [],
      body: () => '<p>Open the batch and look at its releases. If all is good, click Accept batch.</p><div class="acts"><button class="primary" data-act="accept-batch" data-i="' + b.index + '">Accept batch</button><button data-act="show-batch" data-i="' + b.index + '">Open the batch</button></div>'});
  }
  const checks = new Map();
  for (const i of M.checks) { const b = inBatch(i); checks.set(b, [...(checks.get(b) || []), i]); }
  for (const [b, list] of [...checks].sort((x, y) => (x[0]?.index ?? 999) - (y[0]?.index ?? 999))) out.push({key: 'check-' + (b ? b.name : 'none'), group: 'check', kind: 'Check', title: 'Check ' + plural(list.length, 'release') + ' in ' + (b ? b.name : 'no batch'), order: b ? b.index : 999, pill: '', line: list.map(i => show(i.id)).join(', '), facts: [], count: list.length,
    body: () => (b ? '<div class="acts"><button class="primary" data-act="queue" data-i="' + b.index + '">Start checking</button></div>' : '') + '<ul class="rows">' + list.map(i => row(i, '', false)).join('') + '</ul>'});
  const due = x => x.due || '9999';
  return out.sort((a, b) => Number(!!b.stops) - Number(!!a.stops) || Number(!!b.before) - Number(!!a.before) || Number(!!b.high) - Number(!!a.high) || due(a).localeCompare(due(b)) || (a.order ?? 500) - (b.order ?? 500));
}
/* The box of an approval: the exact words to send, and the place to send them. The page can not give the yes itself, because a session takes a yes only from the owner's own message. */
function actReply(t) {
  const u = webLink(t.thread?.url);
  return '<div class="look"><h3>To say yes</h3><p>Send these words' + (u ? ' in ' + esc(t.thread.label || 'the thread') : '') + '.</p>' + code('reply-' + esc(t.id), t.reply || 'Yes') +
    '<div class="acts">' + (u ? '<a class="btn primary" target="_blank" rel="noopener noreferrer" href="' + esc(u) + '">Open ' + esc(t.thread.label || 'the thread') + '</a>' : '') + (t.status === 'waiting' ? '' : '<button data-act="act-sent" data-id="' + esc(t.id) + '">I sent my answer</button>') + '</div></div>';
}
function actRow(a, inPage) {
  const head = '<span class="pill act-kind">' + a.kind + '</span><span class="act-main"><b>' + esc(a.title) + '</b>' + (a.line ? '<span class="act-line">' + esc(a.line) + '</span>' : '') + (a.facts.length ? '<span class="facts">' + a.facts.map(esc).join('<i></i>') + '</span>' : '') + '</span>' +
    '<span class="act-end">' + (a.high ? '<em>High</em>' : '') + (a.dueHtml ? '<span class="facts">' + a.dueHtml + '</span>' : '') + (a.pill ? '<span class="pill ' + (a.stops ? 'check' : '') + '">' + esc(a.pill) + '</span>' : '') + '</span>';
  const key = 'act-' + a.key;
  if (!inPage) return '<li><button class="act-go' + (a.group === 'first' ? ' now' : '') + '" data-act="act-show" data-key="' + esc(key) + '">' + head + '</button></li>';
  return '<li><details class="source act' + (a.group === 'first' ? ' now' : '') + '" id="' + esc(key) + '" data-key="' + esc(key) + '"' + (isOpen(key) ? ' open' : '') + '><summary>' + head + '</summary><div class="source-body">' + (isOpen(key) ? a.body() : '') + '</div></details></li>';
}
function actGroup(g, list, inPage, key) {
  const [id, name, help] = g, rows = '<ul class="act-list">' + list.map(a => actRow(a, inPage)).join('') + '</ul>', total = list.reduce((n, a) => n + (a.count || 1), 0);
  if (id === 'first') return '<section class="act-group"><h3>' + name + (list.length ? ' ' + countMark(list.length, 'to do first') : '') + '</h3>' + (list.length ? '<p class="soft">' + help + '</p>' + rows : '<p>Nothing blocks a build.</p>') + '</section>';
  if (!list.length) return '';
  if (id === 'wait' && inPage) return '<section class="act-group"><h3>' + name + ' <small>' + total + '</small></h3><p class="soft">' + help + '</p>' + rows + '</section>';
  return fold('acts-' + id + key, false, name + ' <small>' + total + '</small>', '<p class="soft">' + help + '</p>' + rows, 'group act-group');
}
function actionsPage() {
  const all = actionRows();
  return '<div class="wrap page"><div class="head"><h2>Required Actions</h2><button data-act="task-new">Add a task</button></div>' + ACT_GROUPS.map(g => actGroup(g, all.filter(a => a.group === g[0]), true, '')).join('') + '</div>';
}
/* The same list for every build. A row opens the list of its build. */
function requiredPage() {
  const all = active.filter(b => !b.broken).map(b => [b, inBuild(b.id, actionRows)]).filter(x => x[1].length)
    .sort((x, y) => y[1].filter(a => a.stops).length - x[1].filter(a => a.stops).length);
  return '<div class="wrap page"><div class="head"><h2>Required Actions</h2><p>All builds</p></div>' + (all.length ? all.map(([b, rows]) => '<section class="act-build" data-build="' + esc(b.id) + '"><h3 class="act-name"><a href="' + href('actions', b.id) + '">' + esc(b.name) + '</a></h3>' +
    inBuild(b.id, () => ACT_GROUPS.map(g => actGroup(g, rows.filter(a => a.group === g[0]), false, '-' + b.id)).join('')) + '</section>').join('') : '<p>Nothing waits for you.</p>') + '</div>';
}
/* Overview shows only what to do first. */
function firstList() {
  const all = active.filter(b => !b.broken).map(b => [b, inBuild(b.id, actionRows).filter(a => a.group === 'first')]).filter(x => x[1].length);
  return '<section class="wrap ov"><div class="head"><h2>Do first</h2><a class="btn" href="#required-actions">All required actions</a></div>' + (all.length ? all.map(([b, rows]) => '<div data-build="' + esc(b.id) + '"><h3>' + esc(b.name) + '</h3><ul class="act-list">' + rows.map(a => inBuild(b.id, () => actRow(a, false))).join('') + '</ul></div>').join('') : '<p>Nothing blocks a build.</p>') + '</section>';
}
const actActions = {
  'ask-view'(t) { ui.askView = t.dataset.view; remember(); draw(); },
  async 'act-copy'(t) { toast(await copy(t.parentElement.querySelector('code').textContent) ? 'Copied.' : 'The copy did not work. Select the text and copy it.'); },
  'act-show'(t) {
    const key = t.dataset.key, group = t.closest('details.group')?.dataset.key.replace(/^(acts-[a-z]+)-.*/, '$1');
    ui.open[key] = true; if (group) ui.open[group] = true; remember(); query = $('#search').value = '';
    location.hash = hashOf('actions'); setTimeout(() => { const el = document.getElementById(key); el?.scrollIntoView({block: 'start'}); el?.querySelector('summary')?.focus({preventScroll: true}); }, 60);
  },
  'act-sent'(t) { if (setTask(t.dataset.id, d => { d.status = 'waiting'; d.waitFor = AI + ', to act on your answer'; })) toast('It waits for ' + AI + ' now. You find it under Not yet.'); }
};
/* The body of a row is made when it opens, so a long list stays fast. */
document.addEventListener('toggle', e => { const d = e.target; if (d.matches?.('details.act') && d.isConnected && d.open && !d.querySelector('.source-body')?.innerHTML) { ui.open[d.dataset.key] = true; remember(); draw(); } }, true);
