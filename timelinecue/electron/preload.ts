// Nikita Visual Arts – nikitavisual.art
// Preload: exposes a narrow, typed API to the renderer.

import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron';
import type { AppApi, MenuCommand, RestLogEntry } from '../src/shared/ipcTypes';

const api: AppApi = {
  appInfo: () => ipcRenderer.invoke('app:info'),
  restConfigure: (cfg) => ipcRenderer.invoke('rest:configure', cfg),
  restSend: (req, meta) => ipcRenderer.send('rest:send', req, meta),
  restTest: () => ipcRenderer.invoke('rest:test'),
  restPanic: (layerCount) => ipcRenderer.invoke('rest:panic', layerCount),
  restPrewarm: () => ipcRenderer.send('rest:prewarm'),
  onRestLog: (cb) => {
    const h = (_e: IpcRendererEvent, entry: RestLogEntry) => cb(entry);
    ipcRenderer.on('rest:log', h);
    return () => ipcRenderer.removeListener('rest:log', h);
  },
  openAudioDialog: () => ipcRenderer.invoke('audio:open-dialog'),
  readAudio: (p) => ipcRenderer.invoke('audio:read', p),
  filesExist: (paths) => ipcRenderer.invoke('fs:exists', paths),
  openProjectDialog: () => ipcRenderer.invoke('project:open-dialog'),
  saveProject: (p, json) => ipcRenderer.invoke('project:save', p, json),
  setDirty: (dirty, title) => ipcRenderer.send('project:set-dirty', dirty, title),
  confirmDiscard: () => ipcRenderer.invoke('dialog:confirm-discard'),
  writeRecovery: (json, projectPath) => ipcRenderer.send('recovery:write', json, projectPath),
  checkRecovery: () => ipcRenderer.invoke('recovery:check'),
  clearRecovery: () => ipcRenderer.send('recovery:clear'),
  closeNow: () => ipcRenderer.send('app:close-now'),
  openExternal: (url) => ipcRenderer.send('app:open-external', url),
  onMenu: (cb) => {
    const h = (_e: IpcRendererEvent, cmd: MenuCommand) => cb(cmd);
    ipcRenderer.on('menu', h);
    return () => ipcRenderer.removeListener('menu', h);
  },
};

contextBridge.exposeInMainWorld('api', api);
