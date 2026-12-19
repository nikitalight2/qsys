// Nikita Visual Arts – nikitavisual.art
// Mock Resolume REST server for testing TimelineCue without Resolume.
//
// Usage: node tools/mock-resolume-server.js [--port 8080] [--host 127.0.0.1]
//        [--layers 8] [--columns 16] [--log requests.jsonl] [--delay 0] [--quiet]
//
// Answers GET /api/v1/product, the POST endpoints TimelineCue uses (204, or 404
// for indexes above the grid size), and prints every request with a
// high-resolution receive timestamp so cue timing can be measured.

'use strict';
const http = require('node:http');
const fs = require('node:fs');

function createMockServer(opts = {}) {
  const layers = opts.layers ?? 8;
  const columns = opts.columns ?? 16;
  const delayMs = opts.delayMs ?? 0;
  const requests = [];
  const listeners = new Set();
  const logStream = opts.logFile ? fs.createWriteStream(opts.logFile, { flags: 'a' }) : null;
  const t0 = process.hrtime.bigint();

  const server = http.createServer((req, res) => {
    // Receive timestamp as early as possible: when the request headers arrive.
    const recvNs = process.hrtime.bigint();
    const recvEpochMs = performance.timeOrigin + performance.now();
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const url = new URL(req.url, 'http://mock');
      const { status, json } = route(req.method, url.pathname, body);
      const entry = {
        recvMs: Number(recvNs - t0) / 1e6,
        recvNs: recvNs.toString(),
        recvEpochMs,
        wallTime: new Date().toISOString(),
        method: req.method,
        path: url.pathname,
        body: body || undefined,
        status,
      };
      requests.push(entry);
      for (const l of listeners) l(entry);
      if (logStream) logStream.write(JSON.stringify(entry) + '\n');
      if (!opts.quiet) {
        console.log(`${entry.recvMs.toFixed(3).padStart(12)} ms  ${req.method.padEnd(4)} ${url.pathname}${body ? ' ' + body : ''}  -> ${status}`);
      }
      const reply = () => {
        if (json !== undefined) {
          const text = JSON.stringify(json);
          res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) });
          res.end(text);
        } else {
          res.writeHead(status, { 'Content-Length': 0 });
          res.end();
        }
      };
      if (delayMs > 0) setTimeout(reply, delayMs); else reply();
    });
  });
  server.keepAliveTimeout = 30000;

  function inRange(n, max) {
    const i = Number(n);
    return Number.isInteger(i) && i >= 1 && i <= max;
  }

  function route(method, path, body) {
    if (!path.startsWith('/api/v1/')) return { status: 404, json: { error: 'not found' } };
    const p = path.slice('/api/v1'.length);
    let m;
    if (method === 'GET' && p === '/product') {
      return { status: 200, json: { name: 'Mock Resolume', major: 7, minor: 0, micro: 0, revision: 0 } };
    }
    if (method === 'GET' && (m = p.match(/^\/composition\/layers\/(\d+)$/))) {
      return inRange(m[1], layers) ? { status: 200, json: { id: Number(m[1]), name: { value: `Layer ${m[1]}` } } } : { status: 404 };
    }
    if (method === 'DELETE' || /clearclips/i.test(p) || /^\/composition\/(new|open)/.test(p)) {
      // These must never arrive. Reply with an error and flag loudly.
      console.error(`!!! FORBIDDEN REQUEST RECEIVED: ${method} ${path}`);
      return { status: 400, json: { error: 'forbidden in tests' } };
    }
    if (method === 'POST') {
      if (body && body.trim() !== '') {
        try { JSON.parse(body); } catch { return { status: 400, json: { error: 'invalid JSON body' } }; }
      }
      if ((m = p.match(/^\/composition\/layers\/(\d+)\/clips\/(\d+)\/connect$/))) {
        return { status: inRange(m[1], layers) && inRange(m[2], columns) ? 204 : 404 };
      }
      if ((m = p.match(/^\/composition\/columns\/(\d+)\/connect$/))) return { status: inRange(m[1], columns) ? 204 : 404 };
      if ((m = p.match(/^\/composition\/layers\/(\d+)\/clear$/))) return { status: inRange(m[1], layers) ? 204 : 404 };
      if (p === '/composition/disconnect-all') return { status: 204 };
      return { status: 404 };
    }
    if (method === 'PUT') return { status: 204 };
    return { status: 404 };
  }

  return {
    server,
    requests,
    onRequest(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    listen(port = 8080, host = '127.0.0.1') {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => resolve(server.address()));
      });
    },
    close() {
      return new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
        if (logStream) logStream.end();
      });
    },
    /** ms on the same clock as recvMs */
    nowMs() { return Number(process.hrtime.bigint() - t0) / 1e6; },
  };
}

module.exports = { createMockServer };

if (require.main === module) {
  const args = process.argv.slice(2);
  const get = (name, def) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
  };
  const port = Number(get('port', 8080));
  const host = get('host', '127.0.0.1');
  const mock = createMockServer({
    layers: Number(get('layers', 8)),
    columns: Number(get('columns', 16)),
    delayMs: Number(get('delay', 0)),
    logFile: get('log', null),
    quiet: args.includes('--quiet'),
  });
  mock.listen(port, host).then(() => {
    console.log(`Mock Resolume REST server on http://${host}:${port}/api/v1  (grid ${get('layers', 8)} layers x ${get('columns', 16)} columns)`);
    console.log('Columns: receive time (ms since start), method, path, body -> status');
  }).catch((e) => {
    console.error(`Could not start: ${e.message}`);
    process.exit(1);
  });
}
