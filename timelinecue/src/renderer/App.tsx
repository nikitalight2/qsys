// Nikita Visual Arts – nikitavisual.art
// Application shell: wires the project document, audio engine, playback
// controller, REST log and all panels together.

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  CUE_PALETTE, Cue, MAX_LAYERS, Project, Song, cueEnd, newId, newProject, newSong, roundMs,
} from '../shared/model';
import { parseProject, serializeProject } from '../shared/projectIO';
import { PlaybackController } from '../shared/playbackController';
import type { MenuCommand, RestLogEntry } from '../shared/ipcTypes';
import { AudioEngine } from './audio/AudioEngine';
import { Peaks, computePeaks } from './audio/peaks';
import { api } from './api';
import { addCue, removeCue, updateCue, updateSong, useDoc } from './store';
import { Header, ConnState } from './components/Header';
import { Transport } from './components/Transport';
import { SongTabs } from './components/SongTabs';
import { AudioRow } from './components/AudioRow';
import { MAX_PPS, MIN_PPS, Timeline } from './components/Timeline';
import { Inspector } from './components/Inspector';
import { SettingsPanel } from './components/SettingsPanel';
import { OutputLog } from './components/OutputLog';
import { StatusBar } from './components/StatusBar';
import { AboutDialog, ConfirmDialog } from './components/Dialogs';

interface Decoded { buffer: AudioBuffer; peaks: Peaks }
type AudioStatus = 'none' | 'loading' | 'ready' | 'missing' | 'error';

const LRU_SIZE = 3;
const LOG_LIMIT = 2000;
const AUTOSAVE_MS = 30_000;

function fileName(p: string): string {
  return p.split(/[\\/]/).pop() ?? p;
}

function loadPref<T>(key: string, def: T): T {
  try {
    const v = localStorage.getItem(`timelinecue.${key}`);
    return v === null ? def : (JSON.parse(v) as T);
  } catch { return def; }
}
function savePref(key: string, v: unknown) {
  try { localStorage.setItem(`timelinecue.${key}`, JSON.stringify(v)); } catch { /* ignore */ }
}

export function App() {
  const [version, setVersion] = useState('0.1.0');
  const [doc, dispatch] = useDoc(newProject('0.1.0'));
  const project = doc.project;
  const songIndex = project.activeSongIndex;
  const song = project.songs[songIndex];
  const docRef = useRef(doc);
  docRef.current = doc;

  // ---------- audio + controller ----------
  const audioRef = useRef<AudioEngine | null>(null);
  const ctrlRef = useRef<PlaybackController | null>(null);
  const panicRef = useRef<() => void>(() => undefined);
  if (!audioRef.current) {
    const audio = new AudioEngine();
    audioRef.current = audio;
    ctrlRef.current = new PlaybackController({
      clock: audio,
      send: (req, meta) => api.restSend(req, meta),
      prewarm: () => api.restPrewarm(),
      panic: () => panicRef.current(),
    });
  }
  const audio = audioRef.current;
  const ctrl = ctrlRef.current!;
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  useEffect(() => ctrl.subscribe(rerender), [ctrl]);

  const decoded = useRef(new Map<string, Decoded>());
  /** Set by auto-advance: start playback as soon as the next song's audio is ready. */
  const playWhenReady = useRef(false);
  const [audioState, setAudioState] = useState<{ status: AudioStatus; error: string | null; peaks: Peaks | null; duration: number }>(
    { status: 'none', error: null, peaks: null, duration: 0 },
  );
  const [missing, setMissing] = useState<Record<string, boolean>>({});
  /** Bumped on New/Open/Restore so audio is always loaded again for the new document. */
  const [loadGen, setLoadGen] = useState(0);

  // ---------- UI state ----------
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const clipboard = useRef<Cue | null>(null);
  const [view, setView] = useState({ pps: 20, scrollX: 0 });
  const [fitRequest, setFitRequest] = useState(0);
  const [loop, setLoop] = useState<boolean>(() => loadPref('loop', false));
  const [volume, setVolume] = useState<number>(() => loadPref('volume', 0.9));
  const [follow, setFollow] = useState<boolean>(() => loadPref('follow', true));
  const [rightTab, setRightTab] = useState<'cue' | 'settings'>('cue');
  const [logOpen, setLogOpen] = useState(false);
  const [logs, setLogs] = useState<RestLogEntry[]>([]);
  const [conn, setConn] = useState<{ state: ConnState; text: string }>({ state: 'unknown', text: 'No request sent yet' });
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<RestLogEntry | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [audioProblem, setAudioProblem] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<{ json: string; savedAt: number; projectPath: string | null } | null>(null);
  const [audioLatency, setAudioLatency] = useState<number | null>(null);

  // ---------- startup ----------
  useEffect(() => {
    void api.appInfo().then((i) => setVersion(i.version));
    void api.checkRecovery().then((r) => { if (r) setRecovery(r); });
    audio.onDeviceProblem = (msg) => setAudioProblem(msg);
    const off = api.onRestLog((e) => {
      setLogs((l) => (l.length >= LOG_LIMIT ? [...l.slice(-LOG_LIMIT + 1), e] : [...l, e]));
      if (e.error?.startsWith('blocked')) return;
      if (e.status !== null) setConn({ state: 'ok', text: `Resolume answered (${e.status}) ${new Date(e.sentAt).toLocaleTimeString()}` });
      else setConn({ state: 'down', text: e.error ?? 'request failed' });
    });
    return off;
  }, [audio]);

  useEffect(() => { audio.setVolume(volume); savePref('volume', volume); }, [audio, volume]);
  useEffect(() => { savePref('loop', loop); savePref('follow', follow); }, [loop, follow]);

  // ---------- keep controller in sync ----------
  useEffect(() => {
    ctrl.setOptions({
      outputEnabled: project.resolume.enabled,
      latencyOffsetMs: project.resolume.latencyOffsetMs,
      retriggerOnSeek: project.playback.retriggerOnSeek,
      clearAllOnStop: project.playback.clearAllOnStop,
      loop,
      mapping: { layerCount: project.layerCount, reverseLayerOrder: project.reverseLayerOrder },
    });
  }, [ctrl, project.resolume.enabled, project.resolume.latencyOffsetMs, project.playback, project.layerCount, project.reverseLayerOrder, loop]);

  useEffect(() => {
    void api.restConfigure({ host: project.resolume.host, port: project.resolume.port });
  }, [project.resolume.host, project.resolume.port]);

  useEffect(() => { ctrl.setCues(song.cues); }, [ctrl, song.cues]);

  // ---------- audio loading (per song; lazily decoded, LRU of 3) ----------
  const loadDecoded = useCallback(async (path: string): Promise<Decoded> => {
    const cache = decoded.current;
    const hit = cache.get(path);
    if (hit) {
      cache.delete(path);
      cache.set(path, hit);
      return hit;
    }
    const bytes = await api.readAudio(path);
    const buffer = await audio.decode(bytes);
    const d = { buffer, peaks: computePeaks(buffer) };
    cache.set(path, d);
    while (cache.size > LRU_SIZE) cache.delete(cache.keys().next().value as string);
    return d;
  }, [audio]);

  useEffect(() => {
    let cancelled = false;
    const s = docRef.current.project.songs[docRef.current.project.activeSongIndex];
    ctrl.stop();
    audio.setBuffer(null);
    ctrl.loadSong(s.cues, 0);
    setSelectedId(null);
    if (!s.audioPath) {
      setAudioState({ status: 'none', error: null, peaks: null, duration: 0 });
      return;
    }
    setAudioState({ status: 'loading', error: null, peaks: null, duration: 0 });
    const path = s.audioPath;
    loadDecoded(path).then((d) => {
      if (cancelled) return;
      audio.setBuffer(d.buffer);
      const cur = docRef.current.project.songs[docRef.current.project.activeSongIndex];
      ctrl.loadSong(cur.cues, d.buffer.duration);
      setAudioState({ status: 'ready', error: null, peaks: d.peaks, duration: d.buffer.duration });
      setMissing((m) => (m[s.id] ? { ...m, [s.id]: false } : m));
      if (playWhenReady.current) {
        playWhenReady.current = false;
        void ctrl.play();
      }
      // Keep stored metadata in step with the actual file (not an edit, no undo step).
      if (Math.abs(cur.durationSec - d.buffer.duration) > 0.0005 || cur.sampleRate !== d.buffer.sampleRate || cur.audioFileName !== fileName(path)) {
        const p = docRef.current.project;
        dispatch({
          type: 'transient',
          project: updateSong(p, p.activeSongIndex, (x) => ({ ...x, durationSec: roundMs(d.buffer.duration), sampleRate: d.buffer.sampleRate, audioFileName: fileName(path) })),
        });
      }
    }).catch((e: Error) => {
      if (cancelled) return;
      playWhenReady.current = false;
      const isMissing = /ENOENT|no such file/i.test(e.message);
      const isAiff = /\.aiff?$/i.test(path);
      const msg = isMissing ? 'file not found'
        : isAiff ? 'AIFF cannot be decoded here; convert the file to WAV'
          : `could not decode: ${e.message.replace(/^Error invoking remote method '[^']+': /, '')}`;
      setAudioState({ status: isMissing ? 'missing' : 'error', error: msg, peaks: null, duration: 0 });
      if (isMissing) setMissing((m) => ({ ...m, [s.id]: true }));
    });
    return () => { cancelled = true; };
  }, [song.id, song.audioPath, loadGen, audio, ctrl, loadDecoded, dispatch]);

  // ---------- dirty / title / autosave ----------
  useEffect(() => {
    api.setDirty(doc.dirty, `${project.name}${doc.dirty ? ' •' : ''} — TimelineCue`);
  }, [doc.dirty, project.name]);

  useEffect(() => {
    const t = setInterval(() => {
      const d = docRef.current;
      if (d.dirty) api.writeRecovery(serializeProject(d.project, version), d.filePath);
    }, AUTOSAVE_MS);
    return () => clearInterval(t);
  }, [version]);

  useEffect(() => {
    if (rightTab !== 'settings') return;
    const t = setInterval(() => setAudioLatency(audio.ctx.state === 'running' ? audio.outputLatencyMs() : null), 1000);
    return () => clearInterval(t);
  }, [rightTab, audio]);

  // ---------- edits ----------
  const commit = useCallback((p: Project) => dispatch({ type: 'commit', project: p }), [dispatch]);
  const cur = () => docRef.current.project;
  const curSong = () => cur().songs[cur().activeSongIndex];
  const selectedCue = song.cues.find((c) => c.id === selectedId) ?? null;

  const commitCue = useCallback((c: Cue) => {
    const p = cur();
    commit(updateCue(p, p.activeSongIndex, c));
  }, [commit]);

  const createCue = useCallback((lane: number, t: number) => {
    const p = cur();
    const s = p.songs[p.activeSongIndex];
    const usedClips = s.cues.filter((c) => c.layer === lane && c.action.type === 'clip').map((c) => (c.action.type === 'clip' ? c.action.clip : 0));
    const clip = usedClips.length ? Math.max(...usedClips) + 1 : 1;
    const cue: Cue = {
      id: newId('cue'),
      layer: lane,
      startSec: roundMs(t),
      durationSec: 2,
      name: '',
      color: CUE_PALETTE[s.cues.length % CUE_PALETTE.length],
      action: { type: 'clip', clip },
      endBehavior: 'clearLayer',
      enabled: true,
    };
    commit(addCue(p, p.activeSongIndex, cue));
    setSelectedId(cue.id);
    setRightTab('cue');
  }, [commit]);

  const deleteSelected = useCallback(() => {
    if (!selectedIdRef.current) return;
    const p = cur();
    commit(removeCue(p, p.activeSongIndex, selectedIdRef.current));
    setSelectedId(null);
  }, [commit]);

  const duplicateSelected = useCallback(() => {
    const c = curSong().cues.find((x) => x.id === selectedIdRef.current);
    if (!c) return;
    const copy: Cue = { ...c, id: newId('cue'), startSec: roundMs(cueEnd(c)) };
    const p = cur();
    commit(addCue(p, p.activeSongIndex, copy));
    setSelectedId(copy.id);
  }, [commit]);

  const copySelected = useCallback(() => {
    const c = curSong().cues.find((x) => x.id === selectedIdRef.current);
    if (c) clipboard.current = c;
  }, []);

  const paste = useCallback(() => {
    const c = clipboard.current;
    if (!c) return;
    const p = cur();
    const copy: Cue = { ...c, id: newId('cue'), startSec: roundMs(ctrl.position()), layer: Math.min(c.layer, p.layerCount) };
    commit(addCue(p, p.activeSongIndex, copy));
    setSelectedId(copy.id);
  }, [commit, ctrl]);

  const nudge = useCallback((dt: number, dLane: number) => {
    const c = curSong().cues.find((x) => x.id === selectedIdRef.current);
    if (!c) return;
    const layer = Math.max(1, Math.min(cur().layerCount, c.layer + dLane));
    commitCue({ ...c, startSec: roundMs(Math.max(0, c.startSec + dt)), layer });
  }, [commitCue]);

  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;

  // ---------- songs ----------
  const selectSong = useCallback((i: number) => {
    const p = cur();
    if (i < 0 || i >= p.songs.length || i === p.activeSongIndex) return;
    playWhenReady.current = false;
    ctrl.stop();
    dispatch({ type: 'transient', project: { ...p, activeSongIndex: i } });
  }, [ctrl, dispatch]);

  useEffect(() => {
    ctrl.onEndOfSong = () => {
      const p = cur();
      if (!p.playback.autoAdvance || p.activeSongIndex >= p.songs.length - 1) return;
      playWhenReady.current = !!p.songs[p.activeSongIndex + 1].audioPath;
      dispatch({ type: 'transient', project: { ...p, activeSongIndex: p.activeSongIndex + 1 } });
    };
    return () => { ctrl.onEndOfSong = undefined; };
  }, [ctrl, dispatch]);

  const addSong = useCallback(() => {
    const p = cur();
    ctrl.stop();
    const s = newSong(`Song ${p.songs.length + 1}`);
    commit({ ...p, songs: [...p.songs, s], activeSongIndex: p.songs.length });
  }, [commit, ctrl]);

  const removeSong = useCallback((i: number) => {
    const p = cur();
    const s = p.songs[i];
    if (s.cues.length > 0 && !window.confirm(`Remove "${s.name}" and its ${s.cues.length} cues? (Undo with Ctrl+Z)`)) return;
    ctrl.stop();
    if (p.songs.length === 1) {
      commit({ ...p, songs: [newSong('Song 1')], activeSongIndex: 0 });
      return;
    }
    const songs = p.songs.filter((_, k) => k !== i);
    const active = i < p.activeSongIndex ? p.activeSongIndex - 1 : Math.min(p.activeSongIndex, songs.length - 1);
    commit({ ...p, songs, activeSongIndex: active });
  }, [commit, ctrl]);

  const moveSong = useCallback((from: number, to: number) => {
    const p = cur();
    const songs = [...p.songs];
    const activeId = p.songs[p.activeSongIndex].id;
    const [s] = songs.splice(from, 1);
    songs.splice(to, 0, s);
    commit({ ...p, songs, activeSongIndex: songs.findIndex((x) => x.id === activeId) });
  }, [commit]);

  const pickAudio = useCallback(async () => {
    const path = await api.openAudioDialog();
    if (!path) return;
    ctrl.stop();
    decoded.current.delete(path);
    const p = cur();
    try {
      const d = await loadDecoded(path);
      commit(updateSong(p, p.activeSongIndex, (s: Song) => ({
        ...s, audioPath: path, audioFileName: fileName(path), durationSec: roundMs(d.buffer.duration), sampleRate: d.buffer.sampleRate,
      })));
    } catch (e) {
      setNotice(`Could not load ${fileName(path)}: ${(e as Error).message.replace(/^Error invoking remote method '[^']+': /, '')}`);
    }
  }, [commit, ctrl, loadDecoded]);

  const removeAudio = useCallback(() => {
    const p = cur();
    ctrl.stop();
    commit(updateSong(p, p.activeSongIndex, (s) => ({ ...s, audioPath: null, audioRelPath: null, audioFileName: null, durationSec: 0, sampleRate: 0 })));
  }, [commit, ctrl]);

  // ---------- output ----------
  const doPanic = useCallback(async () => {
    const res = await api.restPanic(cur().layerCount);
    ctrl.notePanic();
    if (!res[0]?.ok && res.length > 1) setNotice(`disconnect-all failed (${res[0].error ?? res[0].status}); cleared each layer instead.`);
  }, [ctrl]);
  panicRef.current = () => void doPanic();

  const doTest = useCallback(async () => {
    setTesting(true);
    try { setTestResult(await api.restTest()); } finally { setTesting(false); }
  }, []);

  const toggleOutput = useCallback(() => {
    const p = cur();
    dispatch({ type: 'transient', project: { ...p, resolume: { ...p.resolume, enabled: !p.resolume.enabled } }, dirty: true });
  }, [dispatch]);

  // ---------- files ----------
  const saveDoc = useCallback(async (asNew = false): Promise<boolean> => {
    const d = docRef.current;
    const json = serializeProject(d.project, version);
    try {
      const path = await api.saveProject(asNew ? null : d.filePath, json);
      if (!path) return false;
      dispatch({ type: 'saved', filePath: path });
      return true;
    } catch (e) {
      setNotice(`Save failed: ${(e as Error).message}`);
      return false;
    }
  }, [dispatch, version]);

  const confirmLoseChanges = useCallback(async (): Promise<boolean> => {
    if (!docRef.current.dirty) return true;
    const c = await api.confirmDiscard();
    if (c === 'cancel') return false;
    if (c === 'save') return saveDoc();
    return true;
  }, [saveDoc]);

  const loadProjectJson = useCallback(async (json: string, filePath: string | null, audioPaths: { path: string | null; exists: boolean }[] | null, dirty: boolean) => {
    const { project: p, warnings } = parseProject(json, version);
    const miss: Record<string, boolean> = {};
    const exists = audioPaths ?? (await api.filesExist(p.songs.map((s) => s.audioPath ?? ''))).map((e, i) => ({ path: p.songs[i].audioPath, exists: e }));
    p.songs = p.songs.map((s, i) => {
      const a = exists[i];
      if (s.audioPath || a?.path) miss[s.id] = !(a?.exists ?? false);
      return a?.path ? { ...s, audioPath: a.path } : s;
    });
    ctrl.stop();
    decoded.current.clear();
    setMissing(miss);
    setSelectedId(null);
    dispatch({ type: 'load', project: p, filePath, dirty });
    setLoadGen((g) => g + 1);
    const missCount = Object.values(miss).filter(Boolean).length;
    const msgs = [...warnings];
    if (missCount) msgs.push(`${missCount} audio file${missCount > 1 ? 's are' : ' is'} missing — cues were kept. Use Replace Audio to relink.`);
    setNotice(msgs.length ? msgs.join(' ') : null);
    setFitRequest((n) => n + 1);
  }, [ctrl, dispatch, version]);

  const newDoc = useCallback(async () => {
    if (!(await confirmLoseChanges())) return;
    ctrl.stop();
    decoded.current.clear();
    setMissing({});
    setSelectedId(null);
    dispatch({ type: 'load', project: newProject(version), filePath: null, dirty: false });
    setLoadGen((g) => g + 1);
    api.clearRecovery();
  }, [confirmLoseChanges, ctrl, dispatch, version]);

  const openDoc = useCallback(async () => {
    if (!(await confirmLoseChanges())) return;
    try {
      const r = await api.openProjectDialog();
      if (!r) return;
      await loadProjectJson(r.json, r.path, r.audio, false);
    } catch (e) {
      setNotice(`Could not open project: ${(e as Error).message}`);
    }
  }, [confirmLoseChanges, loadProjectJson]);

  // ---------- commands (menu + keyboard) ----------
  const handlers = useRef<Record<MenuCommand, () => void>>({} as Record<MenuCommand, () => void>);
  handlers.current = {
    new: () => void newDoc(),
    open: () => void openDoc(),
    save: () => void saveDoc(false),
    saveAs: () => void saveDoc(true),
    undo: () => dispatch({ type: 'undo' }),
    redo: () => dispatch({ type: 'redo' }),
    copy: copySelected,
    paste,
    duplicate: duplicateSelected,
    delete: deleteSelected,
    about: () => setAboutOpen(true),
    panic: () => void doPanic(),
    toggleLog: () => setLogOpen((v) => !v),
    settings: () => setRightTab('settings'),
    fitSong: () => setFitRequest((n) => n + 1),
    follow: () => setFollow((v) => !v),
    'save-and-close': () => { void saveDoc(false).then((ok) => { if (ok) api.closeNow(); }); },
  };

  useEffect(() => api.onMenu((cmd) => handlers.current[cmd]?.()), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
        && !(el instanceof HTMLInputElement && ['checkbox', 'range', 'radio', 'button'].includes(el.type));
      const mod = e.ctrlKey || e.metaKey;
      const h = handlers.current;
      if (mod && e.key === '.') { e.preventDefault(); h.panic(); return; }
      if (e.key === 'Escape') {
        if (typing) { el?.blur(); return; }
        if (aboutOpenRef.current) { setAboutOpen(false); return; }
        e.preventDefault();
        h.panic();
        return;
      }
      if (typing) return;
      const k = e.key.toLowerCase();
      if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); h.undo(); return; }
      if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); h.redo(); return; }
      if (mod && k === 'c') { e.preventDefault(); h.copy(); return; }
      if (mod && k === 'v') { e.preventDefault(); h.paste(); return; }
      if (mod && k === 'd') { e.preventDefault(); h.duplicate(); return; }
      if (mod) return;
      if (e.key === ' ') { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur?.(); ctrl.togglePlay(); return; }
      if (e.key === 'Home') { e.preventDefault(); ctrl.seek(0); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); h.delete(); return; }
      if (k === 'f') { h.follow(); return; }
      const step = e.shiftKey ? 0.1 : 0.01;
      if (e.key === 'ArrowLeft') { e.preventDefault(); nudge(-step, 0); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); nudge(step, 0); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); nudge(0, -1); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); nudge(0, 1); return; }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ctrl, nudge]);
  const aboutOpenRef = useRef(aboutOpen);
  aboutOpenRef.current = aboutOpen;

  // ---------- automation hook (only when started for automated tests) ----------
  useEffect(() => {
    if (!new URLSearchParams(location.search).has('automation')) return;
    (window as unknown as Record<string, unknown>).__timelinecue = {
      // Resolves after React has run the audio-loading effect for the new document.
      loadProjectJson: async (json: string) => { await loadProjectJson(json, null, null, false); await new Promise((r) => setTimeout(r, 50)); },
      play: () => ctrl.play(),
      pause: () => ctrl.pause(),
      stop: () => ctrl.stop(),
      seek: (t: number) => ctrl.seek(t),
      epochAt: (u: number) => performance.timeOrigin + audio.perfAtU(u),
      state: () => ({ state: ctrl.state, position: ctrl.position(), duration: ctrl.duration, audio: audioStateRef.current.status, ctx: audio.ctx.state }),
      project: () => docRef.current.project,
      view: () => viewRef.current,
      selectedId: () => selectedIdRef.current,
      filePath: () => docRef.current.filePath,
      dirty: () => docRef.current.dirty,
      setOutput: (on: boolean) => { const p = cur(); dispatch({ type: 'transient', project: { ...p, resolume: { ...p.resolume, enabled: on } } }); },
      setLoop: (on: boolean) => setLoop(on),
      logs: () => logsRef.current,
      conn: () => connRef.current,
      panic: () => doPanic(),
      test: () => api.restTest(),
    };
  }, [audio, ctrl, dispatch, doPanic, loadProjectJson]);
  const audioStateRef = useRef(audioState);
  audioStateRef.current = audioState;
  const logsRef = useRef(logs);
  logsRef.current = logs;
  const connRef = useRef(conn);
  connRef.current = conn;
  const viewRef = useRef(view);
  viewRef.current = view;

  // ---------- derived ----------
  const rttMedian = useMemo(() => {
    const v = logs.filter((l) => l.ok && l.rttMs !== null).slice(-50).map((l) => l.rttMs!).sort((a, b) => a - b);
    return v.length ? v[Math.floor(v.length / 2)] : null;
  }, [logs]);

  const getPosition = useCallback(() => ctrl.position(), [ctrl]);
  const isPlaying = useCallback(() => ctrl.state === 'playing', [ctrl]);
  const onView = useCallback((v: { pps?: number; scrollX?: number }) => {
    setView((old) => {
      const pps = v.pps !== undefined ? Math.max(MIN_PPS, Math.min(MAX_PPS, v.pps)) : old.pps;
      const scrollX = v.scrollX !== undefined ? Math.max(0, v.scrollX) : old.scrollX;
      return pps === old.pps && scrollX === old.scrollX ? old : { pps, scrollX };
    });
  }, []);
  const onZoom = useCallback((pps: number) => {
    setView((old) => {
      // Keep the playhead (or view start) in place while zooming from the slider.
      const anchor = ctrl.position();
      const ax = anchor * old.pps - old.scrollX;
      const inView = ax >= 0 && ax <= 2000;
      const scrollX = inView ? Math.max(0, anchor * pps - ax) : (old.scrollX / old.pps) * pps;
      return { pps, scrollX };
    });
  }, [ctrl]);

  const audioNote = audioState.status === 'none' ? 'No audio — use Browse Audio to load a file'
    : audioState.status === 'loading' ? 'Decoding audio…'
      : audioState.status === 'missing' ? `Audio file not found: ${song.audioPath ?? ''}`
        : audioState.status === 'error' ? `Audio error: ${audioState.error ?? ''}` : null;

  const target = `${project.resolume.host}:${project.resolume.port}`;

  return (
    <div className={`app ${logOpen ? 'with-log' : ''}`}>
      <Header
        projectName={project.name}
        dirty={doc.dirty}
        outputEnabled={project.resolume.enabled}
        conn={conn.state}
        connText={conn.text}
        onRename={(name) => commit({ ...cur(), name })}
        onToggleOutput={toggleOutput}
        onOpenSettings={() => setRightTab('settings')}
        onToggleLog={() => setLogOpen((v) => !v)}
        logOpen={logOpen}
        onAbout={() => setAboutOpen(true)}
      />
      <Transport
        state={ctrl.state}
        canPlay={audioState.status === 'ready'}
        getPosition={getPosition}
        duration={audioState.duration}
        onPlayPause={() => ctrl.togglePlay()}
        onStop={() => ctrl.stop()}
        onPrev={() => selectSong(songIndex - 1)}
        onNext={() => selectSong(songIndex + 1)}
        onAddSong={addSong}
        loop={loop}
        onLoop={setLoop}
        volume={volume}
        onVolume={setVolume}
        pps={view.pps}
        onZoom={onZoom}
        onFit={() => setFitRequest((n) => n + 1)}
        follow={follow}
        onFollow={setFollow}
        onPanic={() => void doPanic()}
      />
      <SongTabs
        songs={project.songs}
        active={songIndex}
        missing={missing}
        onSelect={selectSong}
        onRename={(i, name) => commit(updateSong(cur(), i, (s) => ({ ...s, name })))}
        onClose={removeSong}
        onMove={moveSong}
      />
      <AudioRow song={song} status={audioState.status} error={audioState.error} onBrowse={pickAudio} onReplace={pickAudio} onRemove={removeAudio} />
      {!project.resolume.enabled && <div className="banner muted-banner">Output muted — cues are not sent to Resolume (Panic still works).</div>}
      {conn.state === 'down' && project.resolume.enabled && (
        <div className="banner error">Resolume not reachable at {target} ({conn.text}). Audio keeps playing; failed requests are not retried.</div>
      )}
      {audioProblem && <div className="banner error">{audioProblem} <button className="link" onClick={() => setAudioProblem(null)}>Dismiss</button></div>}
      {notice && <div className="banner info">{notice} <button className="link" onClick={() => setNotice(null)}>Dismiss</button></div>}
      <main className="main">
        <Timeline
          song={song}
          peaks={audioState.peaks}
          audioDuration={audioState.duration}
          audioNote={audioNote}
          layerCount={project.layerCount}
          reverseLayerOrder={project.reverseLayerOrder}
          pps={view.pps}
          scrollX={view.scrollX}
          onView={onView}
          selectedId={selectedId}
          onSelect={(id) => { setSelectedId(id); if (id) setRightTab('cue'); }}
          onCommitCue={commitCue}
          onCreateCue={createCue}
          getPosition={getPosition}
          isPlaying={isPlaying}
          onSeek={(t) => ctrl.seek(t)}
          follow={follow}
          fitRequest={fitRequest}
        />
        <aside className="side">
          <div className="side-tabs">
            <button className={rightTab === 'cue' ? 'active' : ''} onClick={() => setRightTab('cue')}>Cue</button>
            <button className={rightTab === 'settings' ? 'active' : ''} onClick={() => setRightTab('settings')}>Resolume</button>
          </div>
          <div className="side-body">
            {rightTab === 'cue' ? (
              <Inspector
                cue={selectedCue}
                layerCount={project.layerCount}
                reverseLayerOrder={project.reverseLayerOrder}
                onChange={commitCue}
                onDelete={deleteSelected}
                onDuplicate={duplicateSelected}
              />
            ) : (
              <SettingsPanel
                project={project}
                onChange={(p) => commit({ ...p, layerCount: Math.max(1, Math.min(MAX_LAYERS, p.layerCount)) })}
                onTest={() => void doTest()}
                testing={testing}
                testResult={testResult}
                onPanic={() => void doPanic()}
                rttMedian={rttMedian}
                audioLatencyMs={audioLatency}
              />
            )}
          </div>
        </aside>
      </main>
      {logOpen && <OutputLog entries={logs} onClear={() => setLogs([])} onClose={() => setLogOpen(false)} />}
      <StatusBar song={song} target={target} conn={conn.state} lastFired={ctrl.lastFired} state={ctrl.state} version={version} />
      {aboutOpen && <AboutDialog version={version} onClose={() => setAboutOpen(false)} />}
      {recovery && (
        <ConfirmDialog
          title="Restore unsaved work?"
          message={`A recovery copy from ${new Date(recovery.savedAt).toLocaleString()} was found${recovery.projectPath ? ` (${fileName(recovery.projectPath)})` : ''}. Restore it?`}
          confirm="Restore"
          cancel="Discard"
          onConfirm={() => {
            const r = recovery;
            setRecovery(null);
            void loadProjectJson(r.json, r.projectPath, null, true).catch((e) => setNotice(`Recovery failed: ${(e as Error).message}`));
          }}
          onCancel={() => { setRecovery(null); api.clearRecovery(); }}
        />
      )}
    </div>
  );
}
