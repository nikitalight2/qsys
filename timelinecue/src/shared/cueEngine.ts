// Nikita Visual Arts – nikitavisual.art
// Pure cue-firing logic: which start/end events are due, seek/resume plans and
// hold bookkeeping. No timers and no I/O here, so it can be unit tested.
//
// Time model: the controller works in "unwrapped" song time U (seconds since
// song position 0 of pass 0). With loop on, pass p covers [p*D, (p+1)*D).
// The engine keeps a single "horizon": every event whose send time is below the
// horizon has been claimed (dispatched or skipped). Seeking moves the horizon,
// so skipped cues are never fired.

import { Cue, cueEnd } from './model';

export type CueEventType = 'start' | 'end';

export interface CueEvent {
  cue: Cue;
  type: CueEventType;
  /** Song time of the event, seconds, within [0, D]. */
  time: number;
}

export interface DueEvent extends CueEvent {
  pass: number;
  /** Unwrapped time at which the request should leave (event time minus latency offset). */
  sendAt: number;
}

export interface EngineConfig {
  durationSec: number;
  loop: boolean;
  /** Latency offset in seconds; positive = send earlier. */
  offsetSec: number;
}

const EPS = 1e-9;

function occupiesLayer(c: Cue): boolean {
  return c.action.type === 'clip' || c.action.type === 'column';
}

/** Build the sorted event list for a song. Disabled cues produce no events. */
export function buildEvents(cues: Cue[], durationSec: number): CueEvent[] {
  const D = durationSec;
  const enabled = cues.filter((c) => c.enabled);
  const events: CueEvent[] = [];
  for (const c of enabled) {
    if (c.startSec >= D - EPS || c.startSec < 0) continue;
    events.push({ cue: c, type: 'start', time: c.startSec });
    if (c.endBehavior === 'none') continue;
    const end = Math.min(cueEnd(c), D);
    if (c.endBehavior === 'clearLayer' && isTakenOver(c, end, enabled, D)) continue;
    events.push({ cue: c, type: 'end', time: end });
  }
  events.sort(compareEvents);
  return events;
}

/**
 * A clearLayer end is skipped when a later-starting clip/column cue on the same
 * lane is active at that moment: the layer has been taken over and clearing it
 * would kill the newer cue.
 */
function isTakenOver(c: Cue, endTime: number, enabled: Cue[], D: number): boolean {
  return enabled.some((b) => {
    if (b.id === c.id || b.layer !== c.layer || !occupiesLayer(b)) return false;
    const later = b.startSec > c.startSec || (b.startSec === c.startSec && b.id > c.id);
    if (!later) return false;
    const bEnd = Math.min(cueEnd(b), D);
    return b.startSec <= endTime + EPS && endTime < bEnd - EPS;
  });
}

/** Same time: ends before starts (a release/clear must not overtake the next start), then by lane. */
export function compareEvents(a: CueEvent, b: CueEvent): number {
  if (Math.abs(a.time - b.time) > EPS) return a.time - b.time;
  if (a.type !== b.type) return a.type === 'end' ? -1 : 1;
  if (a.cue.layer !== b.cue.layer) return a.cue.layer - b.cue.layer;
  return a.cue.id < b.cue.id ? -1 : a.cue.id > b.cue.id ? 1 : 0;
}

/** Dispatch order: send time, then ends before starts, then lane. */
export function compareDue(a: DueEvent, b: DueEvent): number {
  if (Math.abs(a.sendAt - b.sendAt) > EPS) return a.sendAt - b.sendAt;
  if (a.type !== b.type) return a.type === 'end' ? -1 : 1;
  if (a.cue.layer !== b.cue.layer) return a.cue.layer - b.cue.layer;
  return a.cue.id < b.cue.id ? -1 : a.cue.id > b.cue.id ? 1 : 0;
}

export class CueEngine {
  private events: CueEvent[] = [];
  private cues: Cue[] = [];
  private cfg: EngineConfig = { durationSec: 0, loop: false, offsetSec: 0 };
  /** Unwrapped send-time horizon: events with sendAt < horizon are claimed. */
  horizon = 0;

  setCues(cues: Cue[]): void {
    this.cues = cues;
    this.events = buildEvents(cues, this.cfg.durationSec);
  }

  configure(cfg: Partial<EngineConfig>): void {
    const durationChanged = cfg.durationSec !== undefined && cfg.durationSec !== this.cfg.durationSec;
    this.cfg = { ...this.cfg, ...cfg };
    if (durationChanged) this.events = buildEvents(this.cues, this.cfg.durationSec);
  }

  get config(): EngineConfig {
    return this.cfg;
  }

  getEvents(): readonly CueEvent[] {
    return this.events;
  }

  /** Re-arm everything from unwrapped time u (seek, stop, resume after edits). */
  resetTo(u: number): void {
    this.horizon = u;
  }

  /**
   * Claim all events whose send time lies in [horizon, until). Returns them in
   * dispatch order and advances the horizon. With loop off, nothing beyond pass 0.
   */
  claim(until: number): DueEvent[] {
    const out: DueEvent[] = [];
    const from = this.horizon;
    if (until <= from) return out;
    const D = this.cfg.durationSec;
    if (D <= 0 || this.events.length === 0) { this.horizon = until; return out; }
    const off = this.cfg.offsetSec;
    // Event e of pass p has sendAt = p*D + e.time - off.
    const firstPass = this.cfg.loop ? Math.max(0, Math.floor((from + off) / D) - 1) : 0;
    const lastPass = this.cfg.loop ? Math.floor((until + off) / D) + 1 : 0;
    for (let p = firstPass; p <= lastPass; p++) {
      for (const e of this.events) {
        // An end exactly at D has the same send time as a start at 0 of the
        // next pass; compareDue sends the end first.
        const sendAt = p * D + e.time - off;
        if (sendAt >= from - EPS && sendAt < until - EPS) out.push({ ...e, pass: p, sendAt });
      }
    }
    out.sort(compareDue);
    this.horizon = until;
    return out;
  }

  /** Song-time position (within [0, D]) for an unwrapped time. */
  songPos(u: number): number {
    const D = this.cfg.durationSec;
    if (D <= 0) return 0;
    if (!this.cfg.loop) return Math.min(Math.max(0, u), D);
    const r = u % D;
    return r < 0 ? r + D : r;
  }

  /**
   * Cues that are mid-block at song position pos (start < pos < end), one per
   * lane (the latest-starting), limited to clip/column actions.
   */
  activeLayerCues(pos: number): Cue[] {
    const D = this.cfg.durationSec;
    const byLane = new Map<number, Cue>();
    for (const c of this.cues) {
      if (!c.enabled || !occupiesLayer(c)) continue;
      const end = Math.min(cueEnd(c), D);
      if (c.startSec < pos - EPS && pos < end - EPS) {
        const cur = byLane.get(c.layer);
        if (!cur || c.startSec > cur.startSec || (c.startSec === cur.startSec && c.id > cur.id)) byLane.set(c.layer, c);
      }
    }
    return [...byLane.values()].sort((a, b) => a.layer - b.layer);
  }

  /**
   * Plan for a seek while playing: which pressed holds to release and which
   * active cues to re-trigger. Holds still active at the new position stay pressed.
   */
  seekPlan(pos: number, pressed: ReadonlyMap<string, Cue>, retrigger: boolean): { release: Cue[]; retrigger: Cue[] } {
    const active = this.activeLayerCues(pos);
    const activeIds = new Set(active.map((c) => c.id));
    // Uses the pressed snapshots, so a cue deleted while held is still released.
    const release = [...pressed.values()].filter((c) => !activeIds.has(c.id));
    const re = retrigger ? active.filter((c) => !pressed.has(c.id)) : [];
    return { release, retrigger: re };
  }

  /**
   * Plan when playback (re)starts at pos. Holds released by the pause are
   * pressed again if still active; with resync (after a seek/stop/song switch
   * while paused) active cues are re-triggered when the option is on.
   */
  resumePlan(pos: number, releasedOnPause: { has(id: string): boolean }, resync: boolean, retrigger: boolean): Cue[] {
    const active = this.activeLayerCues(pos);
    return active.filter((c) => releasedOnPause.has(c.id) || (resync && retrigger));
  }

  findCue(id: string): Cue | undefined {
    return this.cues.find((c) => c.id === id);
  }
}
