'use strict';
/* Run: node --test test/tracker.test.js   No packages are necessary. Each test uses its own temporary data folder. */
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const {spawnSync, spawn} = require('node:child_process');
const TOOL = path.join(__dirname, '..', 'tracker.js'), {secretIn, convertOldBackup, isOldBackup} = require('../page/shared.js');

function box(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tracker test ')), env = {...process.env, BUILD_TRACKER_DATA: path.join(dir, 'data')};
  const run = (args, input = '') => { const r = spawnSync(process.execPath, [TOOL, ...args], {env, input, encoding: 'utf8', cwd: dir}); return {ok: r.status === 0, text: r.stdout + r.stderr}; };
  const good = (args, input) => { const r = run(args, input); assert.ok(r.ok, args.join(' ') + '\n' + r.text); return r.text; };
  const get = p => JSON.parse(good(['get', p]));
  const at = p => 'builds/garden/data/' + p;
  const write = (p, data) => run(['write', at(p), '--version', String(get(at(p)).version)], JSON.stringify(data));
  const saved = (p, data) => { const r = write(p, data); assert.ok(r.ok, r.text); };
  const refused = (p, data, words) => { const before = fs.readFileSync(path.join(dir, 'data', 'tracker.json'), 'utf8'), r = write(p, data); assert.ok(!r.ok, 'It must refuse: ' + p); assert.match(r.text, words); assert.equal(fs.readFileSync(path.join(dir, 'data', 'tracker.json'), 'utf8'), before); };
  /* What the page does as the owner: it changes the file with no rules. */
  const owner = (p, change) => { const f = path.join(dir, 'data', 'tracker.json'), all = JSON.parse(fs.readFileSync(f, 'utf8')); all.rev++; all.docs[at(p)] = {v: all.rev, data: {...all.docs[at(p)]?.data, ...change}}; fs.writeFileSync(f, JSON.stringify(all)); };
  t.after(() => { run(['stop']); fs.rmSync(dir, {recursive: true, force: true, maxRetries: 5}); });
  return {dir, env, run, good, get, at, write, saved, refused, owner};
}
function garden(t) { const b = box(t); b.good(['new-build', '--name', 'Garden', '--goal', 'People find events']); b.saved('plan.R1', {title: 'Home page', size: 'S', dependencies: [], fields: {Goal: 'A visitor sees the next event.'}}); b.saved('plan.R2', {title: 'Event list', dependencies: ['R1']}); return b; }

test('a write keeps the other fields, and an old version is refused', t => {
  const b = garden(t), p = b.at('plan.R1'), first = b.get(p).version;
  b.saved('plan.R1', {fields: {Files: 'src/home.html'}});
  assert.deepEqual(b.get(p).data.fields, {Goal: 'A visitor sees the next event.', Files: 'src/home.html'});
  const r = b.run(['write', p, '--version', String(first)], '{"title":"Old"}');
  assert.ok(!r.ok); assert.match(r.text, /Read it again/);
  assert.ok(!b.run(['write', p], '{"title":"No version"}').ok);
  b.saved('plan.R1', {fields: {Files: null}});
  assert.equal(b.get(p).data.fields.Files, undefined);
});

test('an AI session can not do what only the owner does', t => {
  const b = garden(t);
  b.saved('meta.runsheet', {batches: [{name: 'Batch 1', goal: 'It opens', ids: ['R1', 'R2']}]});
  b.refused('progress.R1', {status: 'Done', evidence: 'ok'}, /only the owner sets a release to Done/);
  b.refused('progress.R1', {status: 'Finished'}, /status must be one of/);
  b.refused('progress.R1', {status: 'Needs your check'}, /add the proof/);
  b.saved('progress.R1', {status: 'Needs your check', evidence: '6 tests passed, 0 failed.'});
  b.owner('progress.R1', {status: 'Done'});
  b.refused('progress.R1', {status: 'Building'}, /accepted this release/);
  b.refused('meta.runsheet', {batches: [{name: 'Batch 1', ids: ['R1', 'R2'], startedAt: '2026-01-01T00:00:00Z'}]}, /only the owner starts/);
  b.refused('meta.runsheet', {batches: [{name: 'Batch 1', ids: ['R1', 'R2'], acceptedAt: '2026-01-01T00:00:00Z'}]}, /only the owner accepts/);
  b.owner('meta.runsheet', {batches: [{name: 'Batch 1', ids: ['R1', 'R2'], startedAt: '2026-01-01T00:00:00Z'}]});
  b.refused('meta.runsheet', {batches: [{name: 'Other', ids: ['R1', 'R2']}]}, /is started/);
  b.refused('plan.R1', {deleted: true}, /only the owner removes/);
  for (const p of ['meta.settings', 'meta.seen', 'meta.tags', 'steps.R1']) b.refused(p, {a: 1}, /only the page writes/);
  b.saved('questions.Q1', {num: 'Q1', title: 'Which color?', options: [{key: 'A', text: 'Blue'}], release: 'R2'});
  b.refused('questions.Q1', {answer: 'A', answeredAt: '2026-01-01T00:00:00Z'}, /only the owner answers/);
  b.saved('questions.Q1', {readAt: '2026-01-01T00:00:00Z'});
  b.saved('tasks.key', {title: 'Make an account', owner: 'you', status: 'todo', steps: [{text: 'Open the site', done: false}]});
  b.refused('tasks.key', {status: 'done'}, /their own task/);
  b.refused('tasks.key', {owner: 'claude'}, /for the owner/);
  b.saved('tasks.mine', {title: 'Read the docs', owner: 'claude', status: 'todo'}); b.saved('tasks.mine', {status: 'done'});
  assert.ok(!b.run(['write', 'builds/garden', '--version', String(b.get('builds/garden').version)], '{"archived":true}').ok);
});

test('the tool writes the times, also when the session guesses', t => {
  const b = garden(t), near = x => Math.abs(Date.now() - new Date(x)) < 60000;
  b.saved('questions.Q1', {title: 'Color?', askedAt: '2020-01-01T00:00:00Z'}); assert.ok(near(b.get(b.at('questions.Q1')).data.askedAt));
  const asked = b.get(b.at('questions.Q1')).data.askedAt;
  b.saved('questions.Q1', {readAt: true}); assert.ok(near(b.get(b.at('questions.Q1')).data.readAt)); assert.equal(b.get(b.at('questions.Q1')).data.askedAt, asked);
  b.saved('tasks.a', {title: 'Look', owner: 'you'}); assert.ok(near(b.get(b.at('tasks.a')).data.addedAt)); assert.equal(b.get(b.at('tasks.a')).data.status, 'todo');
  b.saved('meta.runsheet', {batches: [{name: 'Batch 1', ids: ['R1'], plannedAt: true}]}); assert.ok(near(b.get(b.at('meta.runsheet')).data.batches[0].plannedAt));
});

test('show says what the owner must do next', t => {
  const b = garden(t), next = () => /Next for the owner: (.*)/.exec(b.good(['show', 'garden']))[1];
  b.saved('meta.runsheet', {batches: [{name: 'Batch 1', ids: ['R1', 'R2']}]}); assert.equal(next(), 'start Batch 1.');
  b.saved('questions.Q1', {title: 'Color?'}); assert.equal(next(), 'answer Q1. start Batch 1.'); b.owner('questions.Q1', {answeredAt: 'x'});
  b.owner('meta.runsheet', {batches: [{name: 'Batch 1', ids: ['R1', 'R2'], startedAt: 'x'}]}); assert.equal(next(), 'nothing.');
  b.saved('progress.R1', {status: 'Needs your check', evidence: 'ok'}); assert.equal(next(), 'check R1.');
  const rows = () => b.good(['show', 'garden']); assert.match(rows(), /R2 .*\(waits for R1\)/);
  b.saved('progress.R2', {status: 'Needs your check', evidence: 'ok'}); assert.doesNotMatch(rows(), /waits for/);
  b.owner('progress.R1', {status: 'Done'}); b.owner('progress.R2', {status: 'Done'}); assert.equal(next(), 'accept Batch 1.');
});

test('the private notes stay private', t => {
  const b = garden(t); b.owner('meta.personal', {notes: 'My secret plan'});
  assert.ok(!b.run(['get', b.at('meta.personal')]).ok);
  assert.ok(!b.run(['write', b.at('meta.personal'), '--version', '1'], '{"notes":"x"}').ok);
  assert.doesNotMatch(b.good(['list', 'builds/']) + b.good(['show', 'garden']), /personal|secret plan/);
});

test('batches keep the order and wait for answers', t => {
  const b = garden(t);
  b.refused('meta.runsheet', {batches: [{name: 'Batch 1', ids: ['R2', 'R1']}]}, /wrong order: R2 needs R1/);
  b.refused('meta.runsheet', {batches: [{name: 'Batch 1', ids: ['R9']}]}, /do not exist: R9/);
  b.refused('meta.runsheet', {batches: [{name: 'Batch 1', ids: ['R1']}, {name: 'Batch 2', ids: ['R1']}]}, /more than one place/);
  b.saved('questions.Q1', {num: 'Q1', title: 'Which color?', release: 'R2'});
  const planned = {batches: [{name: 'Batch 1', ids: ['R1', 'R2'], plannedAt: '2026-01-01T00:00:00Z'}]};
  b.refused('meta.runsheet', planned, /must answer Q1/);
  b.owner('questions.Q1', {answer: 'Blue', answeredAt: '2026-01-02T00:00:00Z'});
  b.saved('meta.runsheet', planned);
  assert.match(b.good(['show', 'garden']), /Which color\?  ->  Blue/);
});

test('a password or key is refused, and normal text is not', t => {
  const b = garden(t), key = 'sk-' + 'abc123def456ghi789';
  b.refused('sources.api', {name: 'API', notes: 'Use ' + key}, /key or a token/);
  b.refused('plan.R1', {fields: {Decided: 'password: ' + 'hunter22'}}, /password/);
  b.saved('sources.api', {name: 'API', keys: [{name: 'API_KEY', can: 'read', where: 'password manager', ends: 'none'}], state: 'connected'});
  for (const ok of ['12 tests passed, 0 failed.', 'https://github.com/name/project/pull/12', 'src/contact.html', 'The password is saved in Bitwarden']) assert.equal(secretIn(ok, true), '');
  /* A folder name can look random. A key in a folder path, or the same random text alone, is still refused. */
  const random = '609dj45d7gl546wl' + '1mn7dsbh0000gn';
  for (const ok of ['/var/folders/td/' + random + '/T/my-site', '/Users/ann/' + random, 'C:\\Users\\ann\\' + random + '\\site', 'Saved in /tmp/' + random + '/a.png.']) assert.equal(secretIn(ok, true), '', ok);
  for (const bad of [random, 'x/' + random, '/Users/ann/' + key, '/home/ann ' + random]) assert.notEqual(secretIn(bad, true), '', bad);
});

test('many writers at the same time lose nothing', async t => {
  const b = garden(t);
  const texts = [], codes = await Promise.all(Array.from({length: 12}, (_, n) => new Promise(done => { const c = spawn(process.execPath, [TOOL, 'write', b.at('tasks.t' + n)], {env: b.env}); c.stderr.on('data', x => texts.push(String(x))); c.stdin.end(JSON.stringify({title: 'Task ' + n, owner: 'claude', status: 'todo'})); c.on('exit', done); })));
  assert.deepEqual(codes, Array(12).fill(0), texts.join(''));
  assert.equal(b.good(['list', b.at('tasks.')]).trim().split('\n').length, 12);
});

test('a damaged data file is never replaced', t => {
  const b = garden(t), f = path.join(b.dir, 'data', 'tracker.json'); fs.writeFileSync(f, '{"app": "build-tr');
  const r = b.run(['write', b.at('plan.R3')], '{"title":"New"}');
  assert.ok(!r.ok); assert.match(r.text, /damaged/); assert.equal(fs.readFileSync(f, 'utf8'), '{"app": "build-tr');
});

test('connect adds the instructions one time and keeps the text of the person', t => {
  const b = garden(t), p = path.join(b.dir, 'my project'); fs.mkdirSync(p); fs.writeFileSync(path.join(p, 'CLAUDE.md'), '# My rules\nKeep it simple.\n');
  b.good(['connect', p, '--build', 'garden']); const one = fs.readFileSync(path.join(p, 'CLAUDE.md'), 'utf8');
  b.good(['connect', p, '--build', 'garden']);
  assert.equal(fs.readFileSync(path.join(p, 'CLAUDE.md'), 'utf8'), one);
  assert.match(one, /^# My rules\nKeep it simple\.\n/); assert.match(one, /show garden/); assert.match(fs.readFileSync(path.join(p, 'AGENTS.md'), 'utf8'), /RULES\.md/);
  assert.equal(b.get('builds/garden').data.folder, p);
});

test('PowerShell files with UTF-16 or a byte mark work', t => {
  const b = garden(t), f = path.join(b.dir, 'a.json');
  fs.writeFileSync(f, '\uFEFF{"title":"Größe"}', 'utf16le'); b.good(['write', b.at('plan.R3'), '--file', f]); assert.equal(b.get(b.at('plan.R3')).data.title, 'Größe');
  fs.writeFileSync(f, '\uFEFF{"title":"Two"}'); b.good(['write', b.at('plan.R4'), '--file', f]);
});

test('backup and import bring everything back', t => {
  const b = garden(t), c = box(t), f = path.join(b.dir, 'b.json'); b.good(['backup', f]);
  c.good(['import', f]); assert.equal(c.get('builds/garden/data/plan.R1').data.title, 'Home page');
  assert.match(c.run(['import', f]).text, /--replace/); c.good(['import', f, '--replace']);
});

test('a backup from the first template becomes a build', t => {
  const raw = {app: 'build-tracker', version: 1, project: 'Old Shop', data: {
    'plan/A1': {title: 'Cart', type: 'Required', category: 'Features', fields: {Parts: ['One', 'Two']}}, 'plan/A2': {title: 'Email', type: 'Later'}, 'progress/A1': {status: 'Done', evidence: 'ok'}, 'progress/A2': {status: 'Parked'}, 'progress/S1': {status: 'Done'},
    'meta/runsheet': {batches: [{name: 'Batch 1', ids: ['A1', 'S1'], startedAt: 'x'}]}, 'meta/personal': {notes: 'mine'}, 'questions/Q1': {title: 'Why?'}, 'sources/db': {name: 'DB'}}};
  assert.ok(isOldBackup(raw));
  const r = convertOldBackup(raw, ['old-shop']); assert.equal(r.id, 'old-shop-2'); assert.equal(r.notes.length, 2);
  const b = box(t), f = path.join(b.dir, 'old.json'); fs.writeFileSync(f, JSON.stringify(raw)); b.good(['import', f]);
  const d = p => b.get('builds/old-shop/data/' + p).data;
  assert.equal(d('plan.A1').gate, 'Required'); assert.equal(d('plan.A2').gate, 'Later'); assert.equal(d('progress.A1').status, 'Done');
  assert.equal(d('progress.A2').status, 'Not started'); assert.match(d('progress.A2').notes, /Parked/); assert.deepEqual(d('meta.runsheet').batches[0].ids, ['A1']);
});

test('setup opens the page, and other websites can not use it', async t => {
  const b = box(t), text = b.good(['setup', '--lead', 'codex', '--port', '4871']), port = Number(/localhost:(\d+)/.exec(text)[1]);
  assert.match(text, /Build Tracker is ready/); assert.doesNotMatch(text, /WRONG/);
  const ask = (route, {headers = {}, body, method} = {}) => new Promise((yes, no) => { const q = http.request({host: '127.0.0.1', port, path: route, method: method || (body ? 'POST' : 'GET'), headers}, r => { let s = ''; r.on('data', c => s += c); r.on('end', () => yes({status: r.statusCode, text: s})); }); q.on('error', no); q.end(body); });
  assert.equal((await ask('/')).status, 200);
  const all = JSON.parse((await ask('/api/data')).text); assert.equal(all.config.lead, 'codex');
  assert.equal((await ask('/api/data', {headers: {Host: 'evil.example:' + port}})).status, 403);
  assert.equal((await ask('/api/data', {headers: {Origin: 'https://evil.example'}})).status, 403);
  const doc = JSON.stringify({path: 'ideas/a', version: 0, data: {name: 'A'}});
  assert.equal((await ask('/api/doc', {body: doc})).status, 405);
  assert.equal((await ask('/api/doc', {body: doc, headers: {'X-Build-Tracker': '1'}})).status, 200);
  assert.equal((await ask('/api/doc', {body: doc, headers: {'X-Build-Tracker': '1'}})).status, 409);
  assert.equal((await ask('/api/doc', {body: JSON.stringify({path: '../../x', data: {}}), headers: {'X-Build-Tracker': '1'}})).status, 400);
  for (const p of ['/../tracker.js', '/%2e%2e/tracker.js', '/data/tracker.json']) assert.equal((await ask(p)).status, 404);
  assert.match(b.good(['start']), new RegExp(String(port))); assert.match(b.good(['stop']), /stopped/); assert.match(b.good(['stop']), /not running/);
});
