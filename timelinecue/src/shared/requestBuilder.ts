// Nikita Visual Arts – nikitavisual.art
// Builds Resolume REST requests for cues and enforces the never-send rules.

import { Cue, laneToResolumeLayer } from './model';

export const API_PREFIX = '/api/v1';

export type RequestKind =
  | 'cue-start'
  | 'cue-end'
  | 'retrigger'
  | 'release'
  | 'panic'
  | 'panic-fallback'
  | 'test'
  | 'prewarm';

export interface RestRequest {
  method: 'GET' | 'POST' | 'PUT';
  /** Path relative to /api/v1, starting with '/'. */
  path: string;
  /** JSON text, or undefined for no body. */
  body?: string;
  kind: RequestKind;
  /** UI lane used for per-layer ordering; null = not ordered. */
  lane: number | null;
  cueId?: string;
  cueName?: string;
}

export interface LayerMapping {
  layerCount: number;
  reverseLayerOrder: boolean;
}

/** Normalise a user-entered path: strip an /api/v1 prefix, ensure a leading '/'. */
export function normalizePath(input: string): string {
  let p = input.trim();
  if (/^https?:\/\//i.test(p)) {
    try { p = new URL(p).pathname; } catch { /* keep as is */ }
  }
  if (!p.startsWith('/')) p = '/' + p;
  if (p.toLowerCase().startsWith(API_PREFIX + '/')) p = p.slice(API_PREFIX.length);
  else if (p.toLowerCase() === API_PREFIX) p = '/';
  return p;
}

const FORBIDDEN_RULES: { test: (segments: string[]) => boolean; reason: string }[] = [
  { test: (s) => s.includes('clearclips'), reason: '"clearclips" removes clips from the layer and is never sent' },
  { test: (s) => s[0] === 'composition' && s[1] === 'new', reason: '"/composition/new" is never sent' },
  { test: (s) => s[0] === 'composition' && s[1] === 'open', reason: '"/composition/open" is never sent' },
];

/** Returns an error message when the request must not be sent, otherwise null. */
export function checkRequestSafety(method: string, path: string): string | null {
  const m = method.toUpperCase();
  if (m === 'DELETE') return 'DELETE requests are never sent';
  if (m !== 'GET' && m !== 'POST' && m !== 'PUT') return `Method ${m} is not allowed (POST or PUT only)`;
  if (!path.startsWith('/')) return 'Path must start with "/"';
  const pathOnly = path.split('?')[0].split('#')[0];
  let decoded = pathOnly;
  try { decoded = decodeURIComponent(pathOnly); } catch { return 'Path has invalid escape sequences'; }
  const segments = decoded.toLowerCase().split('/').filter((x) => x.length > 0);
  if (segments.some((s) => s === '..' || s === '.')) return 'Path must not contain "." or ".." segments';
  if (/[\s\\]/.test(decoded)) return 'Path must not contain spaces or backslashes';
  for (const rule of FORBIDDEN_RULES) if (rule.test(segments)) return rule.reason;
  return null;
}

/** Validates an optional JSON body. Returns an error message or null. */
export function validateJsonBody(body: string | undefined): string | null {
  if (body === undefined || body.trim() === '') return null;
  try { JSON.parse(body); return null; } catch (e) {
    return `Body is not valid JSON: ${(e as Error).message}`;
  }
}

/** Validates the user-editable parts of a customRequest action. */
export function validateCustomRequest(method: string, path: string, body?: string): string | null {
  const m = method.toUpperCase();
  if (m !== 'POST' && m !== 'PUT') {
    return m === 'DELETE' ? 'DELETE requests are never sent' : 'Method must be POST or PUT';
  }
  const p = normalizePath(path);
  if (p === '/') return 'Path is empty';
  return checkRequestSafety(m, p) ?? validateJsonBody(body);
}

function base(cue: Cue, kind: RequestKind): Pick<RestRequest, 'kind' | 'lane' | 'cueId' | 'cueName'> {
  return { kind, lane: cue.layer, cueId: cue.id, cueName: cue.name || undefined };
}

function clearLayerRequest(cue: Cue, map: LayerMapping, kind: RequestKind): RestRequest {
  const layer = laneToResolumeLayer(cue.layer, map.layerCount, map.reverseLayerOrder);
  return { method: 'POST', path: `/composition/layers/${layer}/clear`, ...base(cue, kind) };
}

function connectPath(cue: Cue, map: LayerMapping): string | null {
  const a = cue.action;
  if (a.type === 'clip') {
    const layer = laneToResolumeLayer(cue.layer, map.layerCount, map.reverseLayerOrder);
    return `/composition/layers/${layer}/clips/${Math.max(1, Math.round(a.clip))}/connect`;
  }
  if (a.type === 'column') return `/composition/columns/${Math.max(1, Math.round(a.column))}/connect`;
  return null;
}

/** Request sent when the playhead reaches the cue start. Null if the cue cannot produce one. */
export function buildStartRequest(cue: Cue, map: LayerMapping, kind: RequestKind = 'cue-start'): RestRequest | null {
  const a = cue.action;
  switch (a.type) {
    case 'clip':
    case 'column': {
      const path = connectPath(cue, map)!;
      const req: RestRequest = { method: 'POST', path, ...base(cue, kind) };
      if (cue.endBehavior === 'hold') req.body = 'true';
      return req;
    }
    case 'clearLayer':
      return clearLayerRequest(cue, map, kind);
    case 'customRequest': {
      const path = normalizePath(a.path);
      if (validateCustomRequest(a.method, path, a.body) !== null) return null;
      const req: RestRequest = { method: a.method, path, ...base(cue, kind) };
      if (a.body !== undefined && a.body.trim() !== '') req.body = a.body.trim();
      return req;
    }
  }
}

/** Request sent at block end, according to the end behavior. Null = nothing to send. */
export function buildEndRequest(cue: Cue, map: LayerMapping, kind: RequestKind = 'cue-end'): RestRequest | null {
  if (cue.endBehavior === 'clearLayer') return clearLayerRequest(cue, map, kind);
  if (cue.endBehavior === 'hold') {
    const path = connectPath(cue, map);
    if (!path) return null;
    return { method: 'POST', path, body: 'false', ...base(cue, kind) };
  }
  return null;
}

export function panicRequest(): RestRequest {
  return { method: 'POST', path: '/composition/disconnect-all', kind: 'panic', lane: null };
}

export function panicFallbackRequests(layerCount: number): RestRequest[] {
  const out: RestRequest[] = [];
  for (let l = 1; l <= layerCount; l++) {
    out.push({ method: 'POST', path: `/composition/layers/${l}/clear`, kind: 'panic-fallback', lane: null });
  }
  return out;
}

export function testRequest(): RestRequest {
  return { method: 'GET', path: '/product', kind: 'test', lane: null };
}

export function prewarmRequest(): RestRequest {
  return { method: 'GET', path: '/product', kind: 'prewarm', lane: null };
}

/** Human-readable one-line description, e.g. "POST /composition/layers/1/clips/5/connect true". */
export function describeRequest(r: Pick<RestRequest, 'method' | 'path' | 'body'>): string {
  return `${r.method} ${API_PREFIX}${r.path}${r.body ? ' ' + r.body : ''}`;
}
