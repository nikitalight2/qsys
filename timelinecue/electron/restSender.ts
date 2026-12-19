// Nikita Visual Arts – nikitavisual.art
// HTTP sender for Resolume's REST API (main process, Node http, keep-alive pool).
// Fire-and-forget for the scheduler; every result is reported as a log entry.
// Requests are never retried.

import http from 'node:http';
import { performance } from 'node:perf_hooks';
import {
  API_PREFIX, RestRequest, checkRequestSafety, panicFallbackRequests, panicRequest, prewarmRequest, testRequest,
} from '../src/shared/requestBuilder';
import { LaneQueue } from '../src/shared/laneQueue';
import type { RestLogEntry, RestSendMeta } from '../src/shared/ipcTypes';

export const REQUEST_TIMEOUT_MS = 1000;
const MAX_RESPONSE_BYTES = 64 * 1024;

export class RestSender {
  private agent: http.Agent;
  private host = '127.0.0.1';
  private port = 8080;
  private nextId = 1;
  private queue: LaneQueue;
  private overtaken = new Set<number>();

  constructor(private readonly onLog: (e: RestLogEntry) => void, laneCapMs = 150) {
    this.agent = RestSender.makeAgent();
    this.queue = new LaneQueue(laneCapMs, () => performance.now(), (lane) => this.overtaken.add(lane));
  }

  private static makeAgent(): http.Agent {
    return new http.Agent({ keepAlive: true, keepAliveMsecs: 1000, maxSockets: 8, maxFreeSockets: 8 });
  }

  configure(host: string, port: number): void {
    const h = host.trim() || '127.0.0.1';
    const p = Number.isInteger(port) && port > 0 && port < 65536 ? port : 8080;
    if (h === this.host && p === this.port) return;
    this.host = h;
    this.port = p;
    this.agent.destroy();
    this.agent = RestSender.makeAgent();
  }

  get target(): string {
    return `${this.host}:${this.port}`;
  }

  /** Scheduler entry point: ordered per lane, returns immediately. */
  send(req: RestRequest, meta: RestSendMeta = {}): void {
    this.queue.enqueue(req.lane, (queuedMs) => {
      const overtook = req.lane !== null && this.overtaken.delete(req.lane);
      return this.request(req, { ...meta, queuedMs, overtook });
    });
  }

  /** Warm the keep-alive pool so the first cue does not pay TCP connect time. */
  prewarm(sockets = 2): void {
    for (let i = 0; i < sockets; i++) void this.request(prewarmRequest(), {});
  }

  test(): Promise<RestLogEntry> {
    return this.request(testRequest(), {});
  }

  /** Panic always sends (ignores the output toggle). Falls back to clearing every layer. */
  async panic(layerCount: number): Promise<RestLogEntry[]> {
    const first = await this.request(panicRequest(), {});
    if (first.ok) return [first];
    const rest = await Promise.all(panicFallbackRequests(layerCount).map((r) => this.request(r, {})));
    return [first, ...rest];
  }

  /** Sends one request now. Never throws; never retries. */
  request(req: RestRequest, meta: RestSendMeta & { queuedMs?: number; overtook?: boolean }): Promise<RestLogEntry> {
    const entry: RestLogEntry = {
      id: this.nextId++,
      sentAt: Date.now(),
      method: req.method,
      path: req.path,
      body: req.body,
      kind: req.kind,
      lane: req.lane,
      cueName: req.cueName,
      status: null,
      ok: false,
      rttMs: null,
      queuedMs: Math.round((meta.queuedMs ?? 0) * 10) / 10,
      overtook: meta.overtook || undefined,
      dispatchDeltaMs: meta.dispatchDeltaMs,
    };
    const blocked = checkRequestSafety(req.method, req.path);
    if (blocked) {
      entry.error = `blocked: ${blocked}`;
      this.onLog(entry);
      return Promise.resolve(entry);
    }
    return new Promise((resolve) => {
      const t0 = performance.now();
      let finished = false;
      const finish = (patch: Partial<RestLogEntry>) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        Object.assign(entry, patch);
        if (entry.rttMs === null) entry.rttMs = Math.round((performance.now() - t0) * 10) / 10;
        this.onLog(entry);
        resolve(entry);
      };
      const body = req.body !== undefined ? Buffer.from(req.body, 'utf8') : undefined;
      const headers: Record<string, string | number> = { Accept: 'application/json' };
      if (req.method !== 'GET') {
        headers['Content-Length'] = body ? body.length : 0;
        if (body) headers['Content-Type'] = 'application/json';
      }
      let r: http.ClientRequest;
      try {
        r = http.request({
          host: this.host, port: this.port, method: req.method, path: API_PREFIX + req.path, agent: this.agent, headers,
        });
      } catch (e) {
        finish({ error: (e as Error).message });
        return;
      }
      const timer = setTimeout(() => {
        finish({ error: 'timeout' });
        r.destroy(new Error('timeout'));
      }, REQUEST_TIMEOUT_MS);
      r.on('response', (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size <= MAX_RESPONSE_BYTES) chunks.push(c);
        });
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          const patch: Partial<RestLogEntry> = { status, ok: status >= 200 && status < 300 };
          if (!patch.ok) patch.error = status === 404 ? 'not found (404)' : `HTTP ${status}`;
          if (req.method === 'GET' && chunks.length) {
            const text = Buffer.concat(chunks).toString('utf8');
            try { patch.response = JSON.parse(text); } catch { patch.response = text.slice(0, 2000); }
          }
          finish(patch);
        });
        res.on('error', (e) => finish({ status: res.statusCode ?? null, error: describeError(e) }));
      });
      r.on('error', (e) => finish({ error: describeError(e) }));
      r.end(body);
    });
  }

  destroy(): void {
    this.agent.destroy();
  }
}

function describeError(e: Error & { code?: string }): string {
  switch (e.code) {
    case 'ECONNREFUSED': return 'connection refused';
    case 'ECONNRESET': return 'connection reset';
    case 'EHOSTUNREACH': return 'host unreachable';
    case 'ENETUNREACH': return 'network unreachable';
    case 'ENOTFOUND': return 'host not found';
    case 'ETIMEDOUT': return 'timeout';
    default: return e.message || String(e);
  }
}
