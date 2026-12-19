// Nikita Visual Arts – nikitavisual.art
import { describe, expect, it } from 'vitest';
import { CueEngine, buildEvents } from '../src/shared/cueEngine';
import { cue } from './helpers';

const label = (e: { cue: { name: string }; type: string }) => `${e.cue.name}:${e.type}`;

describe('buildEvents', () => {
  it('orders by time with ends before starts at the same time', () => {
    const a = cue(1, 0, 2, { type: 'clip', clip: 1 }, 'hold', { name: 'a' });
    const b = cue(1, 2, 2, { type: 'clip', clip: 2 }, 'hold', { name: 'b' });
    expect(buildEvents([b, a], 10).map(label)).toEqual(['a:start', 'a:end', 'b:start', 'b:end']);
  });
  it('skips disabled cues and cues starting after the song end', () => {
    const a = cue(1, 1, 1, undefined, undefined, { enabled: false, name: 'a' });
    const b = cue(1, 12, 1, undefined, undefined, { name: 'b' });
    expect(buildEvents([a, b], 10)).toEqual([]);
  });
  it('clamps ends to the song end', () => {
    const a = cue(1, 9, 5, undefined, 'clearLayer', { name: 'a' });
    expect(buildEvents([a], 10).map((e) => e.time)).toEqual([9, 10]);
  });
  it('drops a clearLayer end when a later clip cue on the same lane is active', () => {
    const a = cue(1, 0, 2, { type: 'clip', clip: 1 }, 'clearLayer', { name: 'a' });
    const b = cue(1, 2, 2, { type: 'clip', clip: 2 }, 'clearLayer', { name: 'b' }); // back to back
    const c = cue(2, 1, 5, { type: 'clip', clip: 2 }, 'clearLayer', { name: 'c' }); // other lane, no effect
    expect(buildEvents([a, b, c], 10).map(label)).toEqual(['a:start', 'c:start', 'b:start', 'b:end', 'c:end']);
  });
  it('keeps the clearLayer end when the later cue on the lane is a custom request', () => {
    const a = cue(1, 0, 2, { type: 'clip', clip: 1 }, 'clearLayer', { name: 'a' });
    const b = cue(1, 1, 3, { type: 'customRequest', method: 'PUT', path: '/x' }, 'none', { name: 'b' });
    expect(buildEvents([a, b], 10).map(label)).toEqual(['a:start', 'b:start', 'a:end']);
  });
});

describe('CueEngine.claim', () => {
  function engine(cues: ReturnType<typeof cue>[], D = 10, loop = false, offsetSec = 0) {
    const e = new CueEngine();
    e.configure({ durationSec: D, loop, offsetSec });
    e.setCues(cues);
    e.resetTo(-offsetSec);
    return e;
  }
  it('claims each event once, in windows', () => {
    const a = cue(1, 1, 1, undefined, 'clearLayer', { name: 'a' });
    const b = cue(2, 1.05, 1, undefined, 'none', { name: 'b' });
    const e = engine([a, b]);
    expect(e.claim(0.9).map(label)).toEqual([]);
    expect(e.claim(1.0).map(label)).toEqual([]); // window is [from, until)
    expect(e.claim(1.1).map(label)).toEqual(['a:start', 'b:start']);
    expect(e.claim(1.1).map(label)).toEqual([]);
    expect(e.claim(3).map(label)).toEqual(['a:end']);
  });
  it('seeking forward skips cues in between', () => {
    const cues = [1, 2, 3, 4].map((t) => cue(1, t, 0.5, undefined, 'none', { name: `t${t}` }));
    const e = engine(cues);
    e.claim(1.5);
    e.resetTo(3.2);
    expect(e.claim(10).map(label)).toEqual(['t4:start']);
  });
  it('seeking backward re-arms cues after the new position', () => {
    const cues = [1, 2].map((t) => cue(1, t, 0.5, undefined, 'none', { name: `t${t}` }));
    const e = engine(cues);
    e.claim(5);
    e.resetTo(1.5);
    expect(e.claim(5).map(label)).toEqual(['t2:start']);
  });
  it('applies the latency offset (positive = earlier)', () => {
    const a = cue(1, 1, 1, undefined, 'none', { name: 'a' });
    const e = engine([a], 10, false, 0.05);
    const due = e.claim(0.96);
    expect(due.map(label)).toEqual(['a:start']);
    expect(due[0].sendAt).toBeCloseTo(0.95, 9);
  });
  it('with a positive offset, starting at 0 still fires a cue at 0', () => {
    const a = cue(1, 0, 1, undefined, 'none', { name: 'a' });
    const e = engine([a], 10, false, 0.1);
    expect(e.claim(0.05).map(label)).toEqual(['a:start']);
  });
  it('loops: events fire again in the next pass, end at D before start at 0', () => {
    const a = cue(1, 0, 10, { type: 'clip', clip: 1 }, 'hold', { name: 'a' });
    const e = engine([a], 10, true);
    expect(e.claim(0.05).map(label)).toEqual(['a:start']);
    const wrap = e.claim(10.05);
    expect(wrap.map(label)).toEqual(['a:end', 'a:start']);
    expect(wrap.map((d) => d.pass)).toEqual([0, 1]);
    expect(e.songPos(10.05)).toBeCloseTo(0.05, 9);
  });
  it('no loop: nothing beyond the first pass', () => {
    const a = cue(1, 0.5, 1, undefined, 'none', { name: 'a' });
    const e = engine([a], 10, false);
    expect(e.claim(30).map(label)).toEqual(['a:start']);
  });
});

describe('seek and resume plans', () => {
  const e = new CueEngine();
  const a = cue(1, 0, 4, { type: 'clip', clip: 1 }, 'clearLayer', { name: 'a' });
  const b = cue(1, 2, 4, { type: 'clip', clip: 2 }, 'clearLayer', { name: 'b' });
  const h = cue(2, 1, 4, { type: 'column', column: 2 }, 'hold', { name: 'h' });
  const x = cue(3, 1, 4, { type: 'customRequest', method: 'PUT', path: '/x' }, 'none', { name: 'x' });
  e.configure({ durationSec: 20 });
  e.setCues([a, b, h, x]);

  it('active cue per lane is the latest-starting clip/column cue', () => {
    expect(e.activeLayerCues(3).map((c) => c.name)).toEqual(['b', 'h']);
    expect(e.activeLayerCues(2).map((c) => c.name)).toEqual(['a', 'h']); // b starts exactly at 2: fires normally
    expect(e.activeLayerCues(10)).toEqual([]);
  });
  it('seek plan releases pressed holds that are no longer active and retriggers the rest', () => {
    const pressed = new Map([[h.id, h]]);
    expect(e.seekPlan(3, pressed, true)).toEqual({ release: [], retrigger: [b] });
    expect(e.seekPlan(8, pressed, true)).toEqual({ release: [h], retrigger: [] });
    expect(e.seekPlan(3, new Map(), false)).toEqual({ release: [], retrigger: [] });
  });
  it('resume plan re-presses paused holds; resync re-triggers active cues', () => {
    const released = new Map([[h.id, h]]);
    expect(e.resumePlan(3, released, false, true).map((c) => c.name)).toEqual(['h']);
    expect(e.resumePlan(3, new Map(), true, true).map((c) => c.name)).toEqual(['b', 'h']);
    expect(e.resumePlan(3, new Map(), true, false)).toEqual([]);
  });
});
