// Nikita Visual Arts – nikitavisual.art
import { describe, expect, it } from 'vitest';
import { PlaybackClock, PlaybackController } from '../src/shared/playbackController';
import { RestRequest } from '../src/shared/requestBuilder';
import { Cue } from '../src/shared/model';
import { cue } from './helpers';

/** Deterministic test rig: a fake clock in ms, fake timers and a recording sender. */
function rig(cues: Cue[], D = 10, opts: Partial<Parameters<PlaybackController['setOptions']>[0]> = {}) {
  let now = 1000;
  const timers: { at: number; fn: () => void; id: number; interval?: number }[] = [];
  let nextId = 1;
  const sent: { atMs: number; req: RestRequest }[] = [];
  let panics = 0;
  const clock: PlaybackClock & { startOffset: number; startPerf: number; loop: boolean } = {
    hasBuffer: true,
    duration: D,
    playing: false,
    startOffset: 0,
    startPerf: 0,
    loop: false,
    uAt: (perf) => clock.startOffset + (perf - clock.startPerf) / 1000,
    perfAtU: (u) => clock.startPerf + (u - clock.startOffset) * 1000,
    play: (u) => { clock.startOffset = u; clock.startPerf = now; clock.playing = true; },
    stop: () => { clock.playing = false; },
    setLoop: (l) => { clock.loop = l; },
    rebase: (u, newU) => { clock.startOffset += newU - u; },
  };
  const c = new PlaybackController({
    clock,
    send: (req) => sent.push({ atMs: now, req }),
    panic: () => { panics++; },
    now: () => now,
    // Fire timers 4 ms late (the controller's early margin) so its final precise wait ends at once.
    setTimer: (fn, ms) => { const id = nextId++; timers.push({ at: now + ms + 4, fn, id }); return id; },
    clearTimer: (h) => { const i = timers.findIndex((t) => t.id === h); if (i >= 0) timers.splice(i, 1); },
    setInterval: (fn, ms) => { const id = nextId++; timers.push({ at: now + ms, fn, id, interval: ms }); return id; },
    clearInterval: (h) => { const i = timers.findIndex((t) => t.id === h); if (i >= 0) timers.splice(i, 1); },
  });
  c.setOptions({ mapping: { layerCount: 4, reverseLayerOrder: false }, ...opts });
  c.loadSong(cues, D);
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > end) break;
      now = Math.max(now, t.at);
      if (t.interval) t.at += t.interval; else timers.shift();
      t.fn();
    }
    now = end;
  };
  const songMs = (atMs: number) => atMs; // helper for readability
  return { c, sent, advance, clock, get now() { return now; }, songMs, get panics() { return panics; } };
}

const paths = (s: { req: RestRequest }[]) => s.map((x) => `${x.req.path}${x.req.body ? ' ' + x.req.body : ''}`);

describe('PlaybackController', () => {
  it('fires start and end requests at their times', async () => {
    const a = cue(1, 1, 2, { type: 'clip', clip: 5 }, 'clearLayer');
    const r = rig([a]);
    const t0 = r.now;
    await r.c.play();
    r.advance(5000);
    expect(paths(r.sent)).toEqual(['/composition/layers/1/clips/5/connect', '/composition/layers/1/clear']);
    expect(r.sent[0].atMs - t0).toBeCloseTo(1000, 0);
    expect(r.sent[1].atMs - t0).toBeCloseTo(3000, 0);
  });

  it('applies the latency offset', async () => {
    const a = cue(1, 1, 2, { type: 'clip', clip: 1 }, 'none');
    const r = rig([a], 10, { latencyOffsetMs: 40 });
    const t0 = r.now;
    await r.c.play();
    r.advance(2000);
    expect(r.sent[0].atMs - t0).toBeCloseTo(960, 0);
  });

  it('seeking forward does not fire skipped cues; re-triggers the active clip', async () => {
    const cues = [1, 2, 3].map((t) => cue(1, t, 1, { type: 'clip', clip: t }, 'none'));
    const mid = cue(2, 4, 4, { type: 'clip', clip: 9 }, 'none');
    const r = rig([...cues, mid]);
    await r.c.play();
    r.advance(500);
    r.c.seek(5);
    r.advance(100);
    expect(paths(r.sent)).toEqual(['/composition/layers/2/clips/9/connect']);
    expect(r.sent[0].req.kind).toBe('retrigger');
    r.c.seek(0.5);
    r.advance(1000);
    expect(paths(r.sent).slice(1)).toEqual(['/composition/layers/1/clips/1/connect']);
  });

  it('re-trigger on seek can be switched off', async () => {
    const mid = cue(2, 4, 4, { type: 'clip', clip: 9 }, 'none');
    const r = rig([mid], 10, { retriggerOnSeek: false });
    await r.c.play();
    r.c.seek(5);
    r.advance(100);
    expect(r.sent).toEqual([]);
  });

  it('hold: press at start, release at end, release on pause, re-press on resume', async () => {
    const h = cue(1, 1, 3, { type: 'clip', clip: 2 }, 'hold');
    const r = rig([h]);
    await r.c.play();
    r.advance(1500);
    expect(paths(r.sent)).toEqual(['/composition/layers/1/clips/2/connect true']);
    r.c.pause();
    expect(paths(r.sent).at(-1)).toBe('/composition/layers/1/clips/2/connect false');
    r.advance(5000); // nothing while paused
    expect(r.sent.length).toBe(2);
    await r.c.play();
    expect(paths(r.sent).at(-1)).toBe('/composition/layers/1/clips/2/connect true');
    r.advance(3000);
    expect(paths(r.sent).at(-1)).toBe('/composition/layers/1/clips/2/connect false');
    expect(r.sent.length).toBe(4);
    expect(r.c.pressed.size).toBe(0);
  });

  it('stop releases holds and re-arms all cues', async () => {
    const h = cue(1, 0.5, 5, { type: 'column', column: 2 }, 'hold');
    const r = rig([h]);
    await r.c.play();
    r.advance(1000);
    r.c.stop();
    expect(paths(r.sent)).toEqual(['/composition/columns/2/connect true', '/composition/columns/2/connect false']);
    await r.c.play();
    r.advance(1000);
    expect(paths(r.sent).at(-1)).toBe('/composition/columns/2/connect true');
  });

  it('clear-all on stop is optional', async () => {
    const r = rig([cue(1, 0.5, 1)], 10, { clearAllOnStop: true });
    await r.c.play();
    r.advance(100);
    r.c.stop();
    expect(r.panics).toBe(1);
  });

  it('output off mutes cues instantly but still releases held cues', async () => {
    const h = cue(1, 0.5, 2, { type: 'clip', clip: 2 }, 'hold');
    const other = cue(2, 1, 1, { type: 'clip', clip: 3 }, 'clearLayer');
    const r = rig([h, other]);
    await r.c.play();
    r.advance(600);
    r.c.setOptions({ outputEnabled: false });
    r.advance(5000);
    expect(paths(r.sent)).toEqual(['/composition/layers/1/clips/2/connect true', '/composition/layers/1/clips/2/connect false']);
  });

  it('editing cues while paused never sends anything', async () => {
    const a = cue(1, 2, 1, { type: 'clip', clip: 1 }, 'clearLayer');
    const r = rig([a]);
    r.c.seek(3);
    r.c.setCues([{ ...a, startSec: 2.5 }]);
    r.c.setCues([{ ...a, startSec: 3.5 }]); // dragged across the playhead
    r.advance(2000);
    expect(r.sent).toEqual([]);
    await r.c.play();
    r.advance(1000);
    expect(paths(r.sent)).toEqual(['/composition/layers/1/clips/1/connect']);
  });

  it('a cue moved during playback fires at its new time, once', async () => {
    const a = cue(1, 1, 0.5, { type: 'clip', clip: 1 }, 'none');
    const r = rig([a]);
    const t0 = r.now;
    await r.c.play();
    r.advance(950); // start is inside the lookahead window, timer pending
    r.c.setCues([{ ...a, startSec: 1.5 }]);
    r.advance(2000);
    expect(r.sent.length).toBe(1);
    expect(r.sent[0].atMs - t0).toBeCloseTo(1500, 0);
  });

  it('loop wraps and fires cues again', async () => {
    const a = cue(1, 0.2, 0.5, { type: 'clip', clip: 1 }, 'none');
    const r = rig([a], 2, { loop: true });
    await r.c.play();
    r.advance(4500);
    expect(r.sent.length).toBe(3); // 0.2, 2.2, 4.2
    expect(r.c.state).toBe('playing');
  });

  it('end of song stops, flushes ends at the song end and releases holds', async () => {
    const h = cue(1, 1, 50, { type: 'clip', clip: 1 }, 'hold');
    const c2 = cue(2, 1, 1, { type: 'clip', clip: 1 }, 'clearLayer');
    const r = rig([h, c2], 3);
    let ended = 0;
    r.c.onEndOfSong = () => ended++;
    await r.c.play();
    r.advance(3100);
    expect(r.c.state).toBe('stopped');
    expect(ended).toBe(1);
    expect(paths(r.sent)).toEqual([
      '/composition/layers/1/clips/1/connect true',
      '/composition/layers/2/clips/1/connect',
      '/composition/layers/2/clear',
      '/composition/layers/1/clips/1/connect false',
    ]);
    expect(r.c.position()).toBe(3);
  });

  it('pause and resume do not repeat already fired cues', async () => {
    const cues = [0.5, 1.5].map((t) => cue(1, t, 0.2, { type: 'clip', clip: 1 }, 'none'));
    const r = rig(cues);
    await r.c.play();
    r.advance(1000);
    r.c.pause();
    await r.c.play();
    r.advance(1000);
    expect(r.sent.length).toBe(2);
  });

  it('seek while paused re-triggers the active cue on play', async () => {
    const a = cue(1, 1, 5, { type: 'clip', clip: 4 }, 'clearLayer');
    const r = rig([a]);
    r.c.seek(3);
    expect(r.sent).toEqual([]);
    await r.c.play();
    expect(paths(r.sent)).toEqual(['/composition/layers/1/clips/4/connect']);
  });
});
