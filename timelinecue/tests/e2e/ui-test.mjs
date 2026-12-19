// Nikita Visual Arts – nikitavisual.art
// End-to-end editing test: drives the built app with mouse and keyboard.
// Covers cue create/move/trim/inspector/duplicate/delete/undo/redo, songs,
// save → reopen, the unsaved-changes prompt and the About window.
// Native file dialogs are replaced in the main process for the test.
//
// Run: npm run build && npm run test:ui   (on Linux without a display: xvfb-run -a npm run test:ui)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright-core';
import { writeClickWav } from './wav.mjs';

const require = createRequire(import.meta.url);
const electronPath = require('electron');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const outDir = path.join(root, 'tests', 'e2e', 'out');
fs.mkdirSync(outDir, { recursive: true });
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'timelinecue-ui-'));
const wav = path.join(work, 'audio', 'song.wav');
fs.mkdirSync(path.dirname(wav));
writeClickWav(wav, 20);
const projectFile = path.join(work, 'show.json');

let failures = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch() {
  const app = await _electron.launch({
    executablePath: electronPath,
    args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    cwd: root,
    env: { ...process.env, TIMELINECUE_AUTOMATION: '1', TIMELINECUE_USER_DATA: path.join(work, 'userdata') },
  });
  const page = await app.firstWindow();
  page.on('pageerror', (e) => { console.log('PAGE ERROR', e.message); failures++; });
  await page.waitForFunction(() => !!window.__timelinecue);
  return { app, page };
}

function layoutFor(box, lanes) {
  const waveH = Math.round(Math.max(60, Math.min(170, box.height * 0.3)));
  const lanesTop = 24 + waveH;
  const laneH = Math.max(18, Math.min(72, Math.floor((box.height - lanesTop) / lanes)));
  return { lanesTop, laneH };
}

let { app, page } = await launch();
const tc = (fn, arg) => page.evaluate(fn, arg);
const cues = async () => (await tc(() => window.__timelinecue.project())).songs[0].cues;

try {
  // Start from a project with audio, so the timeline has a real length.
  const start = {
    version: 1, name: 'UI test', resolume: { host: '127.0.0.1', port: 18999, enabled: true, latencyOffsetMs: 0 },
    layerCount: 4, activeSongIndex: 0,
    songs: [{ id: 's1', name: 'First', audioPath: wav, audioFileName: 'song.wav', durationSec: 20, sampleRate: 44100, cues: [] }],
  };
  await tc((j) => window.__timelinecue.loadProjectJson(j), JSON.stringify(start));
  await page.waitForFunction(() => window.__timelinecue.state().audio === 'ready');
  await sleep(300);
  const overlay = page.locator('canvas.timeline-overlay');
  const box = await overlay.boundingBox();
  const L = layoutFor(box, 4);
  const view = await tc(() => window.__timelinecue.view());
  const xAt = (t) => box.x + 86 + t * view.pps - view.scrollX;
  const yLane = (lane) => box.y + L.lanesTop + (lane - 0.5) * L.laneH;

  // ---- create cues on 4 lanes by double-click ----
  for (const [lane, t] of [[1, 2], [2, 5], [3, 8], [4, 11]]) await page.mouse.dblclick(xAt(t), yLane(lane));
  let cs = await cues();
  check(cs.length === 4 && [1, 2, 3, 4].every((l) => cs.some((c) => c.layer === l)), `double-click created cues on 4 lanes (${cs.map((c) => `L${c.layer}@${c.startSec}`).join(', ')})`);
  check(cs.every((c) => c.durationSec === 2 && c.action.type === 'clip'), 'new cues: 2 s, clip action');
  check(await page.locator('.unsaved').isVisible(), 'Unsaved indicator shown');

  // ---- drag body: move cue 1 by +1 s and to lane 2 ----
  const c1 = cs.find((c) => c.layer === 1);
  await page.mouse.move(xAt(c1.startSec + 1), yLane(1));
  await page.mouse.down();
  await page.mouse.move(xAt(c1.startSec + 1.5), yLane(1), { steps: 5 });
  await page.mouse.move(xAt(c1.startSec + 2), yLane(2), { steps: 5 });
  await page.mouse.up();
  let moved = (await cues()).find((c) => c.id === c1.id);
  check(Math.abs(moved.startSec - (c1.startSec + 1)) < 0.06 && moved.layer === 2, `drag moved cue to ${moved.startSec}s, lane ${moved.layer}`);

  // ---- drag right edge: trim duration ----
  const endX = xAt(moved.startSec + moved.durationSec) - 2;
  await page.mouse.move(endX, yLane(2));
  await page.mouse.down();
  await page.mouse.move(endX + view.pps * 1.0, yLane(2), { steps: 5 });
  await page.mouse.up();
  const trimmed = (await cues()).find((c) => c.id === c1.id);
  check(Math.abs(trimmed.durationSec - 3) < 0.08, `edge drag trimmed duration to ${trimmed.durationSec}s`);

  // ---- inspector numeric edit ----
  const startField = page.locator('.inspector .row.three input').first();
  await startField.fill('00:03.250');
  await startField.press('Enter');
  let edited = (await cues()).find((c) => c.id === c1.id);
  check(edited.startSec === 3.25, `inspector start "00:03.250" → ${edited.startSec}`);
  const durField = page.locator('.inspector .row.three input').nth(1);
  await durField.fill('1.5');
  await durField.press('Enter');
  edited = (await cues()).find((c) => c.id === c1.id);
  check(edited.durationSec === 1.5, `inspector duration "1.5" → ${edited.durationSec}`);
  await page.locator('.inspector select').nth(1).selectOption('column');
  edited = (await cues()).find((c) => c.id === c1.id);
  check(edited.action.type === 'column', 'inspector action type → column');
  await page.locator('.inspector select').nth(1).selectOption('clip');

  // ---- duplicate, delete, undo, redo (keyboard; focus away from fields) ----
  await page.mouse.click(xAt(edited.startSec + 0.3), yLane(edited.layer));
  const before = (await cues()).length;
  await page.keyboard.press('Control+d');
  check((await cues()).length === before + 1, 'Ctrl+D duplicated');
  await page.keyboard.press('Delete');
  check((await cues()).length === before, 'Delete removed the duplicate');
  await page.keyboard.press('Control+z');
  check((await cues()).length === before + 1, 'Ctrl+Z restored it');
  await page.keyboard.press('Control+y');
  check((await cues()).length === before, 'Ctrl+Y removed it again');
  await page.mouse.click(xAt(edited.startSec + 0.3), yLane(edited.layer));
  const sel = await tc(() => window.__timelinecue.selectedId());
  const beforeNudge = (await cues()).find((c) => c.id === sel)?.startSec;
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  const after = (await cues()).find((c) => c.id === sel)?.startSec;
  check(sel === edited.id && Math.abs(after - beforeNudge - 0.11) < 1e-6, `arrows nudged +10 ms and +100 ms (${beforeNudge} → ${after})`);

  // ---- transport keys ----
  await page.keyboard.press('Space');
  await sleep(600);
  let st = await tc(() => window.__timelinecue.state());
  check(st.state === 'playing' && st.position > 0.2, `Space starts playback (pos ${st.position.toFixed(2)})`);
  await page.keyboard.press('Space');
  st = await tc(() => window.__timelinecue.state());
  check(st.state === 'paused', 'Space pauses');
  await page.keyboard.press('Home');
  st = await tc(() => window.__timelinecue.state());
  check(st.position === 0, 'Home returns to start');

  // ---- songs ----
  await page.keyboard.press('Space');
  await sleep(200);
  await page.locator('button[title="Add song"]').click();
  let p = await tc(() => window.__timelinecue.project());
  st = await tc(() => window.__timelinecue.state());
  check(p.songs.length === 2 && p.activeSongIndex === 1 && st.state === 'stopped', 'Add song creates a tab, switches to it and stops playback');
  check((await page.locator('.song-tab').count()) === 2, 'two song tabs');
  await page.locator('.song-tab').first().click();
  p = await tc(() => window.__timelinecue.project());
  check(p.activeSongIndex === 0, 'clicking the first tab switches back');

  // ---- About window ----
  await page.locator('.brand').click();
  const aboutText = await page.locator('.modal.about').innerText();
  check(aboutText.includes('Nikita Visual Arts – nikitavisual.art'), 'About shows "Nikita Visual Arts – nikitavisual.art"');
  check((await page.locator('.modal.about img').getAttribute('src'))?.includes('logo-horizontal'), 'About shows the logo');
  await page.screenshot({ path: path.join(outDir, 'ui-about.png') });
  await page.locator('.modal.about button', { hasText: 'Close' }).click();
  check((await page.locator('.brand-credit').innerText()) === 'Nikita Visual Arts – nikitavisual.art', 'header shows the name and website');

  // ---- settings: change Resolume target so we can check it survives save/open ----
  await page.locator('.side-tabs button', { hasText: 'Resolume' }).click();
  const hostField = page.locator('.settings .row').first().locator('input');
  await hostField.fill('10.1.2.3');
  await hostField.press('Enter');
  const portField = page.locator('.settings .row').nth(1).locator('input');
  await portField.fill('8090');
  await portField.press('Enter');
  await page.screenshot({ path: path.join(outDir, 'ui-settings.png') });

  // ---- save (dialog replaced) ----
  await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, projectFile);
  await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => undefined);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu', 'save'));
  await page.waitForFunction(() => !window.__timelinecue.dirty(), null, { timeout: 5000 });
  const saved = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
  check(saved.author === 'Nikita Visual Arts – nikitavisual.art', 'saved file has author');
  check(saved.songs[0].audioRelPath === 'audio/song.wav', `relative audio path stored (${saved.songs[0].audioRelPath})`);
  check(saved.resolume.host === '10.1.2.3' && saved.resolume.port === 8090, 'Resolume settings saved');
  const savedCues = saved.songs[0].cues;

  // ---- unsaved-changes prompt on close ----
  await tc(() => window.__timelinecue.setOutput(false));
  await page.locator('.output-badge').click(); // marks dirty
  await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 2; }); // Cancel
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await sleep(300);
  check(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length) === 1, 'Cancel in the unsaved prompt keeps the window open');
  await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1; }); // Discard
  const closed = app.waitForEvent('close');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await closed;
  check(true, 'Discard closes the app');

  // ---- reopen ----
  ({ app, page } = await launch());
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, projectFile);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu', 'open'));
  await page.waitForFunction(() => window.__timelinecue.filePath() !== null, null, { timeout: 5000 });
  await page.waitForFunction(() => window.__timelinecue.state().audio === 'ready', null, { timeout: 10000 });
  const re = await page.evaluate(() => window.__timelinecue.project());
  check(re.songs.length === 2 && re.songs[0].name === 'First', 'reopened: songs restored');
  check(JSON.stringify(re.songs[0].cues) === JSON.stringify(savedCues), `reopened: ${re.songs[0].cues.length} cues restored exactly`);
  check(re.resolume.host === '10.1.2.3' && re.resolume.port === 8090, 'reopened: Resolume settings restored');
  check(re.songs[0].audioPath === wav, 'reopened: audio link restored');
  await page.screenshot({ path: path.join(outDir, 'ui-reopened.png') });
} catch (e) {
  console.log('ERROR', e);
  failures++;
} finally {
  await app.close().catch(() => undefined);
  fs.rmSync(work, { recursive: true, force: true });
}
console.log(failures === 0 ? '\nALL UI CHECKS PASSED' : `\n${failures} UI CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
