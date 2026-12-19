// Nikita Visual Arts – nikitavisual.art
// Per-layer request ordering: requests on the same lane go out one after the
// other (a block end never overtakes the next block start); different lanes
// run in parallel. If the request in flight hangs longer than the cap, the next
// one is released anyway so a stalled request cannot delay the show for a full
// timeout. The release is reported through onOvertake.

export type LaneKey = number | null;

interface QueuedItem {
  run: (queuedMs: number) => Promise<unknown>;
  enqueuedAt: number;
}

interface LaneState {
  current: object | null;
  startedAt: number;
  queue: QueuedItem[];
  timer: ReturnType<typeof setTimeout> | undefined;
}

export class LaneQueue {
  private lanes = new Map<number, LaneState>();

  constructor(
    private readonly capMs = 150,
    private readonly now: () => number = () => performance.now(),
    private readonly onOvertake?: (lane: number) => void,
  ) {}

  enqueue(lane: LaneKey, run: (queuedMs: number) => Promise<unknown>): void {
    if (lane === null) {
      void run(0).catch(() => undefined);
      return;
    }
    let st = this.lanes.get(lane);
    if (!st) {
      st = { current: null, startedAt: 0, queue: [], timer: undefined };
      this.lanes.set(lane, st);
    }
    st.queue.push({ run, enqueuedAt: this.now() });
    if (st.current) this.armTimer(lane, st);
    else this.pump(lane, st);
  }

  /** Number of requests waiting (not in flight) on a lane. */
  pending(lane: number): number {
    return this.lanes.get(lane)?.queue.length ?? 0;
  }

  private pump(lane: number, st: LaneState): void {
    if (st.current || st.queue.length === 0) return;
    const item = st.queue.shift()!;
    const token = {};
    st.current = token;
    st.startedAt = this.now();
    this.clearTimer(st);
    const done = () => {
      if (st.current !== token) return; // already released by the cap timer
      st.current = null;
      this.clearTimer(st);
      this.pump(lane, st);
    };
    let p: Promise<unknown>;
    try { p = item.run(st.startedAt - item.enqueuedAt); } catch (e) { p = Promise.reject(e); }
    p.then(done, done);
    if (st.queue.length > 0) this.armTimer(lane, st);
  }

  private armTimer(lane: number, st: LaneState): void {
    if (st.timer !== undefined) return;
    const wait = Math.max(0, this.capMs - (this.now() - st.startedAt));
    st.timer = setTimeout(() => {
      st.timer = undefined;
      if (!st.current) return;
      st.current = null;
      this.onOvertake?.(lane);
      this.pump(lane, st);
    }, wait);
  }

  private clearTimer(st: LaneState): void {
    if (st.timer !== undefined) clearTimeout(st.timer);
    st.timer = undefined;
  }
}
