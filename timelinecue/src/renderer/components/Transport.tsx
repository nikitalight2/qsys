// Nikita Visual Arts – nikitavisual.art
import { useEffect, useRef } from 'react';
import { formatHMS } from '../../shared/timeFormat';
import type { TransportState } from '../../shared/playbackController';
import { MAX_PPS, MIN_PPS } from './Timeline';

interface Props {
  state: TransportState;
  canPlay: boolean;
  getPosition: () => number;
  duration: number;
  onPlayPause: () => void;
  onStop: () => void;
  onPrev: () => void;
  onNext: () => void;
  onAddSong: () => void;
  loop: boolean;
  onLoop: (v: boolean) => void;
  volume: number;
  onVolume: (v: number) => void;
  pps: number;
  onZoom: (pps: number) => void;
  onFit: () => void;
  follow: boolean;
  onFollow: (v: boolean) => void;
  onPanic: () => void;
}

const zoomToSlider = (pps: number) => (Math.log(pps / MIN_PPS) / Math.log(MAX_PPS / MIN_PPS)) * 1000;
const sliderToZoom = (v: number) => MIN_PPS * Math.pow(MAX_PPS / MIN_PPS, v / 1000);

export function Transport(p: Props) {
  const curRef = useRef<HTMLSpanElement>(null);
  const remRef = useRef<HTMLSpanElement>(null);
  const getPos = useRef(p.getPosition);
  getPos.current = p.getPosition;
  const durRef = useRef(p.duration);
  durRef.current = p.duration;

  useEffect(() => {
    let raf = 0;
    let lastA = '', lastB = '';
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const pos = getPos.current();
      const a = formatHMS(pos);
      const b = '-' + formatHMS(Math.max(0, durRef.current - pos));
      if (a !== lastA && curRef.current) { curRef.current.textContent = a; lastA = a; }
      if (b !== lastB && remRef.current) { remRef.current.textContent = b; lastB = b; }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const playing = p.state === 'playing';
  return (
    <div className="transport">
      <div className="time-display">
        <span className="time-cur mono" ref={curRef}>00:00:00.000</span>
        <span className="time-rem mono" ref={remRef}>-00:00:00.000</span>
      </div>
      <div className="transport-buttons">
        <button className="tbtn" onClick={p.onPrev} title="Previous song">⏮</button>
        <button className={`tbtn play ${playing ? 'active' : ''}`} onClick={p.onPlayPause} disabled={!p.canPlay} title="Play / Pause (Space)">
          {playing ? '❚❚' : '▶'}
        </button>
        <button className="tbtn" onClick={p.onStop} title="Stop and return to start">■</button>
        <button className="tbtn" onClick={p.onNext} title="Next song">⏭</button>
        <button className="tbtn" onClick={p.onAddSong} title="Add song">＋</button>
      </div>
      <label className={`toggle ${p.loop ? 'on' : ''}`} title="Loop the song">
        <input type="checkbox" checked={p.loop} onChange={(e) => p.onLoop(e.target.checked)} /> Loop
      </label>
      <label className="slider" title="Volume">
        <span>Vol</span>
        <input type="range" min={0} max={100} value={Math.round(p.volume * 100)} onChange={(e) => p.onVolume(Number(e.target.value) / 100)} />
      </label>
      <label className="slider" title="Timeline zoom (Ctrl + mouse wheel)">
        <span>Zoom</span>
        <input type="range" min={0} max={1000} value={Math.round(zoomToSlider(p.pps))} onChange={(e) => p.onZoom(sliderToZoom(Number(e.target.value)))} />
      </label>
      <button className="btn ghost small" onClick={p.onFit} title="Fit song (Ctrl+0)">Fit</button>
      <label className={`toggle ${p.follow ? 'on' : ''}`} title="Follow the playhead (F)">
        <input type="checkbox" checked={p.follow} onChange={(e) => p.onFollow(e.target.checked)} /> Follow
      </label>
      <div className="spacer" />
      <button className="btn panic" onClick={p.onPanic} title="Disconnect all clips in Resolume (Esc or Ctrl+.)">PANIC</button>
    </div>
  );
}
