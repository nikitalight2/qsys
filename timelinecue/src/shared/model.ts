// Nikita Visual Arts – nikitavisual.art
// Project data model. All times are seconds (float); formatting happens only at display.

export const APP_NAME = 'TimelineCue';
export const AUTHOR = 'Nikita Visual Arts – nikitavisual.art';
export const PROJECT_FILE_VERSION = 1;

export type CueActionType = 'clip' | 'column' | 'clearLayer' | 'customRequest';
export type EndBehavior = 'none' | 'clearLayer' | 'hold';
export type HttpMethod = 'POST' | 'PUT';

export type CueAction =
  | { type: 'clip'; clip: number }
  | { type: 'column'; column: number }
  | { type: 'clearLayer' }
  | { type: 'customRequest'; method: HttpMethod; path: string; body?: string };

export interface Cue {
  id: string;
  /** 1-based UI lane */
  layer: number;
  startSec: number;
  durationSec: number;
  name: string;
  color: string;
  action: CueAction;
  endBehavior: EndBehavior;
  enabled: boolean;
}

export interface Song {
  id: string;
  name: string;
  audioPath: string | null;
  /** Path relative to the project file folder, when the audio lives under it. */
  audioRelPath?: string | null;
  audioFileName: string | null;
  durationSec: number;
  sampleRate: number;
  cues: Cue[];
}

export interface ResolumeSettings {
  host: string;
  port: number;
  enabled: boolean;
  /** Positive = requests are sent this many ms earlier than the cue time. */
  latencyOffsetMs: number;
}

export interface PlaybackOptions {
  retriggerOnSeek: boolean;
  clearAllOnStop: boolean;
  autoAdvance: boolean;
}

export interface Project {
  version: number;
  author: string;
  name: string;
  createdAt: string;
  modifiedAt: string;
  savedWithAppVersion: string;
  resolume: ResolumeSettings;
  layerCount: number;
  reverseLayerOrder: boolean;
  playback: PlaybackOptions;
  activeSongIndex: number;
  songs: Song[];
}

export const MIN_CUE_DURATION = 0.05;
export const MIN_LAYERS = 1;
export const MAX_LAYERS = 16;

export const CUE_PALETTE = [
  '#f5c542', '#22c3a6', '#e8556d', '#5b8def', '#b36bf2',
  '#f2884b', '#7bd65a', '#3fc1e8', '#ef6fc0', '#c9d34a',
];

let idCounter = 0;
export function newId(prefix: string): string {
  idCounter = (idCounter + 1) % 1e6;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function defaultResolume(): ResolumeSettings {
  return { host: '127.0.0.1', port: 8080, enabled: true, latencyOffsetMs: 0 };
}

export function defaultPlayback(): PlaybackOptions {
  return { retriggerOnSeek: true, clearAllOnStop: false, autoAdvance: false };
}

export function newSong(name: string): Song {
  return {
    id: newId('song'),
    name,
    audioPath: null,
    audioRelPath: null,
    audioFileName: null,
    durationSec: 0,
    sampleRate: 0,
    cues: [],
  };
}

export function newProject(appVersion: string): Project {
  const now = new Date().toISOString();
  return {
    version: PROJECT_FILE_VERSION,
    author: AUTHOR,
    name: 'Untitled Project',
    createdAt: now,
    modifiedAt: now,
    savedWithAppVersion: appVersion,
    resolume: defaultResolume(),
    layerCount: 4,
    reverseLayerOrder: false,
    playback: defaultPlayback(),
    activeSongIndex: 0,
    songs: [newSong('Song 1')],
  };
}

export function cueEnd(c: Cue): number {
  return c.startSec + c.durationSec;
}

export function defaultEndBehavior(type: CueActionType): EndBehavior {
  return type === 'clip' ? 'clearLayer' : 'none';
}

export function allowedEndBehaviors(type: CueActionType): EndBehavior[] {
  if (type === 'clip' || type === 'column') return ['none', 'clearLayer', 'hold'];
  return ['none', 'clearLayer'];
}

/** UI lane (1-based) -> Resolume layer index (1-based). */
export function laneToResolumeLayer(lane: number, layerCount: number, reverse: boolean): number {
  return reverse ? layerCount - lane + 1 : lane;
}

export function clampNumber(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Round to millisecond precision to keep stored values tidy. */
export function roundMs(sec: number): number {
  return Math.round(sec * 1000) / 1000;
}
