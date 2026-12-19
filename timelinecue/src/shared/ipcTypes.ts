// Nikita Visual Arts – nikitavisual.art
// Types shared between the main process, preload and renderer.

import type { RestRequest } from './requestBuilder';

export interface RestLogEntry {
  id: number;
  /** Wall-clock time the request left, ms since epoch. */
  sentAt: number;
  method: string;
  path: string;
  body?: string;
  kind: RestRequest['kind'];
  lane: number | null;
  cueName?: string;
  status: number | null;
  ok: boolean;
  /** Short error text: timeout, connection refused, blocked, ... */
  error?: string;
  rttMs: number | null;
  queuedMs: number;
  /** Request left before the previous one on its lane finished (lane cap reached). */
  overtook?: boolean;
  /** Parsed JSON or text of the response, for GET requests only (truncated). */
  response?: unknown;
  /** Lateness of the dispatch vs. its scheduled moment, measured in the renderer. */
  dispatchDeltaMs?: number;
}

export interface RestSendMeta {
  dispatchDeltaMs?: number;
}

export interface OpenedProject {
  path: string;
  json: string;
  /** Per song: resolved absolute audio path (relative path preferred) and whether it exists. */
  audio: { path: string | null; exists: boolean }[];
}

export interface RecoveryInfo {
  json: string;
  savedAt: number;
  projectPath: string | null;
}

export type MenuCommand =
  | 'new' | 'open' | 'save' | 'saveAs'
  | 'undo' | 'redo' | 'copy' | 'paste' | 'duplicate' | 'delete'
  | 'about' | 'panic' | 'toggleLog' | 'settings' | 'fitSong' | 'follow'
  | 'save-and-close';

export interface AppApi {
  appInfo(): Promise<{ version: string; platform: string }>;
  restConfigure(cfg: { host: string; port: number }): Promise<void>;
  restSend(req: RestRequest, meta?: RestSendMeta): void;
  restTest(): Promise<RestLogEntry>;
  restPanic(layerCount: number): Promise<RestLogEntry[]>;
  restPrewarm(): void;
  onRestLog(cb: (e: RestLogEntry) => void): () => void;
  openAudioDialog(): Promise<string | null>;
  readAudio(path: string): Promise<Uint8Array>;
  filesExist(paths: string[]): Promise<boolean[]>;
  openProjectDialog(): Promise<OpenedProject | null>;
  saveProject(path: string | null, json: string): Promise<string | null>;
  setDirty(dirty: boolean, title: string): void;
  confirmDiscard(): Promise<'save' | 'discard' | 'cancel'>;
  writeRecovery(json: string, projectPath: string | null): void;
  checkRecovery(): Promise<RecoveryInfo | null>;
  clearRecovery(): void;
  closeNow(): void;
  openExternal(url: string): void;
  onMenu(cb: (cmd: MenuCommand) => void): () => void;
}
