// Nikita Visual Arts – nikitavisual.art
// Transport + cue scheduler. Owns the transport state, the lookahead scheduler,
// hold/release bookkeeping and seek/pause/stop rules. Talks to the audio clock
// and the sender only through small interfaces, so it can be tested without
// Web Audio or a network.

import { Cue } from './model';
import { CueEngine, DueEvent } from './cueEngine';
import { buildEndRequest, buildStartRequest, LayerMapping, RestRequest } from './requestBuilder';

export type TransportState = 'stopped' | 'playing' | 'paused';

/** The audio clock as seen by the controller (implemented by AudioEngine). */
export interface PlaybackClock {
  readonly hasBuffer: boolean;
  readonly duration: number;
  playing: boolean;
  uAt(perfMs: number): number;
  perfAtU(u: number): number;
  play(u: number, songPos: number): Promise<void> | void;
  stop(): void;
  setLoop(loop: boolean): void;
  rebase(u: number, newU: number): void;
}

export interface ControllerDeps {
  clock: PlaybackClock;
  send: (req: RestRequest, meta: { dispatchDeltaMs?: number }) => void;
  prewarm?: () => void;
  panic?: () => void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (h: unknown) => void;
}

export interface ControllerOptions {
  outputEnabled: boolean;
  latencyOffsetMs: number;
  retriggerOnSeek: boolean;
  clearAllOnStop: boolean;
  loop: boolean;
  mapping: LayerMapping;
}

export interface FiredInfo {
  name: string;
  deltaMs: number;
  at: number;
}

export const LOOKAHEAD_SEC = 0.1;
export const TICK_MS = 10;
/** Timers are set this much early, then the last stretch is waited out precisely. */
const SPIN_MS = 2;

export class PlaybackController {
  readonly engine = new CueEngine();
  state: TransportState = 'stopped';
  lastFired: FiredInfo | null = null;
  /** Hold cues whose press (true) has been sent and not yet released. */
  readonly pressed = new Map<string, Cue>();
  /** Hold cues released because of a pause; pressed again on resume if still active. */
  private releasedOnPause = new Map<string, Cue>();
  private needsResync = true;
  private u = 0;
  private pending = new Map<number, { handle: unknown; ev: DueEvent }>();
  private nextPendingId = 1;
  private tickHandle: unknown = null;
  private listeners = new Set<() => void>();
  private opts: ControllerOptions = {
    outputEnabled: true, latencyOffsetMs: 0, retriggerOnSeek: true, clearAllOnStop: false, loop: false,
    mapping: { layerCount: 4, reverseLayerOrder: false },
  };
  onEndOfSong?: () => void;

  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (h: unknown) => void;
  private readonly setIntervalFn: (fn: () => void, ms: number) => unknown;
  private readonly clearIntervalFn: (h: unknown) => void;

  constructor(private readonly deps: ControllerDeps) {
    this.now = deps.now ?? (() => performance.now());
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    this.setIntervalFn = deps.setInterval ?? ((fn, ms) => setInterval(fn, ms));
    this.clearIntervalFn = deps.clearInterval ?? ((h) => clearInterval(h as ReturnType<typeof setInterval>));
    this.engine.configure({ offsetSec: 0, loop: false, durationSec: 0 });
  }

  // ---------- observers ----------
  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  private emit(): void {
    for (const l of this.listeners) l();
  }

  // ---------- configuration ----------
  setOptions(o: Partial<ControllerOptions>): void {
    const prevLoop = this.opts.loop;
    this.opts = { ...this.opts, ...o };
    if (o.latencyOffsetMs !== undefined) {
      this.engine.configure({ offsetSec: this.opts.latencyOffsetMs / 1000 });
      if (this.state === 'playing') this.reclaimFromNow();
    }
    if (o.loop !== undefined && o.loop !== prevLoop) this.applyLoop(o.loop);
  }

  get options(): Readonly<ControllerOptions> {
    return this.opts;
  }

  /** Replace the cue list (edits). Never fires anything by itself. */
  setCues(cues: Cue[]): void {
    this.engine.setCues(cues);
    if (this.state === 'playing') this.reclaimFromNow();
  }

  /** New song loaded (or audio replaced): full stop, then new duration. */
  loadSong(cues: Cue[], duration: number): void {
    this.stop();
    this.engine.configure({ durationSec: duration });
    this.engine.setCues(cues);
    this.emit();
  }

  // ---------- position ----------
  currentU(): number {
    return this.state === 'playing' ? this.deps.clock.uAt(this.now()) : this.u;
  }
  position(): number {
    return this.engine.songPos(this.currentU());
  }
  get duration(): number {
    return this.engine.config.durationSec;
  }

  // ---------- transport ----------
  async play(): Promise<void> {
    const clock = this.deps.clock;
    if (this.state === 'playing' || !clock.hasBuffer || this.duration <= 0) return;
    if (!this.opts.loop && this.u >= this.duration) this.seekInternal(0);
    this.deps.prewarm?.();
    const pos = this.engine.songPos(this.u);
    const resume = this.engine.resumePlan(pos, this.releasedOnPause, this.needsResync, this.opts.retriggerOnSeek);
    this.releasedOnPause.clear();
    this.needsResync = false;
    clock.setLoop(this.opts.loop);
    await clock.play(this.u, pos);
    this.state = 'playing';
    for (const c of resume) this.sendStart(c, 'retrigger', 0);
    this.tickHandle = this.setIntervalFn(() => this.tick(), TICK_MS);
    this.tick();
    this.emit();
  }

  pause(): void {
    if (this.state !== 'playing') return;
    this.u = this.currentU();
    this.haltScheduling();
    this.deps.clock.stop();
    // Nothing must stay held while paused.
    for (const c of this.pressed.values()) {
      this.sendRelease(c);
      this.releasedOnPause.set(c.id, c);
    }
    this.pressed.clear();
    this.engine.horizon = this.u;
    this.state = 'paused';
    this.emit();
  }

  togglePlay(): void {
    if (this.state === 'playing') this.pause();
    else void this.play();
  }

  stop(): void {
    const wasActive = this.state !== 'stopped' || this.pressed.size > 0;
    this.haltScheduling();
    this.deps.clock.stop();
    this.releaseAllHolds();
    this.releasedOnPause.clear();
    this.u = 0;
    this.engine.resetTo(-this.engine.config.offsetSec);
    this.needsResync = true;
    this.state = 'stopped';
    if (wasActive && this.opts.clearAllOnStop) this.deps.panic?.();
    this.emit();
  }

  /** Seek to a song position (seconds). Skipped cues never fire. */
  seek(pos: number): void {
    const D = this.duration;
    const p = Math.max(0, Math.min(D > 0 ? D : 0, pos));
    if (this.state === 'playing') {
      this.haltScheduling();
      this.engine.resetTo(p - this.engine.config.offsetSec);
      const plan = this.engine.seekPlan(p, this.pressed, this.opts.retriggerOnSeek);
      for (const c of plan.release) {
        this.sendRelease(c);
        this.pressed.delete(c.id);
      }
      this.u = p;
      void this.deps.clock.play(p, p);
      for (const c of plan.retrigger) this.sendStart(c, 'retrigger', 0);
      this.tickHandle = this.setIntervalFn(() => this.tick(), TICK_MS);
      this.tick();
    } else {
      this.seekInternal(p);
      if (this.state === 'stopped' && p > 0) this.state = 'paused';
    }
    this.emit();
  }

  private seekInternal(p: number): void {
    this.u = p;
    this.engine.resetTo(p - this.engine.config.offsetSec);
    this.needsResync = true;
  }

  /** Panic was sent: Resolume has nothing connected, so nothing is held any more. */
  notePanic(): void {
    this.pressed.clear();
    this.releasedOnPause.clear();
    this.emit();
  }

  dispose(): void {
    this.haltScheduling();
    this.deps.clock.stop();
    this.listeners.clear();
  }

  // ---------- scheduler ----------
  /** Lookahead tick: claim events due in the next LOOKAHEAD_SEC and time each one precisely. */
  tick(): void {
    if (this.state !== 'playing') return;
    const D = this.duration;
    const nowU = this.currentU();
    if (!this.opts.loop && nowU >= D) {
      this.endOfSong();
      return;
    }
    const due = this.engine.claim(nowU + LOOKAHEAD_SEC);
    for (const ev of due) this.schedule(ev);
  }

  private schedule(ev: DueEvent): void {
    const target = this.deps.clock.perfAtU(ev.sendAt);
    const delay = target - this.now();
    if (delay <= SPIN_MS) {
      this.dispatch(ev, target);
      return;
    }
    const id = this.nextPendingId++;
    const handle = this.setTimer(() => {
      this.pending.delete(id);
      // Wait out the last ~2 ms precisely; timers fire with millisecond jitter.
      const limit = this.now() + SPIN_MS + 1;
      while (this.now() < target && this.now() < limit) { /* spin */ }
      this.dispatch(ev, target);
    }, delay - SPIN_MS);
    this.pending.set(id, { handle, ev });
  }

  private dispatch(ev: DueEvent, targetPerf: number): void {
    const delta = this.now() - targetPerf;
    if (ev.type === 'start') this.sendStart(ev.cue, 'cue-start', delta);
    else this.sendEnd(ev.cue, delta);
  }

  private endOfSong(): void {
    // Flush ends that sit exactly on the song end (send time may be at/after D).
    const due = this.engine.claim(this.duration - this.engine.config.offsetSec + 1e-3);
    for (const ev of due) this.dispatch(ev, this.now());
    this.haltScheduling(false);
    this.deps.clock.stop();
    this.releaseAllHolds();
    this.u = this.duration;
    this.state = 'stopped';
    this.needsResync = true;
    this.emit();
    this.onEndOfSong?.();
  }

  /** Cancel pending timers and claim again from the current moment (edits, offset change). */
  private reclaimFromNow(): void {
    this.cancelPending();
    this.engine.horizon = this.currentU();
    this.tick();
  }

  private haltScheduling(cancel = true): void {
    if (this.tickHandle !== null) this.clearIntervalFn(this.tickHandle);
    this.tickHandle = null;
    if (cancel) this.cancelPending();
  }

  private cancelPending(): void {
    for (const p of this.pending.values()) this.clearTimer(p.handle);
    this.pending.clear();
  }

  private applyLoop(loop: boolean): void {
    const clock = this.deps.clock;
    if (this.state === 'playing') {
      const u = this.currentU();
      const pos = this.engine.songPos(u); // position under the old loop setting
      clock.setLoop(loop);
      clock.rebase(u, pos);
      this.engine.horizon -= u - pos;
      this.engine.configure({ loop });
      // Pending timers keep their absolute performance targets; nothing to redo.
    } else {
      this.u = this.engine.songPos(this.u);
      if (this.engine.horizon > this.u) this.engine.horizon = this.u;
      clock.setLoop(loop);
      this.engine.configure({ loop });
    }
  }

  // ---------- sending ----------
  private sendStart(cue: Cue, kind: 'cue-start' | 'retrigger', delta: number): void {
    if (!this.opts.outputEnabled) return;
    const req = buildStartRequest(cue, this.opts.mapping, kind);
    if (!req) return;
    if (cue.endBehavior === 'hold' && (cue.action.type === 'clip' || cue.action.type === 'column')) {
      this.pressed.set(cue.id, cue);
    }
    this.deps.send(req, { dispatchDeltaMs: round1(delta) });
    this.lastFired = { name: cue.name || describeCue(cue), deltaMs: round1(delta), at: Date.now() };
    this.emit();
  }

  private sendEnd(cue: Cue, delta: number): void {
    if (cue.endBehavior === 'hold') {
      // Release only what was actually pressed (also when output was muted meanwhile).
      const held = this.pressed.get(cue.id);
      if (!held) return;
      this.pressed.delete(cue.id);
      const req = buildEndRequest(held, this.opts.mapping);
      if (req) this.deps.send(req, { dispatchDeltaMs: round1(delta) });
      return;
    }
    if (!this.opts.outputEnabled) return;
    const req = buildEndRequest(cue, this.opts.mapping);
    if (req) this.deps.send(req, { dispatchDeltaMs: round1(delta) });
  }

  private sendRelease(cue: Cue): void {
    const req = buildEndRequest(cue, this.opts.mapping, 'release');
    if (req) this.deps.send(req, {});
  }

  private releaseAllHolds(): void {
    for (const c of this.pressed.values()) this.sendRelease(c);
    this.pressed.clear();
  }
}

function round1(x: number): number {
  return Math.round(x * 10) / 10;
}

export function describeCue(c: Cue): string {
  switch (c.action.type) {
    case 'clip': return `L${c.layer} clip ${c.action.clip}`;
    case 'column': return `Column ${c.action.column}`;
    case 'clearLayer': return `Clear L${c.layer}`;
    case 'customRequest': return `${c.action.method} ${c.action.path}`;
  }
}
