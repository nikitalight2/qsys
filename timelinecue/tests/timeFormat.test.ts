// Nikita Visual Arts – nikitavisual.art
import { describe, expect, it } from 'vitest';
import { formatHMS, formatMS, parseTime } from '../src/shared/timeFormat';

describe('formatHMS', () => {
  it('formats with millisecond precision', () => {
    expect(formatHMS(35.531)).toBe('00:00:35.531');
    expect(formatHMS(3725.0045)).toBe('01:02:05.005');
    expect(formatHMS(-25.746)).toBe('-00:00:25.746');
    expect(formatHMS(0)).toBe('00:00:00.000');
    expect(formatHMS(NaN)).toBe('00:00:00.000');
  });
  it('rounds 59.9996 up into the next minute', () => {
    expect(formatHMS(59.9996)).toBe('00:01:00.000');
  });
  it('formatMS lets minutes exceed 59', () => {
    expect(formatMS(61.277)).toBe('01:01.277');
    expect(formatMS(3700)).toBe('61:40.000');
  });
});

describe('parseTime', () => {
  it('accepts plain seconds', () => {
    expect(parseTime('16.7')).toBe(16.7);
    expect(parseTime('16,7')).toBe(16.7);
    expect(parseTime(' 4 ')).toBe(4);
    expect(parseTime('.5')).toBe(0.5);
  });
  it('accepts MM:SS.mmm and HH:MM:SS.mmm', () => {
    expect(parseTime('00:31.195')).toBe(31.195);
    expect(parseTime('1:01.277')).toBe(61.277);
    expect(parseTime('01:02:05.005')).toBe(3725.005);
  });
  it('rejects invalid entries', () => {
    for (const s of ['', 'abc', '1:60', '1:2:3:4', '1.2.3', '1:-2', '00:61.0']) expect(parseTime(s)).toBeNull();
  });
  it('round-trips with formatMS', () => {
    for (const v of [0, 0.001, 16.7, 61.277, 599.999]) expect(parseTime(formatMS(v))).toBe(v);
  });
});
