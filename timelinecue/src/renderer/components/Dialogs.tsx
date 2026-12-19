// Nikita Visual Arts – nikitavisual.art
import logoHorizontal from '../../../assets/brand/logo-horizontal.png';
import { api } from '../api';

export function AboutDialog({ version, onClose }: { version: string; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal about" onClick={(e) => e.stopPropagation()}>
        <div className="about-logo-card">
          <img src={logoHorizontal} alt="Nikita Visual Arts logo" />
        </div>
        <div className="about-credit">Nikita Visual Arts – nikitavisual.art</div>
        <h2>TimelineCue <span className="muted">{version}</span></h2>
        <p>Audio timeline and cue controller for Resolume Arena / Avenue over the REST API.</p>
        <p className="muted small">Plays the song, follows the cue blocks on the timeline and sends HTTP requests to Resolume's Webserver &amp; REST API at the right moment.</p>
        <div className="modal-buttons">
          <button className="btn" onClick={() => api.openExternal('https://nikitavisual.art')}>nikitavisual.art</button>
          <button className="btn primary" onClick={onClose} autoFocus>Close</button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, message, confirm, cancel, onConfirm, onCancel }: {
  title: string; message: string; confirm: string; cancel: string; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <div className="modal-backdrop">
      <div className="modal">
        <h2>{title}</h2>
        <p>{message}</p>
        <div className="modal-buttons">
          <button className="btn" onClick={onCancel}>{cancel}</button>
          <button className="btn primary" onClick={onConfirm} autoFocus>{confirm}</button>
        </div>
      </div>
    </div>
  );
}
