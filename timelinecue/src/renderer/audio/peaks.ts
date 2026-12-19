// Nikita Visual Arts – nikitavisual.art
// Waveform peaks (min/max per bucket) at a few resolutions, computed once per file.

export interface PeakLevel {
  bucketSize: number;
  min: Float32Array;
  max: Float32Array;
}

export interface Peaks {
  sampleRate: number;
  length: number;
  levels: PeakLevel[];
}

const BASE_BUCKET = 128;
const LEVEL_FACTORS = [1, 16, 256];

export function computePeaks(buffer: AudioBuffer): Peaks {
  const chans: Float32Array[] = [];
  for (let c = 0; c < Math.min(2, buffer.numberOfChannels); c++) chans.push(buffer.getChannelData(c));
  const n = buffer.length;
  const baseCount = Math.ceil(n / BASE_BUCKET);
  const min = new Float32Array(baseCount);
  const max = new Float32Array(baseCount);
  for (let b = 0; b < baseCount; b++) {
    let lo = 1, hi = -1;
    const s0 = b * BASE_BUCKET;
    const s1 = Math.min(n, s0 + BASE_BUCKET);
    for (const ch of chans) {
      for (let i = s0; i < s1; i++) {
        const v = ch[i];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    if (lo > hi) { lo = 0; hi = 0; }
    min[b] = lo;
    max[b] = hi;
  }
  const levels: PeakLevel[] = [{ bucketSize: BASE_BUCKET, min, max }];
  for (let li = 1; li < LEVEL_FACTORS.length; li++) {
    const f = LEVEL_FACTORS[li] / LEVEL_FACTORS[li - 1];
    const prev = levels[li - 1];
    const count = Math.ceil(prev.min.length / f);
    const lmin = new Float32Array(count);
    const lmax = new Float32Array(count);
    for (let b = 0; b < count; b++) {
      let lo = 1, hi = -1;
      const e = Math.min(prev.min.length, (b + 1) * f);
      for (let i = b * f; i < e; i++) {
        if (prev.min[i] < lo) lo = prev.min[i];
        if (prev.max[i] > hi) hi = prev.max[i];
      }
      lmin[b] = lo > hi ? 0 : lo;
      lmax[b] = lo > hi ? 0 : hi;
    }
    levels.push({ bucketSize: BASE_BUCKET * LEVEL_FACTORS[li], min: lmin, max: lmax });
  }
  return { sampleRate: buffer.sampleRate, length: n, levels };
}

/** Picks the coarsest level whose bucket is not wider than one pixel. */
export function pickLevel(peaks: Peaks, samplesPerPixel: number): PeakLevel {
  let best = peaks.levels[0];
  for (const l of peaks.levels) if (l.bucketSize <= samplesPerPixel) best = l;
  return best;
}
