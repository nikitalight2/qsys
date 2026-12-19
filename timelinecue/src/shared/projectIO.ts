// Nikita Visual Arts – nikitavisual.art
// Project serialisation and tolerant loading. Loading repairs bad fields with
// defaults but never drops a cue silently; problems are returned as warnings.

import {
  AUTHOR, CUE_PALETTE, Cue, CueAction, EndBehavior, MAX_LAYERS, MIN_CUE_DURATION, MIN_LAYERS, PROJECT_FILE_VERSION,
  Project, Song, allowedEndBehaviors, defaultEndBehavior, defaultPlayback, defaultResolume, newId,
} from './model';

export function serializeProject(p: Project, appVersion: string): string {
  const out: Project = {
    ...p,
    version: PROJECT_FILE_VERSION,
    author: AUTHOR,
    modifiedAt: new Date().toISOString(),
    savedWithAppVersion: appVersion,
  };
  return JSON.stringify(out, null, 2);
}

export interface ParseResult {
  project: Project;
  warnings: string[];
}

const num = (v: unknown, def: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : def);
const str = (v: unknown, def: string): string => (typeof v === 'string' ? v : def);
const bool = (v: unknown, def: boolean): boolean => (typeof v === 'boolean' ? v : def);

export function parseProject(json: string, appVersion: string): ParseResult {
  const warnings: string[] = [];
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(json);
  } catch (e) {
    throw new Error(`Not a valid project file (JSON error: ${(e as Error).message})`);
  }
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.songs)) {
    throw new Error('Not a TimelineCue project file (no "songs" list).');
  }
  const version = num(raw.version, 1);
  if (version > PROJECT_FILE_VERSION) warnings.push(`Project was saved by a newer version (file format ${version}).`);

  const r = (raw.resolume ?? {}) as Record<string, unknown>;
  const defR = defaultResolume();
  const port = Math.round(num(r.port, defR.port));
  const layerCount = Math.round(num(raw.layerCount, 4));
  const pb = (raw.playback ?? {}) as Record<string, unknown>;
  const defPb = defaultPlayback();

  const project: Project = {
    version: PROJECT_FILE_VERSION,
    author: AUTHOR,
    name: str(raw.name, 'Untitled Project'),
    createdAt: str(raw.createdAt, new Date().toISOString()),
    modifiedAt: str(raw.modifiedAt, new Date().toISOString()),
    savedWithAppVersion: str(raw.savedWithAppVersion, appVersion),
    resolume: {
      host: str(r.host, defR.host).trim() || defR.host,
      port: port > 0 && port < 65536 ? port : defR.port,
      enabled: bool(r.enabled, defR.enabled),
      latencyOffsetMs: Math.max(-1000, Math.min(1000, num(r.latencyOffsetMs, 0))),
    },
    layerCount: Math.max(MIN_LAYERS, Math.min(MAX_LAYERS, layerCount)),
    reverseLayerOrder: bool(raw.reverseLayerOrder, false),
    playback: {
      retriggerOnSeek: bool(pb.retriggerOnSeek, defPb.retriggerOnSeek),
      clearAllOnStop: bool(pb.clearAllOnStop, defPb.clearAllOnStop),
      autoAdvance: bool(pb.autoAdvance, defPb.autoAdvance),
    },
    activeSongIndex: 0,
    songs: [],
  };

  (raw.songs as unknown[]).forEach((s, si) => {
    project.songs.push(parseSong(s, si, project.layerCount, warnings));
  });
  if (project.songs.length === 0) {
    project.songs.push({ id: newId('song'), name: 'Song 1', audioPath: null, audioRelPath: null, audioFileName: null, durationSec: 0, sampleRate: 0, cues: [] });
  }
  const maxLane = Math.max(0, ...project.songs.flatMap((s) => s.cues.map((c) => c.layer)));
  if (maxLane > project.layerCount) {
    warnings.push(`Some cues sit on lane ${maxLane}; layer count raised from ${project.layerCount} to ${maxLane}.`);
    project.layerCount = Math.min(MAX_LAYERS, maxLane);
  }
  project.activeSongIndex = Math.max(0, Math.min(project.songs.length - 1, Math.round(num(raw.activeSongIndex, 0))));
  return { project, warnings };
}

function parseSong(s: unknown, si: number, layerCount: number, warnings: string[]): Song {
  const o = (s ?? {}) as Record<string, unknown>;
  const song: Song = {
    id: str(o.id, '') || newId('song'),
    name: str(o.name, `Song ${si + 1}`),
    audioPath: typeof o.audioPath === 'string' && o.audioPath ? o.audioPath : null,
    audioRelPath: typeof o.audioRelPath === 'string' && o.audioRelPath ? o.audioRelPath : null,
    audioFileName: typeof o.audioFileName === 'string' ? o.audioFileName : null,
    durationSec: Math.max(0, num(o.durationSec, 0)),
    sampleRate: Math.max(0, num(o.sampleRate, 0)),
    cues: [],
  };
  const cues = Array.isArray(o.cues) ? o.cues : [];
  const seen = new Set<string>();
  cues.forEach((c, ci) => {
    const cue = parseCue(c, ci, layerCount, warnings, song.name);
    if (seen.has(cue.id)) cue.id = newId('cue');
    seen.add(cue.id);
    song.cues.push(cue);
  });
  return song;
}

function parseCue(c: unknown, ci: number, _layerCount: number, warnings: string[], songName: string): Cue {
  const o = (c ?? {}) as Record<string, unknown>;
  const where = `"${songName}" cue ${ci + 1}`;
  const a = (o.action ?? {}) as Record<string, unknown>;
  let action: CueAction;
  switch (a.type) {
    case 'clip': action = { type: 'clip', clip: Math.max(1, Math.round(num(a.clip, 1))) }; break;
    case 'column': action = { type: 'column', column: Math.max(1, Math.round(num(a.column, 1))) }; break;
    case 'clearLayer': action = { type: 'clearLayer' }; break;
    case 'customRequest': {
      const method = str(a.method, 'POST').toUpperCase() === 'PUT' ? 'PUT' : 'POST';
      if (str(a.method, 'POST').toUpperCase() !== method) warnings.push(`${where}: method ${String(a.method)} replaced by POST.`);
      action = { type: 'customRequest', method, path: str(a.path, ''), body: typeof a.body === 'string' ? a.body : undefined };
      break;
    }
    default:
      warnings.push(`${where}: unknown action, set to clip 1 and disabled.`);
      action = { type: 'clip', clip: 1 };
      o.enabled = false;
  }
  let endBehavior = str(o.endBehavior, defaultEndBehavior(action.type)) as EndBehavior;
  if (!allowedEndBehaviors(action.type).includes(endBehavior)) endBehavior = defaultEndBehavior(action.type);
  const layer = Math.max(1, Math.min(MAX_LAYERS, Math.round(num(o.layer, 1))));
  const dur = num(o.durationSec, 2);
  return {
    id: str(o.id, '') || newId('cue'),
    layer,
    startSec: Math.max(0, num(o.startSec, 0)),
    durationSec: Math.max(MIN_CUE_DURATION, dur),
    name: str(o.name, ''),
    color: /^#[0-9a-fA-F]{6}$/.test(str(o.color, '')) ? str(o.color, '') : CUE_PALETTE[ci % CUE_PALETTE.length],
    action,
    endBehavior,
    enabled: bool(o.enabled, true),
  };
}
