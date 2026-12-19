// Nikita Visual Arts – nikitavisual.art
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LaneQueue } from '../src/shared/laneQueue';

function deferred() {
  let resolve!: () => void;
  const p = new Promise<void>((r) => { resolve = r; });
  return { p, resolve };
}

describe('LaneQueue', () => {
  afterEach(() => vi.useRealTimers());

  it('serialises one lane and runs lanes in parallel', async () => {
    const q = new LaneQueue(10_000);
    const log: string[] = [];
    const d1 = deferred();
    const d2 = deferred();
    q.enqueue(1, async () => { log.push('1a-start'); await d1.p; log.push('1a-end'); });
    q.enqueue(1, async () => { log.push('1b-start'); });
    q.enqueue(2, async () => { log.push('2a-start'); await d2.p; });
    expect(log).toEqual(['1a-start', '2a-start']);
    expect(q.pending(1)).toBe(1);
    d1.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(log).toEqual(['1a-start', '2a-start', '1a-end', '1b-start']);
    d2.resolve();
  });

  it('lane null runs immediately', () => {
    const q = new LaneQueue();
    const log: string[] = [];
    q.enqueue(null, async () => { log.push('a'); await new Promise(() => undefined); });
    q.enqueue(null, async () => { log.push('b'); });
    expect(log).toEqual(['a', 'b']);
  });

  it('a request that hangs past the cap releases the next one and reports it', async () => {
    vi.useFakeTimers();
    let t = 0;
    const overtakes: number[] = [];
    const q = new LaneQueue(150, () => t, (lane) => overtakes.push(lane));
    const log: string[] = [];
    q.enqueue(3, async () => { log.push('hang'); await new Promise(() => undefined); });
    q.enqueue(3, async (queuedMs) => { log.push(`next after ${queuedMs}`); });
    expect(log).toEqual(['hang']);
    t = 150;
    vi.advanceTimersByTime(150);
    expect(log).toEqual(['hang', 'next after 150']);
    expect(overtakes).toEqual([3]);
  });

  it('a failing request does not block the lane', async () => {
    const q = new LaneQueue();
    const log: string[] = [];
    q.enqueue(1, async () => { throw new Error('boom'); });
    q.enqueue(1, async () => { log.push('second'); });
    await new Promise((r) => setTimeout(r, 0));
    expect(log).toEqual(['second']);
  });
});
