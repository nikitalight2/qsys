// Nikita Visual Arts – nikitavisual.art
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import net from 'node:net';
import { RestSender } from '../electron/restSender';
import type { RestLogEntry } from '../src/shared/ipcTypes';

const require = createRequire(import.meta.url);
const { createMockServer } = require('../tools/mock-resolume-server.js');

let mock: ReturnType<typeof createMockServer>;
let port = 0;

beforeAll(async () => {
  mock = createMockServer({ quiet: true, layers: 4, columns: 8 });
  const addr = await mock.listen(0, '127.0.0.1');
  port = addr.port;
});
afterAll(async () => { await mock.close(); });

function collect() {
  const logs: RestLogEntry[] = [];
  const s = new RestSender((e) => logs.push(e));
  s.configure('127.0.0.1', port);
  return { s, logs };
}

describe('RestSender against the mock server', () => {
  it('test connection returns product info and round-trip time', async () => {
    const { s } = collect();
    const e = await s.test();
    expect(e.ok).toBe(true);
    expect(e.status).toBe(200);
    expect(e.response).toMatchObject({ name: 'Mock Resolume' });
    expect(e.rttMs).toBeGreaterThanOrEqual(0);
    s.destroy();
  });

  it('reports 204 and 404', async () => {
    const { s } = collect();
    const ok = await s.request({ method: 'POST', path: '/composition/layers/1/clips/2/connect', kind: 'cue-start', lane: 1 }, {});
    const nf = await s.request({ method: 'POST', path: '/composition/layers/9/clips/2/connect', kind: 'cue-start', lane: 1 }, {});
    expect(ok).toMatchObject({ ok: true, status: 204 });
    expect(nf).toMatchObject({ ok: false, status: 404 });
    s.destroy();
  });

  it('sends a JSON body for hold presses', async () => {
    const { s } = collect();
    const before = mock.requests.length;
    await s.request({ method: 'POST', path: '/composition/columns/2/connect', body: 'true', kind: 'cue-start', lane: 1 }, {});
    expect(mock.requests[before]).toMatchObject({ path: '/api/v1/composition/columns/2/connect', body: 'true' });
    s.destroy();
  });

  it('never sends forbidden requests', async () => {
    const { s, logs } = collect();
    const before = mock.requests.length;
    await s.request({ method: 'POST', path: '/composition/layers/1/clearclips', kind: 'cue-start', lane: 1 }, {});
    await s.request({ method: 'DELETE' as 'POST', path: '/composition/layers/1', kind: 'cue-start', lane: 1 }, {});
    await s.request({ method: 'POST', path: '/composition/new', kind: 'cue-start', lane: 1 }, {});
    await s.request({ method: 'PUT', path: '/composition/open', kind: 'cue-start', lane: 1 }, {});
    expect(mock.requests.length).toBe(before);
    expect(logs.every((l) => l.error?.startsWith('blocked'))).toBe(true);
    s.destroy();
  });

  it('keeps per-lane order', async () => {
    const { s, logs } = collect();
    const before = mock.requests.length;
    for (let i = 1; i <= 5; i++) {
      s.send({ method: 'POST', path: `/composition/layers/1/clips/${i}/connect`, kind: 'cue-start', lane: 1 });
      s.send({ method: 'POST', path: '/composition/layers/1/clear', kind: 'cue-end', lane: 1 });
    }
    await new Promise((r) => setTimeout(r, 300));
    const got = mock.requests.slice(before).map((r: { path: string }) => r.path.replace('/api/v1/composition/layers/1/', ''));
    expect(got).toEqual(['clips/1/connect', 'clear', 'clips/2/connect', 'clear', 'clips/3/connect', 'clear', 'clips/4/connect', 'clear', 'clips/5/connect', 'clear']);
    expect(logs.every((l) => l.ok)).toBe(true);
    s.destroy();
  });

  it('panic sends disconnect-all', async () => {
    const { s } = collect();
    const res = await s.panic(4);
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ path: '/composition/disconnect-all', ok: true });
    s.destroy();
  });

  it('connection refused is reported, not thrown, and not retried', async () => {
    const free = await new Promise<number>((resolve) => {
      const srv = net.createServer();
      srv.listen(0, '127.0.0.1', () => { const p = (srv.address() as net.AddressInfo).port; srv.close(() => resolve(p)); });
    });
    const logs: RestLogEntry[] = [];
    const s = new RestSender((e) => logs.push(e));
    s.configure('127.0.0.1', free);
    const e = await s.request({ method: 'POST', path: '/composition/layers/1/clear', kind: 'cue-end', lane: 1 }, {});
    expect(e).toMatchObject({ ok: false, error: 'connection refused' });
    const p = await s.panic(2);
    expect(p.map((x) => x.path)).toEqual(['/composition/disconnect-all', '/composition/layers/1/clear', '/composition/layers/2/clear']);
    expect(logs.length).toBe(4);
    s.destroy();
  });

  it('times out after 1000 ms', async () => {
    const sockets: net.Socket[] = [];
    const hang = net.createServer((sock) => { sockets.push(sock); /* accept and never answer */ });
    await new Promise<void>((r) => hang.listen(0, '127.0.0.1', () => r()));
    const s = new RestSender(() => undefined);
    s.configure('127.0.0.1', (hang.address() as net.AddressInfo).port);
    const t0 = Date.now();
    const e = await s.request({ method: 'POST', path: '/composition/layers/1/clear', kind: 'cue-end', lane: 1 }, {});
    const took = Date.now() - t0;
    expect(e.error).toBe('timeout');
    expect(took).toBeGreaterThanOrEqual(950);
    expect(took).toBeLessThan(1500);
    s.destroy();
    for (const sock of sockets) sock.destroy();
    await new Promise<void>((r) => hang.close(() => r()));
  });
});
