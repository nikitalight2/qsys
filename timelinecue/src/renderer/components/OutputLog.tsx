// Nikita Visual Arts – nikitavisual.art
import { useState } from 'react';
import type { RestLogEntry } from '../../shared/ipcTypes';
import { API_PREFIX } from '../../shared/requestBuilder';

interface Props {
  entries: RestLogEntry[];
  onClear: () => void;
  onClose: () => void;
}

function time(ms: number): string {
  const d = new Date(ms);
  return `${d.toLocaleTimeString([], { hour12: false })}.${String(d.getMilliseconds()).padStart(3, '0')}`;
}

export function OutputLog({ entries, onClear, onClose }: Props) {
  const [failedOnly, setFailedOnly] = useState(false);
  const [hidePrewarm, setHidePrewarm] = useState(true);
  const shown = entries.filter((e) => (!failedOnly || !e.ok) && (!hidePrewarm || e.kind !== 'prewarm'));
  const rows = shown.slice(-500).reverse();
  return (
    <div className="output-log">
      <div className="log-toolbar">
        <b>Output monitor</b>
        <span className="muted">{entries.length} requests</span>
        <label className="inline"><input type="checkbox" checked={failedOnly} onChange={(e) => setFailedOnly(e.target.checked)} /> Failed only</label>
        <label className="inline"><input type="checkbox" checked={hidePrewarm} onChange={(e) => setHidePrewarm(e.target.checked)} /> Hide pre-warm</label>
        <div className="spacer" />
        <button className="btn small" onClick={onClear}>Clear</button>
        <button className="btn small ghost" onClick={onClose}>Close</button>
      </div>
      <div className="log-table-wrap">
        <table className="log-table">
          <thead>
            <tr><th>Time</th><th>Kind</th><th>Cue</th><th>Request</th><th>Body</th><th>Status</th><th>RTT</th><th>Late</th></tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} className={e.ok ? '' : 'fail'}>
                <td className="mono">{time(e.sentAt)}</td>
                <td>{e.kind}</td>
                <td>{e.cueName ?? ''}{e.lane !== null ? <span className="muted"> L{e.lane}</span> : null}</td>
                <td className="mono">{e.method} {API_PREFIX}{e.path}</td>
                <td className="mono">{e.body ?? ''}</td>
                <td>{e.status !== null ? e.status : ''}{e.error ? <span> {e.error}</span> : null}{e.overtook ? <span title="Sent before the previous request on this layer finished"> ⚠</span> : null}</td>
                <td className="mono">{e.rttMs !== null ? `${e.rttMs} ms` : ''}</td>
                <td className="mono">{e.dispatchDeltaMs !== undefined ? `${e.dispatchDeltaMs > 0 ? '+' : ''}${e.dispatchDeltaMs} ms` : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <div className="muted pad">No requests yet.</div>}
      </div>
    </div>
  );
}
