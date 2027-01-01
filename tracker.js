#!/usr/bin/env node
'use strict';
/* Build Tracker on your computer. Run: node tracker.js help
   A person uses the page. An AI session (Codex, Claude Code or another) uses the read and write commands here, which keep the owner's rules. */
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), {spawn} = require('node:child_process'), {randomBytes} = require('node:crypto');
const {openStore, fail} = require('./lib/store.js'), {guard, isPrivate} = require('./lib/rules.js'), {makeServer, HOST} = require('./lib/server.js');
const {parsePath, plainObject, buildId, isOldBackup, convertOldBackup, STATUSES} = require('./page/shared.js');

const HERE = __dirname, DATA = path.resolve(process.env.BUILD_TRACKER_DATA || path.join(HERE, 'data'));
const store = openStore(DATA), CONFIG = path.join(DATA, 'config.json'), RUNNING = path.join(DATA, 'server.json'), LOG = path.join(DATA, 'server.log');
const LEADS = {claude: 'Claude', codex: 'Codex'}, FIRST_PORT = 4780;
const say = text => process.stdout.write(text + '\n');
const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const command = 'node "' + path.join(HERE, 'tracker.js') + '"';
const config = () => ({lead: 'claude', port: 0, ...readJson(CONFIG)});
function saveConfig(change) { fs.mkdirSync(DATA, {recursive: true}); fs.writeFileSync(CONFIG, JSON.stringify({...config(), ...change}, null, 1)); }

/* ---------- what is typed after the command ---------- */
function options(args) {
  const out = {_: []};
  for (let n = 0; n < args.length; n++) {
    if (!args[n].startsWith('--')) { out._.push(args[n]); continue; }
    const [key, ...rest] = args[n].slice(2).split('=');
    out[key] = rest.length ? rest.join('=') : args[n + 1] !== undefined && !args[n + 1].startsWith('--') ? args[++n] : true;
  }
  return out;
}
const textOpt = (o, key) => { if (o[key] === true) throw fail('use', 'Write a value after --' + key + '.'); return o[key] || ''; };
function decode(buffer) {              // PowerShell can write UTF-16
  if (buffer[0] === 0xFF && buffer[1] === 0xFE) return buffer.toString('utf16le').slice(1);
  return buffer.toString('utf8').replace(/^\uFEFF/, '');
}
async function typed() { const parts = []; for await (const c of process.stdin) parts.push(c); return decode(Buffer.concat(parts)); }
async function input(o) {
  const text = o.json !== undefined ? textOpt(o, 'json') : o.file ? decode(fs.readFileSync(textOpt(o, 'file'))) : !process.stdin.isTTY ? await typed() : '';
  if (!text.trim()) throw fail('use', 'Send the fields as JSON on the input, or with --file name.json.');
  try { return JSON.parse(text); } catch (e) { throw fail('use', 'This is not correct JSON: ' + e.message + '. In a terminal, --file is safer than --json.'); }
}

/* ---------- the page server ---------- */
function ask(port, route, body) {
  return new Promise(done => {
    const req = http.request({host: HOST, port, path: route, method: body ? 'POST' : 'GET', timeout: 1500, headers: body ? {'X-Build-Tracker': '1', 'Content-Type': 'application/json'} : {}}, res => {
      let text = ''; res.on('data', c => text += c); res.on('end', () => { try { done({status: res.statusCode, body: JSON.parse(text)}); } catch { done({status: res.statusCode, body: text}); } });
    });
    req.on('error', e => done({error: e.code || 'error'})); req.on('timeout', () => req.destroy(new Error('timeout')));
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
const isOurs = r => r.body?.app === 'build-tracker' && path.resolve(r.body.dir) === DATA;
async function running() { const r = readJson(RUNNING); return r?.port && isOurs(await ask(r.port, '/api/health')) ? r : null; }
const link = port => 'http://localhost:' + port + '/';

async function serve(o) {
  const already = await running(); if (already) return say('Build Tracker is open already: ' + link(already.port));
  store.read();                       // a damaged file stops here, with a clear text
  const token = randomBytes(16).toString('hex'), wanted = Number(o.port || config().port || FIRST_PORT);
  if (!Number.isInteger(wanted) || wanted < 1024 || wanted > 65000) throw fail('use', 'The port must be a number from 1024 to 65000.');
  let server;
  const stop = () => { if (readJson(RUNNING)?.token === token) fs.rmSync(RUNNING, {force: true}); server.close(() => process.exit(0)); server.closeAllConnections?.(); };
  server = makeServer({store, token, onStop: stop, config: () => ({lead: config().lead, command})});
  let port = 0;
  for (let n = 0; n < 20 && !port; n++) {
    try { await new Promise((yes, not) => { server.once('error', not); server.listen(wanted + n, HOST, () => { server.off('error', not); yes(); }); }); port = wanted + n; }
    catch (e) { if (e.code !== 'EADDRINUSE') throw fail('port', 'This program may not open a page on this computer (' + e.code + '). If you are an AI session in a sandbox, ask the person for permission to run this command outside it.'); }
  }
  if (!port) throw fail('port', 'No free port near ' + wanted + '. Try: start --port 5200');
  saveConfig({port}); fs.writeFileSync(RUNNING, JSON.stringify({port, pid: process.pid, token}));
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  say('Build Tracker is open: ' + link(port) + '\nKeep this window open. Press Ctrl+C to stop.');
}
async function start(o) {
  let r = await running();
  if (!r) {
    store.read(); fs.mkdirSync(DATA, {recursive: true});
    const log = fs.openSync(LOG, 'w'), child = spawn(process.execPath, [path.join(HERE, 'tracker.js'), 'serve', ...(o.port ? ['--port', textOpt(o, 'port')] : [])], {detached: true, windowsHide: true, stdio: ['ignore', log, log], cwd: HERE, env: process.env});
    child.unref(); fs.closeSync(log);
    for (let n = 0; n < 50 && !r; n++) { await new Promise(d => setTimeout(d, 200)); r = await running(); if (!r && child.exitCode !== null) break; }
    if (!r) throw fail('port', 'The page did not open. ' + (fs.readFileSync(LOG, 'utf8').trim() || 'No reason was given.') + '\nIf you are an AI session in a sandbox, ask the person for permission to run this command outside it.');
  }
  if (o.open) openBrowser(link(r.port));
  return r;
}
function openBrowser(url) {
  const [file, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(file, args, {detached: true, stdio: 'ignore'}).on('error', () => say('Open this link: ' + url)).unref();
}

/* ---------- read ---------- */
const docOf = p => store.read().docs[p];
const allPaths = () => Object.keys(store.read().docs).filter(p => !isPrivate(p)).sort();
function needBuild(id) { const d = docOf('builds/' + id); if (!d) throw fail('use', 'There is no build "' + id + '". Builds: ' + (allPaths().filter(p => /^builds\/[^/]+$/.test(p)).map(p => p.slice(7)).join(', ') || 'none') + '.'); return d.data; }
function show(id) {
  const b = needBuild(id), at = 'builds/' + id + '/data/', get = k => docOf(at + k)?.data, of = kind => allPaths().filter(p => p.startsWith(at + kind + '.')).map(p => [p.slice(at.length + kind.length + 1), docOf(p).data]);
  const plan = Object.fromEntries(of('plan').filter(([, d]) => !d.deleted)), state = k => get('progress.' + k)?.status || 'Not started', run = get('meta.runsheet')?.batches || [], placed = new Set();
  const row = k => { placed.add(k); const d = plan[k], needs = ['Done', 'Needs your check', "Built, Can't Test Yet"].includes(state(k)) ? [] : (d.dependencies || []).filter(x => plan[x] && state(x) !== 'Done'); return '  ' + k + '  ' + state(k) + '  ' + d.title + (needs.length ? '  (waits for ' + needs.join(', ') + ')' : '') + (get('progress.' + k)?.notes ? '  [has notes: read them]' : ''); };
  const out = [b.name + (b.goal ? ': ' + b.goal : ''), 'Repository: ' + (b.repo || 'none') + '   Folder: ' + (b.folder || 'none') + '   Check: ' + (b.check || 'none'), ''];
  for (const x of run) out.push(x.name + '  ' + (x.acceptedAt ? 'accepted' : x.startedAt ? 'STARTED by the owner' : x.plannedAt ? 'planned, not started' : 'not started') + (x.goal ? '  Goal: ' + x.goal : ''), ...(x.ids || []).filter(k => plan[k]).map(row));
  const free = Object.keys(plan).filter(k => !placed.has(k)); if (free.length) out.push('No batch', ...free.map(row));
  const questions = of('questions'), open = questions.filter(([, q]) => !q.answeredAt), fresh = questions.filter(([, q]) => q.answeredAt && !q.readAt), tasks = of('tasks').filter(([, t]) => t.status !== 'done' && !t.removed);
  if (fresh.length) out.push('', 'Answers you did not read yet (add readAt after you read one):', ...fresh.map(([k, q]) => '  ' + k + '  ' + (q.title || q.text) + '  ->  ' + [q.answer, q.answerText].filter(Boolean).join('. ')));
  if (open.length) out.push('', 'Questions for the owner:', ...open.map(([k, q]) => '  ' + k + '  ' + (q.title || q.text)));
  if (tasks.length) out.push('', 'Open tasks:', ...tasks.map(([k, t]) => '  ' + k + '  ' + (t.owner === 'claude' ? 'AI' : 'owner') + '  ' + t.title));
  const mine = tasks.filter(([, t]) => t.owner !== 'claude'), check = Object.keys(plan).filter(k => state(k) === 'Needs your check'), next = [];
  if (open.length) next.push('answer ' + open.map(([k]) => k).join(', '));
  if (check.length) next.push('check ' + check.join(', '));
  if (mine.length) next.push('do ' + mine.length + (mine.length === 1 ? ' task' : ' tasks'));
  for (const x of run) { const ids = (x.ids || []).filter(k => plan[k]); if (ids.length && !x.acceptedAt && ids.every(k => state(k) === 'Done')) next.push('accept ' + x.name); }
  const working = run.some(x => x.startedAt && (x.ids || []).some(k => plan[k] && !['Done', 'Needs your check'].includes(state(k)))), first = run.find(x => !x.startedAt && (x.ids || []).some(k => plan[k] && state(k) === 'Not started'));
  if (!working && first) next.push('start ' + first.name);
  out.push('', 'Next for the owner: ' + (next.join('. ') || (Object.keys(plan).length ? 'nothing' : 'plan the first releases')) + '.');
  return out.join('\n');
}

/* ---------- write ---------- */
/* Fields that you do not name stay. A list is replaced as a whole. null removes a field. */
function merge(old, add) {
  const out = {...old};
  for (const [k, v] of Object.entries(add)) { if (['__proto__', 'constructor', 'prototype'].includes(k)) continue; if (v === null) delete out[k]; else out[k] = plainObject(v) ? merge(plainObject(out[k]) ? out[k] : {}, v) : v; }
  return out;
}
/* An AI session often guesses the time, so the tool writes it. */
function stamp(p, old, next) {
  const {col, kind, id} = parsePath(p), time = new Date().toISOString(), d = new Date(), day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  if (kind === 'plan' && !old) next.added = day;
  if (kind === 'questions') { if (!old) next.askedAt = time; if (next.readAt && !old?.readAt) next.readAt = time; }
  if (kind === 'tasks') { if (!old) Object.assign(next, {status: next.status || 'todo', addedAt: time, addedBy: 'claude'}); next.updatedAt = time; }
  if (col === 'ideas' && !old) next.addedAt = time;
  if (kind === 'audit' && !old) next.addedAt = time;
  if (kind === 'meta' && id === 'sessions') next.updatedAt = time;
  if (kind === 'meta' && id === 'runsheet' && Array.isArray(next.batches)) for (const b of next.batches) if (b?.plannedAt && !(old?.batches || []).find(x => x.name === b.name)?.plannedAt) b.plannedAt = time;
  return next;
}
function version(o, p) {
  const was = docOf(p)?.v || 0;
  if (o.version === undefined) { if (was) throw fail('use', p + ' exists. Read it with get, then add --version and its number.'); return 0; }
  if (!/^\d+$/.test(String(o.version))) throw fail('use', '--version must be a number.');
  return Number(o.version);
}
function newBuild(o) {
  const name = (textOpt(o, 'name') || o._.join(' ')).trim().slice(0, 80);
  if (!name) throw fail('use', 'Write a name: new-build --name "Garden club website" --goal "..."');
  const docs = store.read().docs, builds = Object.entries(docs).filter(([p]) => /^builds\/[^/]+$/.test(p));
  if (builds.some(([, d]) => String(d.data.name).toLowerCase() === name.toLowerCase())) throw fail('use', 'A build with this name exists already.');
  const type = textOpt(o, 'type') || 'app', tabs = o.tabs === undefined ? ['questions', 'sources', 'audit'] : textOpt(o, 'tabs').split(',').map(x => x.trim()).filter(Boolean);
  if (!['app', 'website', 'document', 'other'].includes(type)) throw fail('use', '--type must be app, website, document or other.');
  if (tabs.some(t => !['questions', 'sources', 'audit'].includes(t))) throw fail('use', '--tabs can have questions, sources and audit.');
  let repo = textOpt(o, 'repo').trim().replace(/\.git$/, '').replace(/\/+$/, '');
  if (repo && !/^https:\/\/[\w-]+(\.[\w-]+)+(\/[\w.~-]+)+$/.test(repo)) throw fail('use', 'Write the repository as https://github.com/name/project.');
  const id = buildId(name, builds.map(([p]) => p.slice(7))), time = new Date().toISOString(), at = 'builds/' + id + '/data/';
  const make = data => () => data, changes = [
    {path: 'builds/' + id, version: 0, make: make({name, goal: textOpt(o, 'goal'), type, repo, folder: textOpt(o, 'folder'), check: textOpt(o, 'check'), tabs, addedAt: time})},
    {path: at + 'meta.runsheet', version: 0, make: make({batches: [{name: 'Batch 1', goal: '', ids: []}]})}];
  store.change(changes, guard);
  store.change([{path: at + 'meta.seen', make: make({at: time, items: {}, batches: {'Batch 1': '|'}, questions: {}})}]);
  return id;
}

/* ---------- bring in a backup ---------- */
function importFile(o) {
  const file = o._[0]; if (!file) throw fail('use', 'Write the name of the backup file: import backup.json');
  let raw; try { raw = JSON.parse(decode(fs.readFileSync(file))); } catch (e) { throw fail('use', 'The file can not be read: ' + e.message); }
  const docs = store.read().docs;
  if (isOldBackup(raw)) {
    const r = convertOldBackup(raw, Object.keys(docs).filter(p => /^builds\/[^/]+$/.test(p)).map(p => p.slice(7)));
    store.change(Object.entries(r.docs).map(([p, d]) => ({path: p, version: 0, make: () => d})));
    return ['The old tracker "' + r.name + '" is now the build "' + r.id + '". ' + Object.keys(r.docs).length + ' documents are saved.', ...r.notes].join('\n');
  }
  if (raw?.app !== 'build-tracker' || raw.version !== 2 || !plainObject(raw.data)) throw fail('use', 'This file is not a Build Tracker backup.');
  const all = Object.entries(raw.data), own = all.filter(([p]) => parsePath(p)), here = own.filter(([p]) => docs[p]);
  if (!all.length || own.length < all.length && !own.length || !own.every(([, d]) => plainObject(d))) throw fail('use', 'This file has no build that this tracker can use.');
  if (here.length && !o.replace) throw fail('use', here.length + ' of ' + own.length + ' documents exist here already. If the owner wants to replace them, add --replace. Or open the backup on the page: More, Open a backup.');
  store.change(own.map(([p, d]) => ({path: p, make: () => d})));
  return own.length + ' documents are saved.' + (all.length > own.length ? ' ' + (all.length - own.length) + ' documents of another kind are left out.' : '');
}

/* ---------- connect a project ---------- */
const BEGIN = '<!-- build-tracker:start -->', END = '<!-- build-tracker:end -->';
function connect(o) {
  const folder = path.resolve(o._[0] || '.'), id = textOpt(o, 'build'), b = needBuild(id || '(none)');
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) throw fail('use', 'There is no folder ' + folder + '.');
  if (folder === HERE) throw fail('use', 'Choose the folder of your project, not the folder of the tracker.');
  const text = [BEGIN, '## Build Tracker', '', 'The work in this project is planned and tracked in Build Tracker, build `' + id + '` (' + b.name + ').', '',
    '- Tool: `' + command + '`. Start each session with `' + command + ' show ' + id + '`.',
    '- Read the rules before you plan, build or write a card: `' + path.join(HERE, 'docs', 'RULES.md') + '`. The form of each document: `' + path.join(HERE, 'docs', 'DATA.md') + '`.',
    '- Only the owner sets a release to Done, starts a batch, accepts a batch and answers questions, on the page.',
    '- Use only this tool to change the tracker. Do not edit its data file and do not send requests to its page.', END].join('\n');
  const put = (name, body) => {
    const file = path.join(folder, name), old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '', a = old.indexOf(BEGIN), z = old.indexOf(END);
    if ((a < 0) !== (z < 0) || z < a) throw fail('use', file + ' has only one of the two Build Tracker marks. Repair it by hand first. Nothing was changed in it.');
    fs.writeFileSync(file, a >= 0 ? old.slice(0, a) + body + old.slice(z + END.length) : old + (old && !old.endsWith('\n') ? '\n' : '') + (old ? '\n' : '') + body + '\n');
  };
  put('AGENTS.md', text);
  const claude = path.join(folder, 'CLAUDE.md');
  if (!fs.existsSync(claude) || !/^@AGENTS\.md\s*$/m.test(fs.readFileSync(claude, 'utf8'))) put('CLAUDE.md', text);
  if (!b.folder) store.change([{path: 'builds/' + id, make: d => ({...d, folder})}], guard);
  return 'Connected ' + folder + ' to the build "' + id + '". AGENTS.md (Codex) and CLAUDE.md (Claude) there now point to the tracker.';
}

/* ---------- is everything well? ---------- */
async function check() {
  const rows = [], test = async (name, fn) => { try { rows.push([true, name, await fn() || '']); } catch (e) { rows.push([false, name, e.message]); } };
  await test('Node.js is new enough', () => { if (Number(process.versions.node.split('.')[0]) < 18) throw Error('This is ' + process.version + '. Version 18 or newer is necessary.'); return process.version; });
  await test('All page files are here', () => { const html = fs.readFileSync(path.join(HERE, 'page', 'index.html'), 'utf8'), names = [...html.matchAll(/(?:src|href)="([a-z]+\.(?:js|css))"/g)].map(m => m[1]).concat('overview.js', 'actions.js', 'app.js'), lost = names.filter(n => !fs.existsSync(path.join(HERE, 'page', n))); if (lost.length) throw Error('Missing: ' + lost.join(', ')); return names.length + 1 + ' files'; });
  await test('The data file can be read', () => Object.keys(store.read().docs).length + ' documents in ' + store.file);
  await test('The data folder can be written', () => { fs.mkdirSync(DATA, {recursive: true}); const f = path.join(DATA, 'write-test.tmp'); fs.writeFileSync(f, 'x'); fs.unlinkSync(f); });
  const r = await running();
  await test('The page is open', () => { if (!r) throw Error('It is not running. Run: ' + command + ' start'); return link(r.port); });
  if (r) await test('The page can read the data', async () => { const a = await ask(r.port, '/api/data'), p = await ask(r.port, '/'); if (a.body?.rev !== store.read().rev || !String(p.body).includes('<title>Build Tracker</title>')) throw Error('The page gives other data than the file.'); });
  say(rows.map(([ok, name, more]) => (ok ? 'OK    ' : 'WRONG ') + name + (more ? ': ' + more : '')).join('\n'));
  return rows.every(x => x[0]);
}

const HELP = `Build Tracker

For the first time
  setup --lead codex|claude     Makes the data file, opens the page and checks it. lead = the AI that you use most.

The page
  start [--open] [--port N]     Opens the page in the background
  stop                          Stops it
  check                         Tests the installation

For an AI session. Read docs/RULES.md and docs/DATA.md first
  show [build]                  All builds, or the state of one build
  list <start of a path>        Paths and versions. Example: list builds/garden/data/questions.
  get <path>                    One document with its version
  write <path> --version N      Adds the fields to a document. Send them as JSON on the input, or with --file. Leave out --version for a new document.
                                Fields that you do not name stay. null removes a field.
  new-build --name "..." [--goal --type --repo --folder --check --tabs]
  connect <project folder> --build <build>
                                Tells Codex and Claude in that project about the tracker

Data
  backup [file.json]            Saves everything in one file
  import <file.json> [--replace]  Opens a backup, also one from the first Build Tracker Template`;

const commands = {
  async setup(o) {
    const lead = textOpt(o, 'lead') || (readJson(CONFIG)?.lead) || 'claude';
    if (!LEADS[lead]) throw fail('use', '--lead must be codex or claude.');
    saveConfig({lead});
    if (!fs.existsSync(store.file)) store.change([]);
    await start(o);
    if (!await check()) throw fail('check', 'Setup is not complete. Repair the lines that say WRONG, then run setup again.');
    say('\nBuild Tracker is ready: ' + link((await running()).port) + '\nMain AI: ' + LEADS[lead] + '\nData: ' + store.file);
  },
  async start(o) { say('Build Tracker is open: ' + link((await start(o)).port)); },
  serve,
  async stop() { const r = await running(); if (!r) return say('Build Tracker is not running.'); await ask(r.port, '/api/stop', {token: r.token}); for (let n = 0; n < 25 && await running(); n++) await new Promise(d => setTimeout(d, 100)); say('Build Tracker is stopped. Your data stays in ' + store.file); },
  async check() { if (!await check()) process.exitCode = 1; },
  show(o) {
    if (o._[0]) return say(show(o._[0]));
    const builds = allPaths().filter(p => /^builds\/[^/]+$/.test(p));
    say(builds.length ? builds.map(p => p.slice(7) + '  ' + docOf(p).data.name + (docOf(p).data.archived ? '  (archived)' : '')).join('\n') : 'No builds yet. Use new-build.');
  },
  list(o) { say(allPaths().filter(p => p.startsWith(o._[0] || '')).map(p => p + '  version ' + docOf(p).v).join('\n') || 'Nothing found.'); },
  get(o) {
    const p = o._[0]; if (!parsePath(p)) throw fail('use', 'Write a path, for example builds/garden/data/plan.R1');
    if (isPrivate(p)) throw fail('rule', 'Refused: these are the private notes of the owner.');
    const d = docOf(p); say(d ? JSON.stringify({path: p, version: d.v, data: d.data}, null, 2) : JSON.stringify({path: p, version: 0, data: null}));
  },
  async write(o) {
    const p = o._[0]; if (!parsePath(p)) throw fail('use', 'Write a path, for example builds/garden/data/plan.R1');
    if (isPrivate(p)) throw fail('rule', 'Refused: these are the private notes of the owner.');
    const v = version(o, p), add = await input(o); if (!plainObject(add)) throw fail('use', 'Give an object with fields: {"title": "..."}');
    say('Saved ' + p + ', version ' + store.change([{path: p, version: v, make: old => stamp(p, old, merge(old || {}, add))}], guard).version);
  },
  'new-build'(o) { const id = newBuild(o); say('The build is ready: ' + id + '\nNext: ' + command + ' connect "<project folder>" --build ' + id); },
  connect(o) { say(connect(o)); },
  backup(o) {
    const file = path.resolve(o._[0] || 'build-tracker-backup-' + new Date().toISOString().slice(0, 10) + '.json');
    if (fs.existsSync(file) && !o.replace) throw fail('use', file + ' exists. Use another name, or add --replace.');
    const docs = store.read().docs;
    fs.writeFileSync(file, JSON.stringify({app: 'build-tracker', version: 2, savedAt: new Date().toISOString(), data: Object.fromEntries(Object.keys(docs).sort().map(p => [p, docs[p].data]))}, null, 1));
    say('Saved ' + file + '. It has the private notes too, so keep it private.');
  },
  import(o) { say(importFile(o)); },
  help() { say(HELP); }
};

async function main([name = 'help', ...args]) {
  if (Number(process.versions.node.split('.')[0]) < 18) throw fail('use', 'Node.js 18 or newer is necessary. This is ' + process.version + '. Get it from https://nodejs.org.');
  if (!Object.hasOwn(commands, name)) throw fail('use', 'There is no command "' + name + '".\n\n' + HELP);
  await commands[name](options(args));
}
if (require.main === module) main(process.argv.slice(2)).catch(e => { process.stderr.write((e.code ? e.message : e.stack) + '\n'); process.exitCode = 1; });
module.exports = {merge, STATUSES};
