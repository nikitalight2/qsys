// Nikita Visual Arts – nikitavisual.art
// End-to-end test: runs the built app against the mock Resolume server and
// checks cue timing (±15 ms on localhost), seek/pause/hold rules, output mute,
// Test connection, Panic and the behaviour when the server goes away.
//
// Run: npm run build && npm run test:timing   (on Linux without a display: xvfb-run -a npm run test:timing)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright-core';
import { writeClickWav } from './wav.mjs';

const require = createRequire(import.meta.url);
const { createMockServer } = require('../../tools/mock-resolume-server.js');
const electronPath = require('electron');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const outDir = path.join(root, 'tests', 'e2e', 'out');
fs.mkdirSync(outDir, { recursive: true });
const TOLERANCE_MS = 15;
const PORT = Number(process.env.MOCK_PORT ?? 18181);

let failures = 0;
function check(cond, msg) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) failures++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const wav = path.join(outDir, 'click-12s.wav');
writeClickWav(wav, 12);

let n = 0;
const cue = (layer, startSec, durationSec, action, endBehavior, extra = {}) => ({
  id: `cue-${++n}`, layer, startSec, durationSec, name: extra.name ?? `c${n}`, color: '#22c3a6', action, endBehavior, enabled: extra.enabled ?? true,
});
const cues = [
  cue(1, 1.0, 1.0, { type: 'clip', clip: 1 }, 'clearLayer', { name: 'A' }),
  cue(2, 1.5, 2.0, { type: 'clip', clip: 2 }, 'hold', { name: 'B-hold' }),
  cue(3, 2.25, 0.5, { type: 'column', column: 3 }, 'none', { name: 'C-col' }),
  cue(4, 2.75, 1.0, { type: 'customRequest', method: 'PUT', path: '/parameter/by-id/42', body: '{"value":0.5}' }, 'none', { name: 'D-custom' }),
  cue(1, 3.0, 1.0, { type: 'clip', clip: 3 }, 'clearLayer', { name: 'E' }),
  cue(2, 4.2, 0.5, { type: 'clip', clip: 4 }, 'clearLayer', { name: 'F' }),
  cue(3, 4.6, 0.5, { type: 'clip', clip: 5 }, 'clearLayer', { name: 'disabled', enabled: false }),
  cue(1, 5.0, 0.4, { type: 'clip', clip: 5 }, 'clearLayer', { name: 'G' }),
  cue(1, 5.5, 0.4, { type: 'clip', clip: 6 }, 'clearLayer', { name: 'H' }),
  cue(4, 6.0, 0.5, { type: 'clearLayer' }, 'none', { name: 'I-clear' }),
  cue(3, 7.5, 0.3, { type: 'clip', clip: 7 }, 'none', { name: 'skip-me' }),
  cue(1, 8.0, 1.0, { type: 'clip', clip: 8 }, 'clearLayer', { name: 'J' }),
  cue(2, 9.0, 0.5, { type: 'clip', clip: 9 }, 'none', { name: 'K' }),
];
const project = {
  version: 1, name: 'Timing test',
  resolume: { host: '127.0.0.1', port: PORT, enabled: true, latencyOffsetMs: 0 },
  layerCount: 4, reverseLayerOrder: false,
  playback: { retriggerOnSeek: true, clearAllOnStop: false, autoAdvance: false },
  activeSongIndex: 0,
  songs: [{ id: 'song-1', name: 'Clicks', audioPath: wav, audioFileName: 'click-12s.wav', durationSec: 12, sampleRate: 44100, cues }],
};

// Expected requests during the first pass (0 -> ~6.9 s), in song time.
const expectedPass = [
  [1.0, 'POST', '/api/v1/composition/layers/1/clips/1/connect', undefined],
  [1.5, 'POST', '/api/v1/composition/layers/2/clips/2/connect', 'true'],
  [2.0, 'POST', '/api/v1/composition/layers/1/clear', undefined],
  [2.25, 'POST', '/api/v1/composition/columns/3/connect', undefined],
  [2.75, 'PUT', '/api/v1/parameter/by-id/42', '{"value":0.5}'],
  [3.0, 'POST', '/api/v1/composition/layers/1/clips/3/connect', undefined],
  [3.5, 'POST', '/api/v1/composition/layers/2/clips/2/connect', 'false'],
  [4.0, 'POST', '/api/v1/composition/layers/1/clear', undefined],
  [4.2, 'POST', '/api/v1/composition/layers/2/clips/4/connect', undefined],
  [4.7, 'POST', '/api/v1/composition/layers/2/clear', undefined],
  [5.0, 'POST', '/api/v1/composition/layers/1/clips/5/connect', undefined],
  [5.4, 'POST', '/api/v1/composition/layers/1/clear', undefined],
  [5.5, 'POST', '/api/v1/composition/layers/1/clips/6/connect', undefined],
  [5.9, 'POST', '/api/v1/composition/layers/1/clear', undefined],
  [6.0, 'POST', '/api/v1/composition/layers/4/clear', undefined],
];

const mock = createMockServer({ quiet: true, layers: 8, columns: 16 });
await mock.listen(PORT, '127.0.0.1');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'timelinecue-e2e-'));
const app = await _electron.launch({
  executablePath: electronPath,
  args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
  cwd: root,
  env: { ...process.env, TIMELINECUE_AUTOMATION: '1', TIMELINECUE_USER_DATA: userData },
});
const page = await app.firstWindow();
page.on('pageerror', (e) => { console.log('PAGE ERROR', e.message); failures++; });
await page.waitForFunction(() => !!window.__timelinecue);
const tc = (fn, arg) => page.evaluate(fn, arg);

const results = { tolerance: TOLERANCE_MS, platform: `${process.platform} ${os.release()}`, date: new Date().toISOString() };
try {
  await tc((json) => window.__timelinecue.loadProjectJson(json), JSON.stringify(project));
  await page.waitForFunction(() => window.__timelinecue.state().audio === 'ready', null, { timeout: 15000 });
  check(true, 'project and audio loaded');

  // ---------- Phase A: play from 0, measure timing ----------
  const startIdx = mock.requests.length;
  await tc(() => window.__timelinecue.play());
  await sleep(300);
  const epochs = await tc((ts) => ts.map((t) => window.__timelinecue.epochAt(t)), expectedPass.map((e) => e[0]));
  await sleep(6900 - 300);
  await tc(() => window.__timelinecue.pause());
  const got = mock.requests.slice(startIdx).filter((r) => r.method !== 'GET');
  check(got.length === expectedPass.length, `pass A: ${got.length} requests received, ${expectedPass.length} expected`);
  const deltas = [];
  expectedPass.forEach(([t, method, p, body], i) => {
    const r = got[i];
    if (!r) { check(false, `missing request at ${t}s ${method} ${p}`); return; }
    const okReq = r.method === method && r.path === p && (r.body || undefined) === body;
    const d = r.recvEpochMs - epochs[i];
    deltas.push(d);
    check(okReq && Math.abs(d) <= TOLERANCE_MS, `t=${t.toFixed(2)}s ${method} ${p}${body ? ' ' + body : ''}  delta ${d >= 0 ? '+' : ''}${d.toFixed(2)} ms`);
  });
  if (deltas.length) {
    const s = [...deltas].sort((a, b) => a - b);
    results.passA = {
      count: deltas.length,
      minMs: +s[0].toFixed(2), maxMs: +s[s.length - 1].toFixed(2),
      meanMs: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(2),
      maxAbsMs: +Math.max(...s.map(Math.abs)).toFixed(2),
    };
    console.log('timing:', JSON.stringify(results.passA));
    const appLogs = await tc(() => window.__timelinecue.logs());
    const cueLogs = appLogs.filter((l) => l.kind === 'cue-start' || l.kind === 'cue-end');
    const dd = cueLogs.map((l) => l.dispatchDeltaMs ?? 0).sort((a, b) => a - b);
    const rtt = cueLogs.map((l) => l.rttMs ?? 0).sort((a, b) => a - b);
    results.passA.dispatchLatenessMedianMs = dd[Math.floor(dd.length / 2)];
    results.passA.rttMedianMs = rtt[Math.floor(rtt.length / 2)];
    console.log(`app-side: dispatch lateness median ${results.passA.dispatchLatenessMedianMs} ms, HTTP round trip median ${results.passA.rttMedianMs} ms`);
  }
  check(!got.some((r) => r.path.includes('clips/5/connect') && r.path.includes('layers/3')), 'disabled cue never fired');

  // ---------- Phase B: seek while paused skips cues; re-trigger active cue on play ----------
  let idx = mock.requests.length;
  await tc(() => window.__timelinecue.seek(8.5));
  await sleep(300);
  check(mock.requests.length === idx, 'seek while paused sends nothing');
  await tc(() => window.__timelinecue.play());
  await sleep(1000);
  await tc(() => window.__timelinecue.pause());
  let b = mock.requests.slice(idx).filter((r) => r.method !== 'GET').map((r) => `${r.path}${r.body ? ' ' + r.body : ''}`);
  // At 9.0 s J's clear (layer 1) and K's start (layer 2) share a moment: ends go first.
  check(JSON.stringify(b) === JSON.stringify(['/api/v1/composition/layers/1/clips/8/connect', '/api/v1/composition/layers/1/clear', '/api/v1/composition/layers/2/clips/9/connect']),
    `pause at 6.9, seek to 8.5, play: re-trigger J, then J's clear and K; skip-me (7.5) not sent — got ${JSON.stringify(b)}`);

  // ---------- Phase C: seek while playing does not fire skipped cues ----------
  await tc(() => window.__timelinecue.stop());
  idx = mock.requests.length;
  await tc(() => window.__timelinecue.play());
  await sleep(500);
  await tc(() => window.__timelinecue.seek(5.8));
  await sleep(500);
  await tc(() => window.__timelinecue.stop());
  b = mock.requests.slice(idx).filter((r) => r.method !== 'GET').map((r) => `${r.path}${r.body ? ' ' + r.body : ''}`);
  check(JSON.stringify(b) === JSON.stringify(['/api/v1/composition/layers/1/clips/6/connect', '/api/v1/composition/layers/1/clear', '/api/v1/composition/layers/4/clear']),
    `seek 0.5 → 5.8 while playing: only H (re-trigger), its clear and I — got ${JSON.stringify(b)}`);

  // ---------- Phase D: hold released on pause ----------
  idx = mock.requests.length;
  await tc(() => window.__timelinecue.seek(1.4));
  await tc(() => window.__timelinecue.play());
  await sleep(400);
  await tc(() => window.__timelinecue.pause());
  await sleep(100);
  b = mock.requests.slice(idx).filter((r) => r.method !== 'GET').map((r) => `${r.path}${r.body ? ' ' + r.body : ''}`);
  check(b.includes('/api/v1/composition/layers/2/clips/2/connect true') && b.at(-1) === '/api/v1/composition/layers/2/clips/2/connect false',
    `hold pressed then released on pause — got ${JSON.stringify(b)}`);
  await tc(() => window.__timelinecue.stop());

  // ---------- Phase E: output muted ----------
  await tc(() => window.__timelinecue.setOutput(false));
  idx = mock.requests.length;
  await tc(() => window.__timelinecue.play());
  await sleep(1300);
  await tc(() => window.__timelinecue.stop());
  b = mock.requests.slice(idx).filter((r) => r.method !== 'GET');
  check(b.length === 0, `output muted: no cue requests (got ${b.length})`);
  await tc(() => window.__timelinecue.setOutput(true));

  // ---------- Phase F: test connection and panic ----------
  const test = await tc(() => window.__timelinecue.test());
  check(test.ok && test.response?.name === 'Mock Resolume' && typeof test.rttMs === 'number', `test connection: ${test.response?.name} in ${test.rttMs} ms`);
  results.testRttMs = test.rttMs;
  idx = mock.requests.length;
  await tc(() => window.__timelinecue.panic());
  await sleep(100);
  check(mock.requests.slice(idx).some((r) => r.path === '/api/v1/composition/disconnect-all'), 'panic sends disconnect-all');

  // ---------- Phase F2: auto-advance to the next song ----------
  const wavShort = path.join(outDir, 'click-2s.wav');
  writeClickWav(wavShort, 2);
  const two = {
    ...project, name: 'Auto-advance', playback: { ...project.playback, autoAdvance: true },
    songs: [
      { id: 'a', name: 'One', audioPath: wavShort, cues: [] },
      { id: 'b', name: 'Two', audioPath: wavShort, cues: [cue(1, 0.3, 0.2, { type: 'clip', clip: 11 }, 'none', { name: 'next-song' })] },
    ],
  };
  await tc((json) => window.__timelinecue.loadProjectJson(json), JSON.stringify(two));
  await page.waitForFunction(() => window.__timelinecue.state().audio === 'ready', null, { timeout: 15000 });
  idx = mock.requests.length;
  await tc(() => window.__timelinecue.seek(1.5));
  await tc(() => window.__timelinecue.play());
  await sleep(1400);
  const adv = await tc(() => ({ i: window.__timelinecue.project().activeSongIndex, st: window.__timelinecue.state() }));
  check(adv.i === 1 && adv.st.state === 'playing', `auto-advance: song ${adv.i + 1} is ${adv.st.state}`);
  check(mock.requests.slice(idx).some((r) => r.path === '/api/v1/composition/layers/1/clips/11/connect'), 'auto-advance: cue in the next song fired');
  await tc(() => window.__timelinecue.stop());
  await tc((json) => window.__timelinecue.loadProjectJson(json), JSON.stringify(project));
  await page.waitForFunction(() => window.__timelinecue.state().audio === 'ready', null, { timeout: 15000 });

  // ---------- Phase G: server goes away ----------
  await mock.close();
  await tc(() => window.__timelinecue.seek(0.8));
  await tc(() => window.__timelinecue.play());
  await sleep(1500);
  const st = await tc(() => window.__timelinecue.state());
  const conn = await tc(() => window.__timelinecue.conn());
  check(st.state === 'playing' && st.position > 2.0, `playback continues without Resolume (position ${st.position.toFixed(2)} s)`);
  check(conn.state === 'down', `connection shown as down (${conn.text})`);
  const logs = await tc(() => window.__timelinecue.logs());
  check(logs.some((l) => !l.ok && /refused|reset/.test(l.error ?? '')), 'failed requests appear in the monitor');
  await page.screenshot({ path: path.join(outDir, 'e2e-server-down.png') });
  await tc(() => window.__timelinecue.stop());

  // ---------- never-send rules ----------
  const forbidden = mock.requests.filter((r) => r.method === 'DELETE' || /clearclips|\/composition\/(new|open)/i.test(r.path));
  check(forbidden.length === 0, 'no clearclips / DELETE / composition new/open received');
  results.totalRequests = mock.requests.length;
} catch (e) {
  console.log('ERROR', e);
  failures++;
} finally {
  await app.close();
  try { await mock.close(); } catch { /* already closed */ }
  fs.rmSync(userData, { recursive: true, force: true });
}

results.failures = failures;
fs.writeFileSync(path.join(outDir, 'timing-results.json'), JSON.stringify(results, null, 2));
console.log(failures === 0 ? '\nALL E2E CHECKS PASSED' : `\n${failures} E2E CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
