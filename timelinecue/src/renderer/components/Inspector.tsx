// Nikita Visual Arts – nikitavisual.art
import { useEffect, useState } from 'react';
import {
  CUE_PALETTE, Cue, CueAction, CueActionType, EndBehavior, MIN_CUE_DURATION, allowedEndBehaviors, cueEnd,
  defaultEndBehavior, roundMs,
} from '../../shared/model';
import { buildEndRequest, buildStartRequest, describeRequest, normalizePath, validateCustomRequest } from '../../shared/requestBuilder';
import { NumberField, TextField, TimeField } from './fields';

interface Props {
  cue: Cue | null;
  layerCount: number;
  reverseLayerOrder: boolean;
  onChange: (c: Cue) => void;
  onDelete: () => void;
  onDuplicate: () => void;
}

const END_LABEL: Record<EndBehavior, string> = {
  none: 'Nothing',
  clearLayer: 'Clear layer',
  hold: 'Release (hold / piano clips)',
};

function changeActionType(c: Cue, type: CueActionType): Cue {
  let action: CueAction;
  const prev = c.action;
  const idx = prev.type === 'clip' ? prev.clip : prev.type === 'column' ? prev.column : 1;
  switch (type) {
    case 'clip': action = { type: 'clip', clip: idx }; break;
    case 'column': action = { type: 'column', column: idx }; break;
    case 'clearLayer': action = { type: 'clearLayer' }; break;
    case 'customRequest': action = { type: 'customRequest', method: 'POST', path: '/composition/columns/1/connect' }; break;
  }
  const endBehavior = allowedEndBehaviors(type).includes(c.endBehavior) && type !== 'clearLayer' ? c.endBehavior : defaultEndBehavior(type);
  return { ...c, action, endBehavior };
}

export function Inspector({ cue, layerCount, reverseLayerOrder, onChange, onDelete, onDuplicate }: Props) {
  if (!cue) {
    return (
      <div className="inspector empty">
        <p>No cue selected.</p>
        <p className="hint">Double-click a layer lane to create a cue. Drag a block to move it, drag its edges to trim. Hold Alt to disable snapping.</p>
      </div>
    );
  }
  const c = cue;
  const map = { layerCount, reverseLayerOrder };
  const start = buildStartRequest(c, map);
  const end = buildEndRequest(c, map);
  const a = c.action;
  return (
    <div className="inspector">
      <div className="row">
        <label>Name</label>
        <TextField value={c.name} onCommit={(name) => onChange({ ...c, name })} placeholder="(optional)" />
      </div>
      <div className="row">
        <label>Color</label>
        <div className="colors">
          {CUE_PALETTE.map((col) => (
            <button key={col} className={`swatch ${col === c.color ? 'sel' : ''}`} style={{ background: col }} onClick={() => onChange({ ...c, color: col })} title={col} />
          ))}
          <input type="color" value={c.color} onChange={(e) => onChange({ ...c, color: e.target.value })} title="Custom color" />
        </div>
      </div>
      <div className="row">
        <label>Enabled</label>
        <input type="checkbox" checked={c.enabled} onChange={(e) => onChange({ ...c, enabled: e.target.checked })} />
      </div>
      <div className="row">
        <label>Layer</label>
        <select className="field" value={c.layer} onChange={(e) => onChange({ ...c, layer: Number(e.target.value) })}>
          {Array.from({ length: Math.max(layerCount, c.layer) }, (_, i) => i + 1).map((l) => (
            <option key={l} value={l}>Layer {l}{reverseLayerOrder ? ` (Resolume ${layerCount - l + 1})` : ''}</option>
          ))}
        </select>
      </div>
      <div className="row three">
        <div>
          <label>Start</label>
          <TimeField value={c.startSec} onCommit={(v) => onChange({ ...c, startSec: roundMs(v) })} />
        </div>
        <div>
          <label>Duration</label>
          <TimeField value={c.durationSec} min={MIN_CUE_DURATION} onCommit={(v) => onChange({ ...c, durationSec: roundMs(v) })} />
        </div>
        <div>
          <label>End</label>
          <TimeField
            value={cueEnd(c)}
            onCommit={(v) => onChange({ ...c, durationSec: roundMs(Math.max(MIN_CUE_DURATION, v - c.startSec)) })}
          />
        </div>
      </div>
      <div className="row">
        <label>Action</label>
        <select className="field" value={a.type} onChange={(e) => onChange(changeActionType(c, e.target.value as CueActionType))}>
          <option value="clip">Trigger clip</option>
          <option value="column">Trigger column</option>
          <option value="clearLayer">Clear layer</option>
          <option value="customRequest">Custom request</option>
        </select>
      </div>
      {a.type === 'clip' && (
        <div className="row">
          <label>Clip #</label>
          <NumberField value={a.clip} min={1} max={9999} onCommit={(v) => onChange({ ...c, action: { type: 'clip', clip: v } })} title="Clip position in the layer (1 = first column)" />
        </div>
      )}
      {a.type === 'column' && (
        <div className="row">
          <label>Column #</label>
          <NumberField value={a.column} min={1} max={9999} onCommit={(v) => onChange({ ...c, action: { type: 'column', column: v } })} />
        </div>
      )}
      {a.type === 'customRequest' && <CustomEditor cue={c} onChange={onChange} />}
      <div className="row">
        <label>At end</label>
        <select className="field" value={c.endBehavior} onChange={(e) => onChange({ ...c, endBehavior: e.target.value as EndBehavior })}>
          {allowedEndBehaviors(a.type).map((b) => <option key={b} value={b}>{END_LABEL[b]}</option>)}
        </select>
      </div>
      <div className="req-preview">
        <div><span className="tag">start</span>{start ? describeRequest(start) : <em className="err">invalid request — will not be sent</em>}</div>
        <div><span className="tag">end</span>{end ? describeRequest(end) : <em>nothing</em>}</div>
      </div>
      <div className="row buttons">
        <button className="btn" onClick={onDuplicate} title="Ctrl+D">Duplicate</button>
        <button className="btn danger" onClick={onDelete} title="Delete">Delete</button>
      </div>
    </div>
  );
}

function CustomEditor({ cue, onChange }: { cue: Cue; onChange: (c: Cue) => void }) {
  const a = cue.action as Extract<CueAction, { type: 'customRequest' }>;
  const [body, setBody] = useState(a.body ?? '');
  useEffect(() => setBody(a.body ?? ''), [a.body, cue.id]);
  const bodyErr = validateCustomRequest(a.method, a.path || '/x', body);
  const pathErr = validateCustomRequest(a.method, a.path, undefined);
  return (
    <>
      <div className="row">
        <label>Method</label>
        <select className="field" value={a.method} onChange={(e) => onChange({ ...cue, action: { ...a, method: e.target.value as 'POST' | 'PUT' } })}>
          <option value="POST">POST</option>
          <option value="PUT">PUT</option>
        </select>
      </div>
      <div className="row">
        <label>Path</label>
        <TextField
          value={a.path}
          className="mono"
          placeholder="/composition/columns/3/connect"
          validate={(v) => validateCustomRequest(a.method, v, undefined)}
          onCommit={(v) => onChange({ ...cue, action: { ...a, path: normalizePath(v) } })}
          title="Relative to /api/v1"
        />
      </div>
      {pathErr && <div className="field-error">{pathErr}</div>}
      <div className="row col">
        <label>JSON body (optional)</label>
        <textarea
          className={`field mono ${bodyErr && body.trim() ? 'invalid' : ''}`}
          rows={3}
          value={body}
          spellCheck={false}
          placeholder='e.g. {"value": 0.5}'
          onChange={(e) => setBody(e.target.value)}
          onBlur={() => {
            const v = body.trim() === '' ? undefined : body;
            if (validateCustomRequest(a.method, a.path || '/x', v) === null && v !== a.body) onChange({ ...cue, action: { ...a, body: v } });
          }}
        />
      </div>
      {body.trim() !== '' && bodyErr && <div className="field-error">{bodyErr}</div>}
    </>
  );
}
