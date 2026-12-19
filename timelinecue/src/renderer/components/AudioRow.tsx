// Nikita Visual Arts – nikitavisual.art
import { Song } from '../../shared/model';

interface Props {
  song: Song;
  status: 'none' | 'loading' | 'ready' | 'missing' | 'error';
  error: string | null;
  onBrowse: () => void;
  onReplace: () => void;
  onRemove: () => void;
}

export function AudioRow({ song, status, error, onBrowse, onReplace, onRemove }: Props) {
  const has = !!song.audioPath;
  return (
    <div className="audio-row">
      <button className="btn" onClick={onBrowse} disabled={has} title="Load an audio file into this song">Browse Audio</button>
      <button className="btn" onClick={onReplace} disabled={!has} title="Swap the audio file and keep all cues (also relinks a missing file)">Replace Audio</button>
      <button className="btn" onClick={onRemove} disabled={!has} title="Remove the audio file; cues are kept">Remove Audio</button>
      <span className={`audio-file ${status}`}>
        {status === 'loading' && 'Loading… '}
        {song.audioFileName ?? 'No audio file'}
        {status === 'missing' && ' — file not found, use Replace Audio to relink'}
        {status === 'error' && ` — ${error ?? 'could not decode'}`}
      </span>
    </div>
  );
}
