<!-- Nikita Visual Arts – nikitavisual.art -->
<p align="center">
  <img src="assets/brand/logo-horizontal.png" alt="Nikita Visual Arts" width="280"><br>
  <strong>Nikita Visual Arts – nikitavisual.art</strong>
</p>

# TimelineCue

An audio timeline and cue controller for **Resolume Arena / Avenue**. Load a
song, place colored cue blocks on layer lanes against the waveform, press Play,
and Resolume follows the music. No DAW, no LTC hardware.

TimelineCue is its own playback master. It plays the audio file itself and, at
each cue block, sends an HTTP request to **Resolume's REST API**
(`http://{host}:{port}/api/v1/...`). It runs next to Resolume, on the same
computer or on another computer on the show network.

```text
[TimelineCue: audio playback + cue timeline]
        |  HTTP requests to Resolume's REST API (LAN or localhost)
        |  e.g. POST http://127.0.0.1:8080/api/v1/composition/layers/2/clips/5/connect
        v
[Resolume Arena/Avenue: Webserver & REST API enabled]
```

Version 0.1.0 (MVP). Author: Nikita Visual Arts – nikitavisual.art

---

## Contents

1. [Run it on Windows](#1-run-it-on-windows)
2. [Build the Windows app](#2-build-the-windows-app)
3. [Set up Resolume](#3-set-up-resolume)
4. [Using TimelineCue](#4-using-timelinecue)
5. [What gets sent to Resolume](#5-what-gets-sent-to-resolume)
6. [Layer numbering](#6-layer-numbering)
7. [Timing and the latency offset](#7-timing-and-the-latency-offset)
8. [Testing without Resolume (mock server)](#8-testing-without-resolume-mock-server)
9. [Automated tests](#9-automated-tests)
10. [Project files](#10-project-files)
11. [Known limitations](#11-known-limitations)
12. [Source layout](#12-source-layout)

---

## 1. Run it on Windows

You need **Node.js 22 LTS** (or newer) from <https://nodejs.org>. Then, in
PowerShell or Command Prompt:

```powershell
cd path\to\qsys\timelinecue
npm install
npm run dev
```

`npm install` downloads the packages and the Electron runtime (over 100 MB the
first time). `npm run dev` starts the app with live reload: changes to the
interface show up at once, and the app restarts when the main-process code
changes.

To run the built app without the dev server:

```powershell
npm run build
npm start
```

## 2. Build the Windows app

```powershell
npm run dist:win
```

This writes two files to `release\`:

| File | What it is |
| --- | --- |
| `TimelineCue-Setup-0.1.0.exe` | Installer (choose the folder, creates a Start menu shortcut) |
| `TimelineCue-Portable-0.1.0.exe` | Single exe, runs without installing |

`npm run dist:dir` builds an unpacked folder (`release\win-unpacked\TimelineCue.exe`)
for a quick check.

The exe is not code-signed, so Windows SmartScreen shows "Windows protected your
PC" the first time. Click **More info → Run anyway**. Signing needs a code
signing certificate; add it to the `build.win` section of `package.json` when you
have one.

The app and installer carry "Nikita Visual Arts – nikitavisual.art" as company,
author and copyright.

## 3. Set up Resolume

1. In Resolume: **Preferences → Webserver**.
2. Turn on **Enable Webserver & REST API**.
3. Note the **port**. The default is **8080**.
4. **Same computer:** in TimelineCue keep host `127.0.0.1` and the port.
5. **Another computer:** Resolume's webserver must listen on its network
   address, not only on 127.0.0.1. Set that in the same Webserver preferences,
   then enter Resolume's IP address (for example `192.168.1.20`) as host in
   TimelineCue. Allow Resolume through the Windows firewall on that port
   (Windows usually asks the first time).
6. In TimelineCue open the **Resolume** tab on the right and press
   **Test connection**. It sends `GET /api/v1/product` (read-only) and shows the
   product name/version Resolume returns and the round-trip time.

Resolume's REST reference: <https://resolume.com/docs/restapi/>.
Webserver setup article: <https://resolume.com/article/132>.

## 4. Using TimelineCue

### Screen

| Area | What it does |
| --- | --- |
| Header | Logo, project name (click to rename), **Unsaved** marker, connection dot, **OUTPUT ACTIVE / OUTPUT MUTED** switch, Monitor, Resolume settings |
| Transport | Time `HH:MM:SS.mmm` and remaining time, previous song, Play/Pause, Stop, next song, add song, Loop, Volume, Zoom, Fit, Follow, **PANIC** |
| Song tabs | One tab per song: number, name, cue count, × to remove. Double-click to rename, drag to reorder. ⚠ marks a song whose audio file is missing |
| Audio row | **Browse Audio**, **Replace Audio** (keeps the cues, also used to relink a missing file), **Remove Audio** (keeps the cues) |
| Timeline | Ruler, waveform, Layer 1…N lanes, cue blocks, playhead |
| Right panel | **Cue** inspector, or **Resolume** settings |
| Monitor (Ctrl+L) | Every request sent: time, kind, cue, method and path, body, HTTP status, round-trip time, and how late it left. Failed rows are red |
| Status bar | Audio file, sample rate, duration, REST target, connection state, last cue fired with its timing, transport state, version |

### Working with cues

- **Create:** double-click an empty spot on a lane. The new cue is 2 s long and
  triggers the next free clip number on that layer.
- **Move:** drag the block, also up/down to another lane.
- **Trim:** drag the left or right edge.
- **Snapping:** to the playhead, to other cue edges and to a 0.1 s grid. Hold
  **Alt** while dragging to turn snapping off.
- **Edit numerically:** select the cue; the inspector accepts `MM:SS.mmm`,
  `HH:MM:SS.mmm` or plain seconds for start, duration and end.
- **Overlaps** on one lane are allowed and shown with a red edge.
- **Disabled** cues are dimmed and hatched and never fire.

### Cue actions

| Action | Start of block | End of block (default) |
| --- | --- | --- |
| Trigger clip | Connects clip # on the cue's layer | Clear layer |
| Trigger column | Connects column # | Nothing |
| Clear layer | Clears the cue's layer | Nothing |
| Custom request | Any `POST` or `PUT` path under `/api/v1`, optional JSON body | Nothing |

"At end" can be **Nothing**, **Clear layer**, or (clip/column only) **Release**:
the start sends `true` (press) and the end sends `false` (release). Use Release
for clips set to piano/hold mode in Resolume.

If a later clip/column cue on the same lane has already started when a block
ends, that block's **Clear layer** is skipped, so back-to-back cues do not
clear each other.

### Keyboard

| Key | Action |
| --- | --- |
| Space | Play / Pause |
| Home | Go to start |
| Esc | Panic (when not typing; while typing it leaves the field) |
| Ctrl+. | Panic (always) |
| Delete | Delete selected cue |
| Ctrl+D | Duplicate selected cue (placed right after it) |
| Ctrl+C / Ctrl+V | Copy / paste cue (pasted at the playhead) |
| ← / → | Nudge selected cue 10 ms (Shift: 100 ms) |
| ↑ / ↓ | Move selected cue one lane up / down |
| Ctrl+Z / Ctrl+Y | Undo / Redo (Ctrl+Shift+Z also redoes) |
| Ctrl+mouse wheel | Zoom around the mouse pointer |
| Mouse wheel / Shift+wheel | Scroll the timeline |
| Ctrl+0 | Fit song |
| F | Follow playhead on/off |
| Ctrl+L | Output monitor |
| Ctrl+, | Resolume settings |
| Ctrl+N / O / S / Shift+S | New / Open / Save / Save As |

### Show-safety rules

- **Output switch:** OUTPUT MUTED stops all cue requests at once; the audio
  keeps playing. A red bar shows while muted. Undo never changes this switch.
- **Panic** always sends, even when output is muted: `POST /composition/disconnect-all`.
  If that fails it clears each configured layer instead.
- **Seeking** never fires the cues you jump over. Cues that are mid-block at
  the new position are re-triggered (one per lane, clip and column cues), when
  **Re-trigger active cues on seek** is on (default). A seek while paused is
  applied when you press Play.
- **Pause** sends nothing, except that held (Release) cues are released so
  nothing stays pressed. They are pressed again on resume if still active.
- **Stop** returns to 0, re-arms all cues and releases held cues. Optional:
  **Clear all on Stop** (off by default).
- **Editing never sends anything.** Only the playback scheduler, Test
  connection and Panic send requests.
- **No retries.** A failed request is logged and shown, never repeated (a late
  repeat would fire a clip at the wrong moment). Timeout is 1000 ms.
- If Resolume cannot be reached, a red bar appears and playback continues.
- If the audio device stops or changes during playback, a warning bar appears.

### Songs

Each song has its own audio file and cues. Switching songs stops playback.
**Auto-advance** (Resolume tab, off by default) starts the next song when one
ends. Decoded audio for the last 3 songs is kept in memory, so switching back
is instant.

## 5. What gets sent to Resolume

Base URL: `http://{host}:{port}/api/v1`. Indexes are 1-based.

| Purpose | Request | Body |
| --- | --- | --- |
| Test connection | `GET /product` | none |
| Trigger clip | `POST /composition/layers/{layer}/clips/{clip}/connect` | none (a click); `true` / `false` for Release cues |
| Trigger column | `POST /composition/columns/{column}/connect` | same as clip |
| Clear layer | `POST /composition/layers/{layer}/clear` | none |
| Panic | `POST /composition/disconnect-all` | none |
| Panic fallback | `POST /composition/layers/{n}/clear` for every layer | none |
| Custom | `POST` or `PUT` to the path you enter, e.g. `PUT /parameter/by-id/{id}` | your JSON |

TimelineCue **never** sends `DELETE`, `/composition/layers/{n}/clearclips`
(that removes clips from the layer), `/composition/new` or
`/composition/open`. The custom-request editor refuses them, and the sender
blocks them again right before sending.

These endpoints were taken from the build specification, which lists them as
checked against Resolume's REST reference on 2026-12-19. I could not open the
reference from the build machine, so they have not been re-checked against a
running Resolume. See [Known limitations](#11-known-limitations).

## 6. Layer numbering

Resolume's REST API counts layers by their position in the composition. In
Resolume's own window, Layer 1 is the **bottom** row. TimelineCue's lane
"Layer 1" sends layer index 1.

**Not yet verified on a real Resolume.** To check on your system:

1. Put a different clip in the first column of layers 1 and 2 in Resolume.
2. In TimelineCue create a cue on lane **Layer 1** with clip # 1, and press Play.
3. Watch which Resolume row starts playing.

If the row you expected did not react, turn on **Reverse layer order**
(Resolume tab). Lane *i* then sends layer *layerCount − i + 1*, and each lane
label shows the Resolume layer it targets. Set the lane count to match the
number of layers in your composition.

## 7. Timing and the latency offset

**How timing works.** The song position always comes from the Web Audio clock,
at the moment the sound leaves the audio output
(`AudioContext.getOutputTimestamp`), so cues line up with what is heard rather
than with what is queued. A scheduler checks every 10 ms which cue starts and
ends fall in the next 100 ms and times each one individually. The request is
sent from the main process over a keep-alive HTTP connection pool, which is
pre-warmed on Play so the first cue does not pay for a new TCP connection.
Requests on the same lane are sent in order (a block end never overtakes the
next block start); different lanes go out in parallel. If a request on a lane
hangs for more than 150 ms, the next one on that lane is released anyway, and
the monitor marks it with ⚠.

**Latency offset** (Resolume tab): a positive value sends every request that
many milliseconds earlier. The Resolume tab shows the median round-trip time of
the last 50 requests to help set it. A rough start value is half the median
round trip plus Resolume's own reaction time; check by eye.

**Measured on the build machine** (Linux container, app and mock server on the
same machine, localhost, end-to-end test `npm run test:timing`, 2026-12-19):

| Measure | Result |
| --- | --- |
| Cue requests checked per run | 15 (starts, clears, hold press/release, column, custom PUT) |
| Arrival vs. scheduled time, final run | +1.4 ms to +3.3 ms (mean +2.0 ms) |
| Arrival vs. scheduled time, all runs during development | worst case +8.7 ms; never outside the ±15 ms target |
| HTTP round trip (median) | 1.7 ms |
| Scheduler lateness (median), final run | 0 ms |

"Scheduled time" here is the app's own audio-clock estimate of when that point
of the song is heard. The container has no sound card, so the acoustic sync
(sound from real speakers vs. picture in Resolume) could not be measured. LAN
timings and timings against a real Resolume have not been measured yet. Run
`npm run test:timing` on the show computer to get numbers for your system, and
record your LAN results here.

## 8. Testing without Resolume (mock server)

```powershell
npm run mock
```

starts `tools/mock-resolume-server.js` on `http://127.0.0.1:8080/api/v1`. It
answers `GET /product`, answers the endpoints above with 204 (404 for indexes
outside an 8-layer × 16-column grid), and prints every request with a
high-resolution receive time. Options:

```powershell
node tools/mock-resolume-server.js --port 8080 --host 127.0.0.1 --layers 8 --columns 16 --log requests.jsonl --delay 0
```

`--delay` makes every answer that many ms late (to try the latency offset);
`--log` writes one JSON line per request. Point TimelineCue at the mock server
(host `127.0.0.1`, port `8080`) and open the Monitor to see each request.

## 9. Automated tests

```powershell
npm test              # unit tests (68): request building and never-send rules, scheduler,
                      # seek/pause/stop/hold rules, per-layer ordering, HTTP sender against
                      # the mock server, project files, time formatting/parsing
npm run typecheck     # TypeScript check
npm run build
npm run test:e2e      # starts the real app twice: cue timing against the mock server,
                      # then mouse/keyboard editing, save, reopen and the unsaved prompt
```

On Linux without a screen, prefix the end-to-end tests with `xvfb-run -a`.

## 10. Project files

Projects are saved as readable `.json`. If an audio file sits inside the project
folder, a relative path is stored as well and preferred when opening, so a show
folder can be moved to another computer. A recovery copy is written every 30 s
while there are unsaved changes; on the next start TimelineCue offers to
restore it. Missing audio never drops cues: the song tab shows ⚠ and Replace
Audio relinks the file.

```json
{
  "version": 1,
  "author": "Nikita Visual Arts – nikitavisual.art",
  "name": "My Show",
  "resolume": { "host": "127.0.0.1", "port": 8080, "enabled": true, "latencyOffsetMs": 0 },
  "layerCount": 4,
  "reverseLayerOrder": false,
  "playback": { "retriggerOnSeek": true, "clearAllOnStop": false, "autoAdvance": false },
  "activeSongIndex": 0,
  "songs": [
    {
      "id": "song-1",
      "name": "Intro",
      "audioPath": "C:/Shows/intro.mp3",
      "audioRelPath": null,
      "audioFileName": "intro.mp3",
      "durationSec": 61.277,
      "sampleRate": 44100,
      "cues": [
        {
          "id": "cue-1", "layer": 1, "startSec": 16.7, "durationSec": 4.0,
          "name": "Strobe", "color": "#f5c542",
          "action": { "type": "clip", "clip": 5 },
          "endBehavior": "clearLayer", "enabled": true
        }
      ]
    }
  ]
}
```

Audio formats: whatever Chromium's Web Audio can decode. Tested in the app:
WAV, MP3, FLAC, OGG (Vorbis), M4A (AAC) and Opus load. **AIFF does not decode**;
convert AIFF files to WAV first (the app says so when you load one).

## 11. Known limitations

- **Not tested on Windows yet.** The Windows app was built (unpacked) and its
  exe metadata checked, but it was run and tested on Linux only. The installer
  step needs Windows (or Wine) and was not run.
- **Not tested against a real Resolume.** All REST tests ran against the mock
  server. Endpoints, layer numbering and the `true`/`false` hold body need a
  check on a real Resolume (see sections 5 and 6).
- The app icon (`build/icon.png`) is the logo icon scaled up from 128 px to
  256 px, so it is slightly soft. A 512 px or larger original would give a
  sharper icon.
- macOS: the code is cross-platform, but on macOS Cmd+C/Cmd+V inside text
  fields may not work because the Edit menu uses app shortcuts. Untested.
- Single selection only (no multi-select).
- No LTC/MTC, OSC, WebSocket state feedback or by-id clip targeting yet (phase 2).
- `npm audit` reports advisories in the build tool chain (electron-builder's
  `tar`). They affect packaging on the developer machine, not the app.

## 12. Source layout

```text
electron/            main process: window, menu, dialogs, project files, HTTP sender
src/shared/          model, request builder + never-send rules, cue engine,
                     playback controller (scheduler), lane queue, project I/O
src/renderer/        React interface, Web Audio engine, waveform peaks, timeline canvas
tools/               mock Resolume REST server
tests/               unit tests; tests/e2e: end-to-end tests that drive the real app
scripts/             dev runner and build scripts
assets/brand/        Nikita Visual Arts logo files
build/icon.png       app icon
```

---

Nikita Visual Arts – nikitavisual.art
