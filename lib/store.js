'use strict';
/* One JSON file holds everything: {app, rev, docs: {path: {v, at, data}}}. The page server and the tracker.js commands both use this file,
   so each write takes a lock, reads the newest file, and puts a complete new file in its place. */
const fs = require('node:fs'), path = require('node:path');
const {parsePath, plainObject} = require('../page/shared.js');
const KEEP = 14;                       // daily copies
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const fail = (code, message) => Object.assign(new Error(message), {code});

function openStore(dir) {
  const file = path.join(dir, 'tracker.json'), lock = file + '.lock', copies = path.join(dir, 'backups');
  let seen = '', cached = null;

  function read() {
    let stat;
    try { stat = fs.statSync(file); } catch { return {app: 'build-tracker-data', rev: 0, docs: {}}; }
    const mark = stat.mtimeMs + '/' + stat.size + '/' + stat.ino;
    if (mark === seen) return cached;
    let all;
    try { all = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* the check below stops */ }
    if (all?.app !== 'build-tracker-data' || !Number.isInteger(all.rev) || !plainObject(all.docs)) throw fail('broken', 'The data file is damaged: ' + file + '. Nothing was changed. The daily copies are in ' + copies + '.');
    seen = mark; cached = all;
    return all;
  }
  function locked(fn) {
    fs.mkdirSync(dir, {recursive: true});
    const end = Date.now() + 8000;
    for (;;) {
      try { fs.closeSync(fs.openSync(lock, 'wx')); break; } catch (e) {
        if (!['EEXIST', 'EPERM', 'EBUSY'].includes(e.code)) throw e;
        try { if (Date.now() - fs.statSync(lock).mtimeMs > 15000) fs.unlinkSync(lock); } catch { /* another program removed it */ }
        if (Date.now() > end) throw fail('busy', 'The data file is in use, or this program may not write in ' + dir + '. Try again.');
        pause(20);
      }
    }
    try { return fn(); } finally { try { fs.unlinkSync(lock); } catch { /* it is old in 15 seconds */ } }
  }
  function dailyCopy() {
    if (!fs.existsSync(file)) return;
    const d = new Date(), day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), copy = path.join(copies, day + '.json');
    if (fs.existsSync(copy)) return;
    fs.mkdirSync(copies, {recursive: true});
    fs.copyFileSync(file, copy);
    for (const old of fs.readdirSync(copies).filter(n => /^\d{4}-\d\d-\d\d\.json$/.test(n)).sort().slice(0, -KEEP)) fs.unlinkSync(path.join(copies, old));
  }
  function put(all) {
    const temp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(all, null, 1));
    for (let n = 0; ; n++) {
      try { fs.renameSync(temp, file); break; } catch (e) {          // Windows: a virus scanner or a sync tool can hold the file for a moment
        if (n > 40 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) { try { fs.unlinkSync(temp); } catch { /* it stays */ } throw e; }
        pause(50);
      }
    }
  }
  /* changes: [{path, version, make(old) -> new document, or null to delete}]. All of them are saved, or none.
     version: undefined = no check, 0 = it must not exist, n = it must still be this version. guard(all docs before, list) can refuse. */
  function change(changes, guard) {
    return locked(() => {
      const old = read(), docs = {...old.docs}, rev = old.rev + 1, done = [];
      for (const c of changes) {
        if (!parsePath(c.path)) throw fail('path', 'This path is wrong: ' + c.path);
        const was = docs[c.path], now = was?.v || 0;
        if (c.version !== undefined && c.version !== now) throw fail('version', c.path + ' is now version ' + now + ', not ' + c.version + '. Read it again, then make your change on the newest version.');
        const next = c.make(was ? JSON.parse(JSON.stringify(was.data)) : null);
        if (next !== null && !plainObject(next)) throw fail('form', 'A document must be an object with fields.');
        if (next === null) delete docs[c.path]; else docs[c.path] = {v: rev, at: new Date().toISOString(), data: next};
        done.push({path: c.path, before: was?.data || null, after: next});
      }
      guard?.(old.docs, done, docs);
      dailyCopy();
      put({app: 'build-tracker-data', rev, docs});
      return {version: rev};
    });
  }
  return {file, dir, copies, read, change};
}
module.exports = {openStore, fail};
