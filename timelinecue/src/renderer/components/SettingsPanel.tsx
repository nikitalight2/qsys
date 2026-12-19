// Nikita Visual Arts – nikitavisual.art
import { Project } from '../../shared/model';
import type { RestLogEntry } from '../../shared/ipcTypes';
import { NumberField, TextField } from './fields';

interface Props {
  project: Project;
  onChange: (p: Project) => void;
  onTest: () => void;
  testing: boolean;
  testResult: RestLogEntry | null;
  onPanic: () => void;
  rttMedian: number | null;
  audioLatencyMs: number | null;
}

function productText(r: unknown): string {
  if (r && typeof r === 'object') {
    const o = r as Record<string, unknown>;
    if (typeof o.name === 'string') {
      const ver = ['major', 'minor', 'micro'].map((k) => o[k]).filter((v) => v !== undefined).join('.');
      return `${o.name}${ver ? ' ' + ver : ''}${o.revision !== undefined ? ` (rev ${String(o.revision)})` : ''}`;
    }
    return JSON.stringify(r).slice(0, 200);
  }
  return typeof r === 'string' ? r.slice(0, 200) : 'no product info';
}

export function SettingsPanel({ project, onChange, onTest, testing, testResult, onPanic, rttMedian, audioLatencyMs }: Props) {
  const r = project.resolume;
  const set = (patch: Partial<Project['resolume']>) => onChange({ ...project, resolume: { ...r, ...patch } });
  const pb = project.playback;
  const setPb = (patch: Partial<Project['playback']>) => onChange({ ...project, playback: { ...pb, ...patch } });
  return (
    <div className="settings">
      <h3>Resolume REST connection</h3>
      <div className="row">
        <label>Host</label>
        <TextField
          value={r.host}
          className="mono"
          validate={(v) => (/^[A-Za-z0-9.\-:[\]]+$/.test(v.trim()) ? null : 'Enter an IP address or host name')}
          onCommit={(v) => set({ host: v.trim() })}
        />
      </div>
      <div className="row">
        <label>Port</label>
        <NumberField value={r.port} min={1} max={65535} onCommit={(port) => set({ port })} />
      </div>
      <div className="row">
        <label>Output</label>
        <label className="inline">
          <input type="checkbox" checked={r.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Output active
        </label>
      </div>
      <div className="row">
        <label>Latency offset</label>
        <NumberField value={r.latencyOffsetMs} min={-1000} max={1000} onCommit={(latencyOffsetMs) => set({ latencyOffsetMs })} title="ms; positive sends requests earlier" />
        <span className="unit">ms</span>
      </div>
      <p className="hint">Positive values send every request earlier by that many milliseconds (to make up for network and Resolume delay).</p>
      <div className="row buttons">
        <button className="btn" onClick={onTest} disabled={testing}>{testing ? 'Testing…' : 'Test connection'}</button>
        <button className="btn panic" onClick={onPanic}>Panic / Clear all</button>
      </div>
      {testResult && (
        <div className={`test-result ${testResult.ok ? 'ok' : 'fail'}`}>
          {testResult.ok
            ? <>Connected: <b>{productText(testResult.response)}</b> — {testResult.rttMs} ms round trip</>
            : <>Failed: {testResult.error ?? `HTTP ${testResult.status}`} {testResult.rttMs !== null ? `(${testResult.rttMs} ms)` : ''}</>}
        </div>
      )}
      <div className="stats">
        <div>Median round trip (last 50): <b>{rttMedian === null ? '—' : `${rttMedian.toFixed(1)} ms`}</b></div>
        <div>Audio output latency (compensated): <b>{audioLatencyMs === null ? '—' : `${audioLatencyMs.toFixed(0)} ms`}</b></div>
      </div>
      <div className="note">
        In Resolume: Preferences → Webserver → enable “Enable Webserver &amp; REST API”. Default port 8080.
        If this app runs on another computer, Resolume’s webserver must listen on its network address, not only 127.0.0.1.
      </div>

      <h3>Layers</h3>
      <div className="row">
        <label>Layer lanes</label>
        <NumberField value={project.layerCount} min={1} max={16} onCommit={(layerCount) => onChange({ ...project, layerCount })} />
      </div>
      <div className="row">
        <label>Order</label>
        <label className="inline">
          <input type="checkbox" checked={project.reverseLayerOrder} onChange={(e) => onChange({ ...project, reverseLayerOrder: e.target.checked })} />
          Reverse layer order (lane i → Resolume layer {project.layerCount} − i + 1)
        </label>
      </div>

      <h3>Playback</h3>
      <label className="inline block">
        <input type="checkbox" checked={pb.retriggerOnSeek} onChange={(e) => setPb({ retriggerOnSeek: e.target.checked })} />
        Re-trigger active cues on seek
      </label>
      <label className="inline block">
        <input type="checkbox" checked={pb.clearAllOnStop} onChange={(e) => setPb({ clearAllOnStop: e.target.checked })} />
        Clear all (disconnect-all) on Stop
      </label>
      <label className="inline block">
        <input type="checkbox" checked={pb.autoAdvance} onChange={(e) => setPb({ autoAdvance: e.target.checked })} />
        Auto-advance to the next song at the end
      </label>
    </div>
  );
}
