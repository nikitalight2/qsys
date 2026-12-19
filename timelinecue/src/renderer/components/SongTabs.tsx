// Nikita Visual Arts – nikitavisual.art
import { useState } from 'react';
import { Song } from '../../shared/model';

interface Props {
  songs: Song[];
  active: number;
  missing: Record<string, boolean>;
  onSelect: (i: number) => void;
  onRename: (i: number, name: string) => void;
  onClose: (i: number) => void;
  onMove: (from: number, to: number) => void;
}

export function SongTabs(p: Props) {
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  return (
    <div className="song-tabs">
      {p.songs.map((s, i) => (
        <div
          key={s.id}
          className={`song-tab ${i === p.active ? 'active' : ''} ${p.missing[s.id] ? 'missing' : ''}`}
          onClick={() => p.onSelect(i)}
          onDoubleClick={() => { setEditing(i); setDraft(s.name); }}
          draggable={editing !== i}
          onDragStart={() => setDragFrom(i)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => { if (dragFrom !== null && dragFrom !== i) p.onMove(dragFrom, i); setDragFrom(null); }}
          title={p.missing[s.id] ? `Audio file missing: ${s.audioPath ?? ''}` : s.audioPath ?? 'No audio'}
        >
          <span className="tab-index">{i + 1}</span>
          {p.missing[s.id] && <span className="tab-warn" aria-label="audio missing">⚠</span>}
          {editing === i ? (
            <input
              className="field tab-edit"
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onBlur={() => { if (draft.trim() && draft !== s.name) p.onRename(i, draft.trim()); setEditing(null); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') { setDraft(s.name); setEditing(null); }
              }}
            />
          ) : (
            <span className="tab-name">{s.name}</span>
          )}
          <span className="tab-count">{s.cues.length} {s.cues.length === 1 ? 'cue' : 'cues'}</span>
          <button
            className="tab-close"
            title="Remove song"
            onClick={(e) => { e.stopPropagation(); p.onClose(i); }}
          >×</button>
        </div>
      ))}
    </div>
  );
}
