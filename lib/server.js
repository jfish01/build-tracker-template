'use strict';
/* The page server. It listens only on this computer. A request with another host name or from another website is refused. */
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const PAGE = path.join(__dirname, '..', 'page');
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8'};
const HOST = '127.0.0.1', MAX = 20e6;

function makeServer({store, config, token, onStop}) {
  const server = http.createServer(async (req, res) => {
    const send = (status, body, type = 'application/json; charset=utf-8') => { res.writeHead(status, {'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer'}); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
    try {
      const port = server.address().port, hosts = [HOST + ':' + port, 'localhost:' + port], origin = req.headers.origin;
      if (!hosts.includes(req.headers.host) || (origin && !hosts.includes(origin.replace(/^http:\/\//, '')))) return send(403, {error: 'Only this computer can use the tracker.'});
      const url = new URL(req.url, 'http://' + HOST);
      if (req.method === 'GET') {
        if (url.pathname === '/api/health') return send(200, {app: 'build-tracker', dir: store.dir});
        if (url.pathname === '/api/data') { const all = store.read(); return send(200, url.searchParams.get('since') === String(all.rev) ? {rev: all.rev, same: true} : {rev: all.rev, docs: all.docs, config: config()}); }
        const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        if (!/^[a-z]+\.(html|js|css)$/.test(name) || !fs.existsSync(path.join(PAGE, name))) return send(404, 'Not found', 'text/plain');
        return send(200, fs.readFileSync(path.join(PAGE, name)), TYPES[path.extname(name)]);
      }
      /* A website can not send this header without a permission that this server never gives. */
      if (req.method !== 'POST' || req.headers['x-build-tracker'] !== '1') return send(405, {error: 'Not allowed.'});
      const parts = []; let size = 0;
      for await (const c of req) { if ((size += c.length) > MAX) return send(413, {error: 'Too large.'}); parts.push(c); }
      const body = JSON.parse(Buffer.concat(parts).toString('utf8'));
      if (url.pathname === '/api/doc') return send(200, store.change([{path: body.path, version: body.version, make: () => body.data ?? null}]));
      if (url.pathname === '/api/stop') { if (body.token !== token) return send(403, {error: 'Not allowed.'}); send(200, {ok: true}); return setTimeout(onStop, 50); }
      return send(404, {error: 'Not found.'});
    } catch (e) {
      if (!res.headersSent) send(e.code === 'version' ? 409 : ['path', 'form'].includes(e.code) || e instanceof SyntaxError ? 400 : 500, {error: e.message, code: e.code}); else res.end();
    }
  });
  return server;
}
module.exports = {makeServer, HOST, PAGE};
