// Nikita Visual Arts – nikitavisual.art
import logoIcon from '../../../assets/brand/logo-icon.png';
import { TextField } from './fields';

export type ConnState = 'unknown' | 'ok' | 'down';

interface Props {
  projectName: string;
  dirty: boolean;
  outputEnabled: boolean;
  conn: ConnState;
  connText: string;
  onRename: (name: string) => void;
  onToggleOutput: () => void;
  onOpenSettings: () => void;
  onToggleLog: () => void;
  logOpen: boolean;
  onAbout: () => void;
}

export function Header(p: Props) {
  return (
    <header className="header">
      <button className="brand" onClick={p.onAbout} title="About TimelineCue">
        <img src={logoIcon} alt="Nikita Visual Arts logo" className="brand-logo" />
        <span className="brand-text">
          <span className="app-name">TimelineCue</span>
          <span className="brand-credit">Nikita Visual Arts – nikitavisual.art</span>
        </span>
      </button>
      <div className="header-project">
        <TextField value={p.projectName} onCommit={(v) => p.onRename(v.trim() || 'Untitled Project')} className="project-name" title="Project name" />
        {p.dirty ? <span className="unsaved" title="Unsaved changes"><span className="dot" />Unsaved</span> : <span className="saved">Saved</span>}
      </div>
      <div className="header-right">
        <span className={`conn conn-${p.conn}`} title={p.connText}>
          <span className="dot" />
          {p.conn === 'ok' ? 'Resolume' : p.conn === 'down' ? 'No connection' : 'Not checked'}
        </span>
        <button
          className={`output-badge ${p.outputEnabled ? 'on' : 'off'}`}
          onClick={p.onToggleOutput}
          title={p.outputEnabled ? 'Output active: cue requests are sent. Click to mute.' : 'Output muted: no cue requests are sent. Click to activate.'}
        >
          {p.outputEnabled ? 'OUTPUT ACTIVE' : 'OUTPUT MUTED'}
        </button>
        <button className={`btn ghost ${p.logOpen ? 'active' : ''}`} onClick={p.onToggleLog} title="Output monitor (Ctrl+L)">Monitor</button>
        <button className="btn ghost" onClick={p.onOpenSettings} title="Resolume connection settings (Ctrl+,)">Resolume</button>
      </div>
    </header>
  );
}
