'use strict';
/* Used by the page and by tracker.js, so both follow the same rules. No DOM and no files here. */
(() => {
  const KINDS = ['plan', 'progress', 'steps', 'meta', 'questions', 'sources', 'tasks', 'audit'];
  const STATUSES = ['Not started', 'Building', 'Needs your check', "Built, Can't Test Yet", 'Done', 'On hold'];
  const ID = '[A-Za-z0-9][\\w.~:@+-]*', NAME = '[A-Za-z0-9][\\w-]*';
  const PATH = new RegExp('^(?:(builds|ideas)/(' + NAME + ')|builds/(' + NAME + ')/data/(' + KINDS.join('|') + ')\\.(' + ID + '))$');
  const plainObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
  /* {col: 'builds' | 'ideas', id} or {build, kind, id}, or null for a wrong path. */
  function parsePath(path) {
    const m = PATH.exec(String(path));
    return !m ? null : m[1] ? {col: m[1], id: m[2]} : {build: m[3], kind: m[4], id: m[5]};
  }
  function buildId(name, used) {
    const base = String(name).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '') || 'build', taken = new Set(used);
    let id = base; for (let n = 2; taken.has(id); n++) id = base + '-' + n; return id;
  }

  /* Returns why a value looks like a secret, or ''. It cannot find every secret. */
  function secretIn(value, isNote = false) {
    const text = String(value ?? '').trim();
    if (!text) return '';
    if (/\bxox[a-z]-|\bxapp-|\bxoxe\.|\bya29\.|\b1\/\/0|GOCSPX-|\bpat-[a-z]{2,}\d*-|\bATATT|\bATCTT|\bgh[a-z]_\w{10}|\bgithub_pat_|\bsk-[\w-]{10}|\bAKIA\w{12}|\bAIza[\w-]{20}|-----BEGIN|\beyJ[\w-]{10,}|\b00D\w{9,15}!|\b3MVG\w{10}|hooks\.slack\.com\/(services|workflows|triggers)\//.test(text)) return 'It looks like a key or a token.';
    if (/^[a-z][a-z0-9+.-]*:\/\/[^\/\s]*:[^\/\s]*@/i.test(text)) return 'The link has a password in it.';
    if (/[?&#;](sid|sig|signature|auth|code|key|password|passwd|pwd|secret|token|[a-z_-]*(token|secret|api_?key))=[^&\s]/i.test(text)) return 'The link has a key or a token in it.';
    const named = /\b(pass(?:word|code|phrase)?|pwd|token|(?:client |api |private )?secret|(?:api|private|secret)[ _-]?key|(?:recovery|backup) codes?)\s*(?:([:=])\s*|\s+is\s+)(\S+)/i.exec(text);
    if (named && !/^(\d{4}-\d\d-\d\d|bitwarden|saved|stored|kept|expired|expires|ends|unknown|missing|none|not|in|on|the|see|to|wrong|right|old|new)\b/i.test(named[3]) && (named[2] ? named[3].length > 3 : /\d/.test(named[3]))) return 'It looks like a password, a key or a code.';
    if (!isNote && /^([a-z]{4} ){3}[a-z]{4}$/.test(text)) return 'It looks like an app password.';
    if (/^(\d{4} ?\d{4}[\s,]+){2,}\d{4} ?\d{4}$/.test(text)) return 'It looks like a list of recovery codes.';
    const words = text.split(/\s+/);
    for (let w of words) {
      if (/^https?:\/\//i.test(w) || /^[^@\s]+@[a-z0-9.-]+\.[a-z]{2,}[.,;]?$/i.test(w) || /\.apps\.googleusercontent\.com$/.test(w)) continue;
      if (words.length > 1) w = w.replace(/^["'(]+|["').,;:!?]+$/g, '');
      if (w.length >= 8 && !/[\/\\]/.test(w) && /[a-z]/.test(w) && /[A-Z]/.test(w) && /\d/.test(w) && /[!@#$%^&*?+=~]/.test(w)) return 'It looks like a password.';
      /* A folder on a computer can have a random name, such as a temporary folder on a Mac. The known key shapes above still apply. */
      if (/^(~\/|\/(Users|home|root|var|private|tmp|opt|mnt|Volumes|workspace)\/|[a-z]:[\\/](?![\\/]))/i.test(w)) continue;
      for (const part of w.split(/[-_.\/\\:]/)) {
        const turns = (part.match(/[a-z](?=\d)|\d(?=[a-z])/gi) || []).length, humps = (part.match(/[a-z][A-Z]/g) || []).length;
        if ((part.length >= 20 && turns >= 3) || (part.length >= 24 && humps >= 6)) return 'It looks like a key or a token.';
      }
    }
    return '';
  }

  /* ---------- a backup of the first Build Tracker Template (one project for each page) ---------- */
  const isOldBackup = raw => raw?.app === 'build-tracker' && raw.version === 1 && plainObject(raw.data) && Object.entries(raw.data).every(([path, v]) => /^(plan|progress|steps|questions|sources|meta)\/[A-Za-z0-9][\w.~:@+-]*$/.test(path) && plainObject(v));
  /* Makes one build from it: {id, name, docs: {path: document}, notes: [what a person must know]}. Nothing in the file is changed. */
  function convertOldBackup(raw, used = []) {
    const name = String(raw.project || 'My Project').slice(0, 80), id = buildId(name, used), docs = {}, notes = [], unknown = new Set();
    const own = new Set(Object.keys(raw.data).filter(p => p.startsWith('plan/') && typeof raw.data[p].title === 'string').map(p => p.slice(5)));
    let left = 0;
    for (const [path, value] of Object.entries(raw.data)) {
      const [kind, key] = path.split('/'), d = JSON.parse(JSON.stringify(value));
      if ((kind === 'plan' || kind === 'progress' || kind === 'steps') && !own.has(key)) { left++; continue; }
      if (kind === 'plan') { d.gate = !d.type || d.type === 'Later' ? 'Later' : d.type === 'Required' ? 'Required' : (unknown.add('type "' + d.type + '"'), 'Later'); delete d.type; }
      if (kind === 'progress' && d.status && !STATUSES.includes(d.status)) { unknown.add('status "' + d.status + '"'); d.notes = [d.notes, 'Status in the old tracker: ' + d.status].filter(Boolean).join('\n'); d.status = 'Not started'; }
      if (path === 'meta/runsheet' && Array.isArray(d.batches)) for (const b of d.batches) b.ids = (Array.isArray(b.ids) ? b.ids : []).filter(x => own.has(x));
      docs['builds/' + id + '/data/' + kind + '.' + key] = d;
    }
    const runsheet = 'builds/' + id + '/data/meta.runsheet';
    if (!docs[runsheet]) docs[runsheet] = {batches: [{name: 'Batch 1', goal: '', ids: []}]};
    const categories = [...new Set(Object.values(raw.data).filter(d => typeof d.category === 'string' && d.category).map(d => d.category))];
    docs['builds/' + id] = {name, goal: '', type: 'app', repo: '', folder: '', tabs: ['questions', 'sources'], ...(categories.length ? {categories} : {}), addedAt: new Date().toISOString()};
    if (left) notes.push(left + ' saved ' + (left === 1 ? 'document' : 'documents') + ' of the sample, or of a release that is not in the file, left out.');
    if (unknown.size) notes.push('These words do not exist here: ' + [...unknown].join(', ') + '. The releases show as Not started or Later. The old status is in the notes.');
    return {id, name, docs, notes};
  }

  const all = {KINDS, STATUSES, plainObject, parsePath, buildId, secretIn, isOldBackup, convertOldBackup};
  if (typeof module === 'object' && module.exports) module.exports = all; else Object.assign(window, {BT: all, secretIn});
})();
