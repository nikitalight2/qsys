// Nikita Visual Arts – nikitavisual.art
// Electron main process: window, menu, file dialogs, project I/O, REST sender.

import { app, BrowserWindow, dialog, ipcMain, Menu, MenuItemConstructorOptions, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { RestSender } from './restSender';
import { resolveAudioPaths, withRelativeAudioPaths, writeFileAtomic } from './projectFiles';
import type { MenuCommand, OpenedProject, RecoveryInfo, RestSendMeta } from '../src/shared/ipcTypes';
import type { RestRequest } from '../src/shared/requestBuilder';

const AUDIO_EXTENSIONS = ['mp3', 'wav', 'wave', 'aif', 'aiff', 'flac', 'ogg', 'oga', 'm4a', 'aac', 'opus', 'webm'];
const WEBSITE = 'https://nikitavisual.art';

let win: BrowserWindow | null = null;
let dirty = false;
let allowClose = false;

const recoveryFile = () => path.join(app.getPath('userData'), 'recovery.json');

const sender = new RestSender((entry) => {
  if (win && !win.isDestroyed()) win.webContents.send('rest:log', entry);
});

function sendMenu(cmd: MenuCommand): void {
  if (win && !win.isDestroyed()) win.webContents.send('menu', cmd);
}

function buildMenu(): void {
  const isMac = process.platform === 'darwin';
  // Edit/transport shortcuts are handled in the renderer (so text fields keep
  // their own undo/copy/paste); the menu only shows them.
  const item = (label: string, cmd: MenuCommand, accelerator?: string, register = true): MenuItemConstructorOptions => ({
    label, accelerator, registerAccelerator: register, click: () => sendMenu(cmd),
  });
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        item('New Project', 'new', 'CmdOrCtrl+N'),
        item('Open…', 'open', 'CmdOrCtrl+O'),
        { type: 'separator' },
        item('Save', 'save', 'CmdOrCtrl+S'),
        item('Save As…', 'saveAs', 'CmdOrCtrl+Shift+S'),
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit', label: 'Exit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        item('Undo', 'undo', 'CmdOrCtrl+Z', false),
        item('Redo', 'redo', isMac ? 'Cmd+Shift+Z' : 'Ctrl+Y', false),
        { type: 'separator' },
        item('Copy Cue', 'copy', 'CmdOrCtrl+C', false),
        item('Paste Cue', 'paste', 'CmdOrCtrl+V', false),
        item('Duplicate Cue', 'duplicate', 'CmdOrCtrl+D', false),
        item('Delete Cue', 'delete', 'Delete', false),
      ],
    },
    {
      label: 'View',
      submenu: [
        item('Fit Song', 'fitSong', 'CmdOrCtrl+0'),
        item('Follow Playhead', 'follow', 'F', false),
        item('Output Log', 'toggleLog', 'CmdOrCtrl+L'),
        item('Resolume Settings', 'settings', 'CmdOrCtrl+,'),
        { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }]),
      ],
    },
    {
      label: 'Show',
      submenu: [item('Panic / Clear All', 'panic', 'CmdOrCtrl+.', false)],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        item('About TimelineCue', 'about'),
        { label: 'nikitavisual.art', click: () => void shell.openExternal(WEBSITE) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 680,
    backgroundColor: '#14161b',
    title: 'TimelineCue',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Cue timing must not be throttled when the window is in the background.
      backgroundThrottling: false,
    },
  });
  win.once('ready-to-show', () => win?.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (!devUrl || !url.startsWith(devUrl)) e.preventDefault();
  });
  win.on('close', (e) => {
    if (allowClose || !dirty) {
      if (!dirty) clearRecovery();
      return;
    }
    e.preventDefault();
    const choice = dialog.showMessageBoxSync(win!, {
      type: 'warning',
      buttons: ['Save', 'Discard', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      title: 'Unsaved changes',
      message: 'The project has unsaved changes.',
      detail: 'Save before closing?',
    });
    if (choice === 0) sendMenu('save-and-close');
    else if (choice === 1) {
      clearRecovery();
      allowClose = true;
      win?.close();
    }
  });
  win.on('closed', () => { win = null; });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  // Automated tests start the app with TIMELINECUE_AUTOMATION=1 to get a scripting hook.
  const automation = process.env.TIMELINECUE_AUTOMATION === '1';
  if (devUrl) void win.loadURL(automation ? `${devUrl}?automation=1` : devUrl);
  else void win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), automation ? { query: { automation: '1' } } : undefined);
}

function clearRecovery(): void {
  try { fs.rmSync(recoveryFile(), { force: true }); } catch { /* ignore */ }
}

function registerIpc(): void {
  ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform }));

  ipcMain.handle('rest:configure', (_e, cfg: { host: string; port: number }) => sender.configure(cfg.host, cfg.port));
  ipcMain.on('rest:send', (_e, req: RestRequest, meta?: RestSendMeta) => sender.send(req, meta));
  ipcMain.on('rest:prewarm', () => sender.prewarm());
  ipcMain.handle('rest:test', () => sender.test());
  ipcMain.handle('rest:panic', (_e, layerCount: number) => sender.panic(Math.max(1, Math.min(16, layerCount | 0))));

  ipcMain.handle('audio:open-dialog', async () => {
    const r = await dialog.showOpenDialog(win!, {
      title: 'Choose audio file',
      properties: ['openFile'],
      filters: [{ name: 'Audio', extensions: AUDIO_EXTENSIONS }, { name: 'All files', extensions: ['*'] }],
    });
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0];
  });
  ipcMain.handle('audio:read', async (_e, p: string) => {
    const buf = await fs.promises.readFile(p);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  });
  ipcMain.handle('fs:exists', (_e, paths: string[]) => paths.map((p) => !!p && fs.existsSync(p)));

  ipcMain.handle('project:open-dialog', async (): Promise<OpenedProject | null> => {
    const r = await dialog.showOpenDialog(win!, {
      title: 'Open project',
      properties: ['openFile'],
      filters: [{ name: 'TimelineCue project', extensions: ['json'] }],
    });
    if (r.canceled || r.filePaths.length === 0) return null;
    const p = r.filePaths[0];
    const json = await fs.promises.readFile(p, 'utf8');
    let audio: OpenedProject['audio'] = [];
    try { audio = resolveAudioPaths(json, p); } catch { /* invalid JSON is reported by the renderer */ }
    return { path: p, json, audio };
  });
  ipcMain.handle('project:save', async (_e, p: string | null, json: string) => {
    let target = p;
    if (!target) {
      const r = await dialog.showSaveDialog(win!, {
        title: 'Save project',
        defaultPath: 'Untitled Project.json',
        filters: [{ name: 'TimelineCue project', extensions: ['json'] }],
      });
      if (r.canceled || !r.filePath) return null;
      target = r.filePath.toLowerCase().endsWith('.json') ? r.filePath : `${r.filePath}.json`;
    }
    writeFileAtomic(target, withRelativeAudioPaths(json, target));
    clearRecovery();
    return target;
  });
  ipcMain.on('project:set-dirty', (_e, d: boolean, title: string) => {
    dirty = d;
    if (win && !win.isDestroyed()) {
      win.setTitle(title);
      win.setDocumentEdited(d);
    }
  });
  ipcMain.handle('dialog:confirm-discard', () => {
    const choice = dialog.showMessageBoxSync(win!, {
      type: 'warning',
      buttons: ['Save', 'Discard', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      title: 'Unsaved changes',
      message: 'The project has unsaved changes.',
    });
    return (['save', 'discard', 'cancel'] as const)[choice];
  });

  ipcMain.on('recovery:write', (_e, json: string, projectPath: string | null) => {
    const info: RecoveryInfo = { json, savedAt: Date.now(), projectPath };
    try { writeFileAtomic(recoveryFile(), JSON.stringify(info)); } catch { /* best effort */ }
  });
  ipcMain.handle('recovery:check', (): RecoveryInfo | null => {
    try {
      const info = JSON.parse(fs.readFileSync(recoveryFile(), 'utf8')) as RecoveryInfo;
      return typeof info.json === 'string' ? info : null;
    } catch { return null; }
  });
  ipcMain.on('recovery:clear', () => clearRecovery());

  ipcMain.on('app:close-now', () => {
    allowClose = true;
    win?.close();
  });
  ipcMain.on('app:open-external', (_e, url: string) => {
    if (url === WEBSITE || url.startsWith(WEBSITE + '/')) void shell.openExternal(url);
  });
}

app.setAppUserModelId('art.nikitavisual.timelinecue');
if (process.env.TIMELINECUE_USER_DATA) app.setPath('userData', process.env.TIMELINECUE_USER_DATA);
app.whenReady().then(() => {
  registerIpc();
  buildMenu();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => {
  sender.destroy();
  app.quit();
});
