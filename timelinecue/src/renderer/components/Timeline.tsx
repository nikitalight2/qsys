// Nikita Visual Arts – nikitavisual.art
// Canvas timeline: ruler, waveform, layer lanes, cue blocks and playhead.
// The base layer is redrawn only when something changes; the playhead is
// drawn on a separate overlay canvas every animation frame.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Cue, MIN_CUE_DURATION, Song, cueEnd, laneToResolumeLayer, roundMs } from '../../shared/model';
import { formatMS, formatSecShort } from '../../shared/timeFormat';
import { Peaks, pickLevel } from '../audio/peaks';

export const LABEL_W = 86;
const RULER_H = 24;
const SNAP_PX = 8;
const EDGE_PX = 6;
const GRID = 0.1;
export const MIN_PPS = 2;
export const MAX_PPS = 2000;
const FOLLOW_SUSPEND_MS = 4000;

export interface TimelineProps {
  song: Song;
  peaks: Peaks | null;
  audioDuration: number;
  audioNote: string | null;
  layerCount: number;
  reverseLayerOrder: boolean;
  pps: number;
  scrollX: number;
  onView: (v: { pps?: number; scrollX?: number }) => void;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onCommitCue: (c: Cue) => void;
  onCreateCue: (lane: number, t: number) => void;
  getPosition: () => number;
  isPlaying: () => boolean;
  onSeek: (t: number) => void;
  follow: boolean;
  fitRequest: number;
}

type DragMode = 'move' | 'trimStart' | 'trimEnd';
interface DragState {
  mode: DragMode;
  orig: Cue;
  downX: number;
  downY: number;
  moved: boolean;
  preview: Cue;
}

export function contentDuration(song: Song, audioDuration: number): number {
  const maxEnd = song.cues.reduce((m, c) => Math.max(m, cueEnd(c)), 0);
  return Math.max(audioDuration, maxEnd + 1, 10);
}

interface Layout {
  w: number;
  h: number;
  waveTop: number;
  waveH: number;
  lanesTop: number;
  laneH: number;
}

function computeLayout(w: number, h: number, lanes: number): Layout {
  const waveH = Math.round(Math.max(60, Math.min(170, h * 0.3)));
  const lanesTop = RULER_H + waveH;
  const laneH = Math.max(18, Math.min(72, Math.floor((h - lanesTop) / Math.max(1, lanes))));
  return { w, h, waveTop: RULER_H, waveH, lanesTop, laneH };
}

const TICK_STEPS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

function overlapFlags(cues: Cue[]): { left: Set<string>; right: Set<string> } {
  const left = new Set<string>();
  const right = new Set<string>();
  const byLane = new Map<number, Cue[]>();
  for (const c of cues) {
    if (!byLane.has(c.layer)) byLane.set(c.layer, []);
    byLane.get(c.layer)!.push(c);
  }
  for (const list of byLane.values()) {
    list.sort((a, b) => a.startSec - b.startSec);
    let maxEnd = -Infinity;
    let maxEndCue: Cue | null = null;
    for (const c of list) {
      if (maxEndCue && c.startSec < maxEnd - 1e-6) {
        left.add(c.id);
        right.add(maxEndCue.id);
      }
      if (cueEnd(c) > maxEnd) { maxEnd = cueEnd(c); maxEndCue = c; }
    }
  }
  return { left, right };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function readableText(hex: string): string {
  const v = parseInt(hex.slice(1), 16);
  const r = (v >> 16) & 255, g = (v >> 8) & 255, b = v & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#14161b' : '#ffffff';
}

export function Timeline(props: TimelineProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLCanvasElement>(null);
  const overRef = useRef<HTMLCanvasElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 400 });
  const dragRef = useRef<DragState | null>(null);
  const [, setDragTick] = useState(0);
  const propsRef = useRef(props);
  propsRef.current = props;
  const suspendFollowUntil = useRef(0);
  const scrubbing = useRef(false);
  const [hoverCursor, setHoverCursor] = useState('default');

  const D = contentDuration(props.song, props.audioDuration);
  const layout = computeLayout(size.w, size.h, props.layerCount);
  const viewW = Math.max(1, size.w - LABEL_W);
  const maxScroll = Math.max(0, D * props.pps - viewW);

  const xOf = useCallback((t: number) => LABEL_W + t * propsRef.current.pps - propsRef.current.scrollX, []);
  const tOf = useCallback((x: number) => (x - LABEL_W + propsRef.current.scrollX) / propsRef.current.pps, []);

  // ----- size -----
  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize({ w: Math.max(200, Math.floor(r.width)), h: Math.max(120, Math.floor(r.height)) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ----- fit -----
  const fit = useCallback(() => {
    const p = propsRef.current;
    const d = contentDuration(p.song, p.audioDuration);
    const pps = Math.max(MIN_PPS, Math.min(MAX_PPS, viewW / d));
    p.onView({ pps, scrollX: 0 });
  }, [viewW]);
  useEffect(() => { fit(); }, [props.fitRequest, props.song.id, props.audioDuration > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep scroll in range when zoom/size changes.
  useEffect(() => {
    if (props.scrollX > maxScroll + 0.5) props.onView({ scrollX: maxScroll });
    if (props.scrollX < 0) props.onView({ scrollX: 0 });
  }, [maxScroll, props.scrollX]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync the native scrollbar.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && Math.abs(el.scrollLeft - props.scrollX) > 1) el.scrollLeft = props.scrollX;
  }, [props.scrollX, props.pps]);

  // ----- base drawing -----
  const cuesForDraw = (): Cue[] => {
    const drag = dragRef.current;
    if (!drag || !drag.moved) return props.song.cues;
    return props.song.cues.map((c) => (c.id === drag.preview.id ? drag.preview : c));
  };

  useEffect(() => {
    const cv = baseRef.current!;
    const dpr = window.devicePixelRatio || 1;
    cv.width = size.w * dpr;
    cv.height = size.h * dpr;
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const p = props;
    const L = layout;
    const x = (t: number) => LABEL_W + t * p.pps - p.scrollX;

    ctx.fillStyle = '#15171c';
    ctx.fillRect(0, 0, L.w, L.h);

    // Lanes
    for (let i = 0; i < p.layerCount; i++) {
      const y = L.lanesTop + i * L.laneH;
      ctx.fillStyle = i % 2 === 0 ? '#1b1e25' : '#181a20';
      ctx.fillRect(LABEL_W, y, L.w - LABEL_W, L.laneH);
      ctx.fillStyle = '#23262e';
      ctx.fillRect(LABEL_W, y + L.laneH - 1, L.w - LABEL_W, 1);
    }

    // Grid lines from ruler steps
    const step = TICK_STEPS.find((s) => s * p.pps >= 80) ?? 600;
    const minor = step / (step >= 1 && step % 5 === 0 ? 5 : step === 2 || step === 0.2 || step === 0.02 ? 4 : 5);
    const tStart = Math.max(0, Math.floor(p.scrollX / p.pps / minor) * minor);
    const tEnd = (p.scrollX + L.w) / p.pps;
    for (let t = tStart; t <= tEnd; t += minor) {
      const gx = Math.round(x(t)) + 0.5;
      if (gx < LABEL_W) continue;
      const isMajor = Math.abs(t / step - Math.round(t / step)) < 1e-6;
      ctx.fillStyle = isMajor ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.025)';
      ctx.fillRect(gx - 0.5, L.lanesTop, 1, L.h - L.lanesTop);
    }

    // Waveform area
    ctx.fillStyle = '#111317';
    ctx.fillRect(LABEL_W, L.waveTop, L.w - LABEL_W, L.waveH);
    const mid = L.waveTop + L.waveH / 2;
    if (p.peaks && p.audioDuration > 0) {
      const pk = p.peaks;
      const spp = pk.sampleRate / p.pps;
      const lvl = pickLevel(pk, spp);
      const amp = L.waveH / 2 - 4;
      ctx.fillStyle = '#4f9fdc';
      const n = lvl.min.length;
      for (let px = LABEL_W; px < L.w; px++) {
        const t0 = (px - LABEL_W + p.scrollX) / p.pps;
        const t1 = t0 + 1 / p.pps;
        if (t1 <= 0 || t0 >= p.audioDuration) continue;
        let b0 = Math.floor((t0 * pk.sampleRate) / lvl.bucketSize);
        let b1 = Math.ceil((t1 * pk.sampleRate) / lvl.bucketSize);
        b0 = Math.max(0, Math.min(n - 1, b0));
        b1 = Math.max(b0 + 1, Math.min(n, b1));
        let lo = 1, hi = -1;
        for (let b = b0; b < b1; b++) {
          if (lvl.min[b] < lo) lo = lvl.min[b];
          if (lvl.max[b] > hi) hi = lvl.max[b];
        }
        if (lo > hi) continue;
        const y0 = mid - hi * amp;
        const y1 = mid - lo * amp;
        ctx.fillRect(px, y0, 1, Math.max(1, y1 - y0));
      }
      // Song end marker
      const ex = x(p.audioDuration);
      if (ex > LABEL_W && ex < L.w) {
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(Math.round(ex), RULER_H, 1, L.h - RULER_H);
      }
      if (ex < L.w) {
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(Math.max(LABEL_W, ex + 1), RULER_H, L.w, L.h - RULER_H);
      }
    } else {
      ctx.fillStyle = '#2a2e38';
      ctx.fillRect(LABEL_W, mid, L.w - LABEL_W, 1);
      if (p.audioNote) {
        ctx.fillStyle = '#8b93a5';
        ctx.font = '12px system-ui, "Segoe UI", sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.audioNote, LABEL_W + 14, mid - 12);
      }
    }
    ctx.fillStyle = '#2a2e38';
    ctx.fillRect(LABEL_W, L.waveTop + L.waveH - 1, L.w - LABEL_W, 1);

    // Ruler
    ctx.fillStyle = '#1d2027';
    ctx.fillRect(LABEL_W, 0, L.w - LABEL_W, RULER_H);
    ctx.fillStyle = '#2f333d';
    ctx.fillRect(LABEL_W, RULER_H - 1, L.w - LABEL_W, 1);
    ctx.font = '10px "Cascadia Mono", Consolas, "SF Mono", monospace';
    ctx.textBaseline = 'top';
    for (let t = tStart; t <= tEnd; t += minor) {
      const gx = Math.round(x(t)) + 0.5;
      if (gx < LABEL_W) continue;
      const isMajor = Math.abs(t / step - Math.round(t / step)) < 1e-6;
      ctx.fillStyle = isMajor ? '#9aa3b5' : '#4a505d';
      ctx.fillRect(gx - 0.5, isMajor ? RULER_H - 10 : RULER_H - 5, 1, isMajor ? 10 : 5);
      if (isMajor) {
        const label = step < 1 ? formatMS(t).replace(/^00:/, '') : formatMS(t).replace(/\.000$/, '');
        ctx.fillStyle = '#aab2c2';
        ctx.fillText(label, gx + 3, 3);
      }
    }

    // Cues
    const cues = cuesForDraw();
    const flags = overlapFlags(cues);
    ctx.save();
    ctx.beginPath();
    ctx.rect(LABEL_W, L.lanesTop, L.w - LABEL_W, L.h - L.lanesTop);
    ctx.clip();
    const sorted = [...cues].sort((a, b) => (a.id === p.selectedId ? 1 : 0) - (b.id === p.selectedId ? 1 : 0));
    for (const c of sorted) {
      if (c.layer < 1 || c.layer > p.layerCount) continue;
      const cx0 = x(c.startSec);
      const cx1 = x(cueEnd(c));
      if (cx1 < LABEL_W || cx0 > L.w) continue;
      const cy = L.lanesTop + (c.layer - 1) * L.laneH + 2;
      const ch = L.laneH - 5;
      const cw = Math.max(3, cx1 - cx0);
      ctx.globalAlpha = c.enabled ? 1 : 0.35;
      roundRect(ctx, cx0, cy, cw, ch, 4);
      ctx.fillStyle = c.color;
      ctx.fill();
      if (!c.enabled) {
        ctx.save();
        ctx.clip();
        ctx.strokeStyle = 'rgba(0,0,0,0.55)';
        ctx.lineWidth = 2;
        for (let hx = cx0 - ch; hx < cx0 + cw; hx += 8) {
          ctx.beginPath();
          ctx.moveTo(hx, cy + ch);
          ctx.lineTo(hx + ch, cy);
          ctx.stroke();
        }
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      if (flags.left.has(c.id)) { ctx.fillStyle = '#ff3b3b'; ctx.fillRect(cx0, cy, 3, ch); }
      if (flags.right.has(c.id)) { ctx.fillStyle = '#ff3b3b'; ctx.fillRect(cx0 + cw - 3, cy, 3, ch); }
      if (c.id === p.selectedId) {
        roundRect(ctx, cx0 - 1, cy - 1, cw + 2, ch + 2, 5);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (cw > 24 && ch >= 14) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(cx0 + 4, cy, cw - 8, ch);
        ctx.clip();
        ctx.fillStyle = c.enabled ? readableText(c.color) : '#ffffff';
        ctx.textBaseline = 'top';
        const tx = Math.max(cx0 + 5, LABEL_W + 4);
        ctx.font = '600 11px system-ui, "Segoe UI", sans-serif';
        const name = c.name || actionLabel(c);
        ctx.fillText(name, tx, cy + 3);
        if (ch >= 30 && cw > 70) {
          ctx.font = '10px "Cascadia Mono", Consolas, monospace';
          ctx.globalAlpha = 0.8;
          ctx.fillText(`${formatSecShort(c.startSec)} · ${formatSecShort(c.durationSec)}`, tx, cy + 17);
          ctx.globalAlpha = 1;
        }
        ctx.restore();
      }
    }
    ctx.restore();

    // Lane labels
    ctx.fillStyle = '#1d2027';
    ctx.fillRect(0, 0, LABEL_W, L.h);
    ctx.fillStyle = '#2f333d';
    ctx.fillRect(LABEL_W - 1, 0, 1, L.h);
    ctx.font = '600 11px system-ui, "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#8b93a5';
    ctx.fillText('Audio', 10, L.waveTop + L.waveH / 2);
    for (let i = 0; i < p.layerCount; i++) {
      const y = L.lanesTop + i * L.laneH + L.laneH / 2;
      ctx.fillStyle = '#c4cad6';
      ctx.font = '600 11px system-ui, "Segoe UI", sans-serif';
      ctx.fillText(`Layer ${i + 1}`, 10, p.reverseLayerOrder && L.laneH >= 30 ? y - 6 : y);
      if (p.reverseLayerOrder) {
        ctx.fillStyle = '#7d8597';
        ctx.font = '10px system-ui, "Segoe UI", sans-serif';
        const r = laneToResolumeLayer(i + 1, p.layerCount, true);
        if (L.laneH >= 30) ctx.fillText(`→ Resolume ${r}`, 10, y + 7);
        else ctx.fillText(`→${r}`, 58, y);
      }
    }
  });

  // ----- overlay: playhead + follow -----
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const cv = overRef.current;
      if (!cv) return;
      const p = propsRef.current;
      const dpr = window.devicePixelRatio || 1;
      if (cv.width !== size.w * dpr || cv.height !== size.h * dpr) {
        cv.width = size.w * dpr;
        cv.height = size.h * dpr;
      }
      const ctx = cv.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.w, size.h);
      const pos = p.getPosition();
      const L = computeLayout(size.w, size.h, p.layerCount);
      // Follow: page the view when the playhead leaves it.
      if (p.follow && p.isPlaying() && performance.now() > suspendFollowUntil.current) {
        const px = LABEL_W + pos * p.pps - p.scrollX;
        if (px > size.w - 40 || px < LABEL_W) {
          const vw = size.w - LABEL_W;
          const d = contentDuration(p.song, p.audioDuration);
          const ms = Math.max(0, d * p.pps - vw);
          p.onView({ scrollX: Math.max(0, Math.min(ms, pos * p.pps - vw * 0.1)) });
        }
      }
      const px = LABEL_W + pos * p.pps - p.scrollX;
      if (p.audioDuration > 0) {
        const played = Math.min(px, LABEL_W + p.audioDuration * p.pps - p.scrollX);
        if (played > LABEL_W) {
          ctx.fillStyle = 'rgba(255,255,255,0.07)';
          ctx.fillRect(LABEL_W, L.waveTop, played - LABEL_W, L.waveH);
        }
      }
      if (px >= LABEL_W && px <= size.w) {
        ctx.fillStyle = '#ff5a3c';
        ctx.fillRect(Math.round(px) - 1, 0, 2, size.h);
        ctx.beginPath();
        ctx.moveTo(px - 6, 0);
        ctx.lineTo(px + 6, 0);
        ctx.lineTo(px, 8);
        ctx.closePath();
        ctx.fill();
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  // ----- interaction -----
  function hitCue(mx: number, my: number): { cue: Cue; mode: DragMode } | null {
    const p = propsRef.current;
    const L = computeLayout(size.w, size.h, p.layerCount);
    if (my < L.lanesTop || mx < LABEL_W) return null;
    const lane = Math.floor((my - L.lanesTop) / L.laneH) + 1;
    if (lane < 1 || lane > p.layerCount) return null;
    const onLane = p.song.cues.filter((c) => c.layer === lane);
    const ordered = [...onLane.filter((c) => c.id === p.selectedId), ...onLane.filter((c) => c.id !== p.selectedId).reverse()];
    for (const c of ordered) {
      const x0 = xOf(c.startSec);
      const x1 = Math.max(x0 + 3, xOf(cueEnd(c)));
      if (mx >= x0 - 2 && mx <= x1 + 2) {
        const edge = Math.min(EDGE_PX, (x1 - x0) / 3);
        if (mx <= x0 + edge) return { cue: c, mode: 'trimStart' };
        if (mx >= x1 - edge) return { cue: c, mode: 'trimEnd' };
        return { cue: c, mode: 'move' };
      }
    }
    return null;
  }

  function laneAt(my: number): number | null {
    const p = propsRef.current;
    const L = computeLayout(size.w, size.h, p.layerCount);
    if (my < L.lanesTop) return null;
    const lane = Math.floor((my - L.lanesTop) / L.laneH) + 1;
    return lane >= 1 && lane <= p.layerCount ? lane : null;
  }

  function snapCandidates(excludeId: string): number[] {
    const p = propsRef.current;
    const out = [p.getPosition(), 0];
    if (p.audioDuration > 0) out.push(p.audioDuration);
    for (const c of p.song.cues) if (c.id !== excludeId) out.push(c.startSec, cueEnd(c));
    return out;
  }

  function snap(t: number, cands: number[], alt: boolean): { t: number; dist: number } | null {
    if (alt) return null;
    const p = propsRef.current;
    const thr = SNAP_PX / p.pps;
    let best: number | null = null;
    let bestD = thr;
    for (const c of cands) {
      const d = Math.abs(c - t);
      if (d <= bestD) { best = c; bestD = d; }
    }
    if (best !== null) return { t: best, dist: bestD };
    const g = Math.round(t / GRID) * GRID;
    if (Math.abs(g - t) <= thr) return { t: g, dist: Math.abs(g - t) + thr * 0.001 };
    return null;
  }

  function localXY(e: { clientX: number; clientY: number }) {
    const r = overRef.current!.getBoundingClientRect();
    return { mx: e.clientX - r.left, my: e.clientY - r.top };
  }

  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    const { mx, my } = localXY(e);
    const p = propsRef.current;
    const L = computeLayout(size.w, size.h, p.layerCount);
    if (mx < LABEL_W) return;
    if (my < L.lanesTop) {
      p.onSeek(Math.max(0, tOf(mx)));
      scrubbing.current = true;
      overRef.current!.setPointerCapture(e.pointerId);
      return;
    }
    const hit = hitCue(mx, my);
    if (hit) {
      p.onSelect(hit.cue.id);
      dragRef.current = { mode: hit.mode, orig: hit.cue, downX: mx, downY: my, moved: false, preview: hit.cue };
      overRef.current!.setPointerCapture(e.pointerId);
    } else {
      p.onSelect(null);
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    const { mx, my } = localXY(e);
    const p = propsRef.current;
    if (scrubbing.current) {
      if (!p.isPlaying()) p.onSeek(Math.max(0, tOf(mx)));
      return;
    }
    const drag = dragRef.current;
    if (!drag) {
      const hit = hitCue(mx, my);
      const cur = !hit ? 'default' : hit.mode === 'move' ? 'grab' : 'ew-resize';
      if (cur !== hoverCursor) setHoverCursor(cur);
      return;
    }
    if (!drag.moved && Math.abs(mx - drag.downX) < 3 && Math.abs(my - drag.downY) < 3) return;
    drag.moved = true;
    const o = drag.orig;
    const dt = (mx - drag.downX) / p.pps;
    const cands = snapCandidates(o.id);
    const alt = e.altKey;
    let next: Cue = o;
    if (drag.mode === 'move') {
      let start = o.startSec + dt;
      const s1 = snap(start, cands, alt);
      const s2 = snap(start + o.durationSec, cands, alt);
      if (s1 && (!s2 || s1.dist <= s2.dist)) start = s1.t;
      else if (s2) start = s2.t - o.durationSec;
      start = Math.max(0, start);
      const lane = laneAt(my) ?? o.layer;
      next = { ...o, startSec: roundMs(start), layer: lane };
    } else if (drag.mode === 'trimStart') {
      const end = cueEnd(o);
      let start = o.startSec + dt;
      const s = snap(start, cands, alt);
      if (s) start = s.t;
      start = Math.max(0, Math.min(end - MIN_CUE_DURATION, start));
      next = { ...o, startSec: roundMs(start), durationSec: roundMs(end - roundMs(start)) };
    } else {
      let end = cueEnd(o) + dt;
      const s = snap(end, cands, alt);
      if (s) end = s.t;
      end = Math.max(o.startSec + MIN_CUE_DURATION, end);
      next = { ...o, durationSec: roundMs(end - o.startSec) };
    }
    drag.preview = next;
    setDragTick((n) => n + 1);
  }

  function onPointerUp(e: React.PointerEvent) {
    if (overRef.current?.hasPointerCapture(e.pointerId)) overRef.current.releasePointerCapture(e.pointerId);
    if (scrubbing.current) {
      scrubbing.current = false;
      return;
    }
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag && drag.moved) {
      const changed = drag.preview.startSec !== drag.orig.startSec || drag.preview.durationSec !== drag.orig.durationSec || drag.preview.layer !== drag.orig.layer;
      if (changed) propsRef.current.onCommitCue(drag.preview);
      setDragTick((n) => n + 1);
    }
  }

  function onDoubleClick(e: React.MouseEvent) {
    const { mx, my } = localXY(e);
    if (mx < LABEL_W) return;
    const lane = laneAt(my);
    if (lane === null) return;
    if (hitCue(mx, my)) return;
    let t = Math.max(0, tOf(mx));
    if (!e.altKey) {
      const s = snap(t, snapCandidates(''), false);
      if (s) t = s.t;
    }
    propsRef.current.onCreateCue(lane, roundMs(t));
  }

  // Wheel needs a non-passive listener to prevent page zoom/scroll.
  useEffect(() => {
    const el = overRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = propsRef.current;
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left;
      if (e.ctrlKey || e.metaKey) {
        const anchorT = (Math.max(LABEL_W, mx) - LABEL_W + p.scrollX) / p.pps;
        const factor = Math.exp(-e.deltaY * 0.0015);
        const pps = Math.max(MIN_PPS, Math.min(MAX_PPS, p.pps * factor));
        const scrollX = Math.max(0, anchorT * pps - (Math.max(LABEL_W, mx) - LABEL_W));
        p.onView({ pps, scrollX });
      } else {
        const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        p.onView({ scrollX: Math.max(0, p.scrollX + d) });
      }
      suspendFollowUntil.current = performance.now() + FOLLOW_SUSPEND_MS;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <div className="timeline">
      <div className="timeline-canvas" ref={wrapRef}>
        <canvas ref={baseRef} style={{ width: size.w, height: size.h }} />
        <canvas
          ref={overRef}
          className="timeline-overlay"
          style={{ width: size.w, height: size.h, cursor: dragRef.current ? (dragRef.current.mode === 'move' ? 'grabbing' : 'ew-resize') : hoverCursor }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={onDoubleClick}
        />
      </div>
      <div
        className="timeline-scroll"
        ref={scrollRef}
        style={{ marginLeft: LABEL_W }}
        onScroll={(e) => {
          const sl = (e.target as HTMLDivElement).scrollLeft;
          if (Math.abs(sl - propsRef.current.scrollX) > 1) {
            suspendFollowUntil.current = performance.now() + FOLLOW_SUSPEND_MS;
            props.onView({ scrollX: sl });
          }
        }}
      >
        <div style={{ width: Math.max(viewW, D * props.pps), height: 1 }} />
      </div>
    </div>
  );
}

function actionLabel(c: Cue): string {
  switch (c.action.type) {
    case 'clip': return `Clip ${c.action.clip}`;
    case 'column': return `Column ${c.action.column}`;
    case 'clearLayer': return 'Clear layer';
    case 'customRequest': return `${c.action.method} ${c.action.path}`;
  }
}
