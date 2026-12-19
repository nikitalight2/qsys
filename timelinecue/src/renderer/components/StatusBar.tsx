// Nikita Visual Arts – nikitavisual.art
import { Song } from '../../shared/model';
import { formatMS } from '../../shared/timeFormat';
import type { FiredInfo, TransportState } from '../../shared/playbackController';
import type { ConnState } from './Header';

interface Props {
  song: Song;
  target: string;
  conn: ConnState;
  lastFired: FiredInfo | null;
  state: TransportState;
  version: string;
}

export function StatusBar({ song, target, conn, lastFired, state, version }: Props) {
  return (
    <footer className="status-bar">
      <span title={song.audioPath ?? ''}>{song.audioFileName ?? 'No audio'}</span>
      <span>{song.sampleRate ? `${(song.sampleRate / 1000).toFixed(1)} kHz` : '—'}</span>
      <span>{song.durationSec ? formatMS(song.durationSec) : '—'}</span>
      <span>REST → {target}</span>
      <span className={`conn-text conn-${conn}`}>{conn === 'ok' ? 'connected' : conn === 'down' ? 'not reachable' : 'not checked'}</span>
      <span>Last cue: {lastFired ? `${lastFired.name} (${lastFired.deltaMs >= 0 ? '+' : ''}${lastFired.deltaMs} ms)` : '—'}</span>
      <span className={`state state-${state}`}>{state === 'playing' ? 'Playing' : state === 'paused' ? 'Paused' : 'Stopped'}</span>
      <span className="spacer" />
      <span>TimelineCue {version}</span>
      <span>Nikita Visual Arts – nikitavisual.art</span>
    </footer>
  );
}
