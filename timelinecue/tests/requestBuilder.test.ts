// Nikita Visual Arts – nikitavisual.art
import { describe, expect, it } from 'vitest';
import {
  buildEndRequest, buildStartRequest, checkRequestSafety, normalizePath, panicFallbackRequests, panicRequest,
  testRequest, validateCustomRequest,
} from '../src/shared/requestBuilder';
import { cue } from './helpers';

const map = { layerCount: 4, reverseLayerOrder: false };

describe('clip and column requests', () => {
  it('clip start is a short click without body', () => {
    const r = buildStartRequest(cue(2, 0, 1, { type: 'clip', clip: 5 }), map)!;
    expect(r).toMatchObject({ method: 'POST', path: '/composition/layers/2/clips/5/connect', lane: 2, kind: 'cue-start' });
    expect(r.body).toBeUndefined();
  });
  it('clip end with clearLayer clears the layer', () => {
    const r = buildEndRequest(cue(3, 0, 1, { type: 'clip', clip: 1 }, 'clearLayer'), map)!;
    expect(r).toMatchObject({ method: 'POST', path: '/composition/layers/3/clear', lane: 3 });
    expect(r.body).toBeUndefined();
  });
  it('hold sends true at start and false at end', () => {
    const c = cue(1, 0, 1, { type: 'clip', clip: 2 }, 'hold');
    expect(buildStartRequest(c, map)!.body).toBe('true');
    const end = buildEndRequest(c, map)!;
    expect(end.path).toBe('/composition/layers/1/clips/2/connect');
    expect(end.body).toBe('false');
  });
  it('column connect', () => {
    const c = cue(1, 0, 1, { type: 'column', column: 3 }, 'none');
    expect(buildStartRequest(c, map)!.path).toBe('/composition/columns/3/connect');
    expect(buildEndRequest(c, map)).toBeNull();
    const h = cue(1, 0, 1, { type: 'column', column: 3 }, 'hold');
    expect(buildEndRequest(h, map)).toMatchObject({ path: '/composition/columns/3/connect', body: 'false' });
  });
  it('clearLayer action', () => {
    expect(buildStartRequest(cue(4, 0, 1, { type: 'clearLayer' }, 'none'), map)!.path).toBe('/composition/layers/4/clear');
  });
  it('reverse layer order maps lane i to layerCount - i + 1', () => {
    const rev = { layerCount: 4, reverseLayerOrder: true };
    expect(buildStartRequest(cue(1, 0, 1, { type: 'clip', clip: 1 }), rev)!.path).toBe('/composition/layers/4/clips/1/connect');
    expect(buildEndRequest(cue(4, 0, 1, { type: 'clip', clip: 1 }), rev)!.path).toBe('/composition/layers/1/clear');
  });
});

describe('custom requests', () => {
  it('builds PUT with JSON body and strips /api/v1 prefix', () => {
    const c = cue(1, 0, 1, { type: 'customRequest', method: 'PUT', path: '/api/v1/parameter/by-id/123', body: ' {"value": 0.5} ' }, 'none');
    expect(buildStartRequest(c, map)).toMatchObject({ method: 'PUT', path: '/parameter/by-id/123', body: '{"value": 0.5}' });
  });
  it('accepts path without leading slash', () => {
    expect(normalizePath('composition/columns/3/connect')).toBe('/composition/columns/3/connect');
    expect(normalizePath('http://10.0.0.5:8080/api/v1/composition/columns/3/connect')).toBe('/composition/columns/3/connect');
  });
  it('refuses forbidden requests', () => {
    const bad: [string, string][] = [
      ['DELETE', '/composition/layers/1/clips/1'],
      ['POST', '/composition/layers/1/clearclips'],
      ['POST', '/composition/layers/1/ClearClips'],
      ['POST', '/composition/layers/by-id/55/clearclips'],
      ['POST', '/composition/new'],
      ['POST', '/composition/open'],
      ['PUT', '/composition/open?x=1'],
      ['POST', '/composition/%6Eew'],
      ['POST', '/composition/../composition/new'],
      ['PATCH', '/composition/layers/1/clear'],
    ];
    for (const [m, p] of bad) expect(checkRequestSafety(m, p), `${m} ${p}`).not.toBeNull();
    expect(validateCustomRequest('DELETE', '/composition/layers/1')).toMatch(/DELETE/);
    expect(validateCustomRequest('GET', '/product')).not.toBeNull();
    const c = cue(1, 0, 1, { type: 'customRequest', method: 'POST', path: '/composition/layers/1/clearclips' }, 'none');
    expect(buildStartRequest(c, map)).toBeNull();
  });
  it('rejects invalid JSON bodies', () => {
    expect(validateCustomRequest('PUT', '/parameter/by-id/1', '{value: 1}')).toMatch(/JSON/);
    expect(validateCustomRequest('PUT', '/parameter/by-id/1', '{"value": 1}')).toBeNull();
  });
  it('allows the normal endpoints', () => {
    for (const p of ['/composition/layers/1/clips/1/connect', '/composition/columns/2/connect', '/composition/layers/1/clear', '/composition/disconnect-all']) {
      expect(checkRequestSafety('POST', p)).toBeNull();
    }
    expect(checkRequestSafety('GET', '/product')).toBeNull();
  });
});

describe('panic and test', () => {
  it('panic and fallback', () => {
    expect(panicRequest()).toMatchObject({ method: 'POST', path: '/composition/disconnect-all', lane: null });
    expect(panicFallbackRequests(3).map((r) => r.path)).toEqual([
      '/composition/layers/1/clear', '/composition/layers/2/clear', '/composition/layers/3/clear',
    ]);
  });
  it('test is a read-only GET /product', () => {
    expect(testRequest()).toMatchObject({ method: 'GET', path: '/product' });
  });
});
