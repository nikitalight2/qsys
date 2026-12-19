// Nikita Visual Arts – nikitavisual.art
// Project document state with undo/redo. Every committed edit is one undo step.

import { useReducer } from 'react';
import { Cue, Project, Song } from '../shared/model';

export interface DocState {
  project: Project;
  past: Project[];
  future: Project[];
  dirty: boolean;
  filePath: string | null;
}

export type DocAction =
  | { type: 'commit'; project: Project }
  | { type: 'transient'; project: Project; dirty?: boolean }
  | { type: 'load'; project: Project; filePath: string | null; dirty: boolean }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'saved'; filePath: string };

const HISTORY_LIMIT = 200;

function clampActive(p: Project): Project {
  const i = Math.max(0, Math.min(p.songs.length - 1, p.activeSongIndex));
  return i === p.activeSongIndex ? p : { ...p, activeSongIndex: i };
}

/**
 * Undo/redo restores edits, but never the live show state: the active song and
 * the Output Active switch stay as they are (undo must not unmute output).
 */
function keepLive(restored: Project, current: Project): Project {
  return clampActive({
    ...restored,
    activeSongIndex: current.activeSongIndex,
    resolume: { ...restored.resolume, enabled: current.resolume.enabled },
  });
}

export function docReducer(s: DocState, a: DocAction): DocState {
  switch (a.type) {
    case 'commit':
      if (a.project === s.project) return s;
      return { ...s, project: a.project, past: [...s.past, s.project].slice(-HISTORY_LIMIT), future: [], dirty: true };
    case 'transient':
      return { ...s, project: a.project, dirty: s.dirty || !!a.dirty };
    case 'load':
      return { project: a.project, past: [], future: [], dirty: a.dirty, filePath: a.filePath };
    case 'undo': {
      if (s.past.length === 0) return s;
      const prev = s.past[s.past.length - 1];
      return { ...s, project: keepLive(prev, s.project), past: s.past.slice(0, -1), future: [s.project, ...s.future], dirty: true };
    }
    case 'redo': {
      if (s.future.length === 0) return s;
      const next = s.future[0];
      return { ...s, project: keepLive(next, s.project), past: [...s.past, s.project], future: s.future.slice(1), dirty: true };
    }
    case 'saved':
      return { ...s, dirty: false, filePath: a.filePath };
  }
}

export function useDoc(initial: Project) {
  return useReducer(docReducer, { project: initial, past: [], future: [], dirty: false, filePath: null });
}

// ---------- pure edit helpers ----------

export function updateSong(p: Project, songIndex: number, fn: (s: Song) => Song): Project {
  const songs = p.songs.map((s, i) => (i === songIndex ? fn(s) : s));
  return { ...p, songs };
}

export function updateCue(p: Project, songIndex: number, cue: Cue): Project {
  return updateSong(p, songIndex, (s) => ({ ...s, cues: s.cues.map((c) => (c.id === cue.id ? cue : c)) }));
}

export function addCue(p: Project, songIndex: number, cue: Cue): Project {
  return updateSong(p, songIndex, (s) => ({ ...s, cues: [...s.cues, cue] }));
}

export function removeCue(p: Project, songIndex: number, cueId: string): Project {
  return updateSong(p, songIndex, (s) => ({ ...s, cues: s.cues.filter((c) => c.id !== cueId) }));
}
