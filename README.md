<!-- Nikita Visual Arts – nikitavisual.art -->
<p align="center">
  <img src="assets/brand/logo-horizontal.png" alt="Nikita Visual Arts" width="280"><br>
  <strong>Nikita Visual Arts – nikitavisual.art</strong>
</p>

# Q-SYS plugins

Q-SYS Designer plugins by Nikita Visual Arts.

| Plugin | File | Version |
|---|---|---|
| Mic Mixer | `plugins/NikitaMicMixer.qplug` | 2.0.0 |
| RGBW Fixture Selector | `plugins/NikitaRGBWSelector.qplug` | 1.0.0 |
| NEC NP-PA04UL-B Projector | `plugins/NikitaNECProjector.qplug` | 1.1.0 |
| Apple TV IP Control | `plugins/NikitaAppleTV.qplug` | 1.0.0 |

## Mic Mixer

A multi-mic console block for Q-SYS: any number of mics (1 to 16), optional
stereo line inputs, a linked stereo MAIN bus and up to 8 mono monitor mixes.
Every mic has gain, pan, mute, solo, a high-pass filter, a reverb send and a
send knob per monitor. The shared reverb returns on every output through its
own FX RTN knob, and a master limiter protects L/R.

### Install

1. Copy `plugins/NikitaMicMixer.qplug` to your Q-SYS plugin folder
   (`%USERPROFILE%\Documents\QSC\Q-Sys Designer\Plugins` on Windows).
2. Restart Q-SYS Designer and drag **Nikita Visual Arts → Mic Mixer** into
   the schematic.
3. Set *Mic Count*, *Stereo Input Count* and *Monitor Count* in the
   properties, then wire the audio pins.

### Using the effects

| Effect | Where | How |
|---|---|---|
| Reverb | Setup page **ON**, **DECAY**, **PRE-DELAY** | Turn **ON**, raise the **VERB** knob on a mic, and keep the **FX RTN** knob on an output above the floor (it defaults to 0 dB). |
| High-pass filter | Setup page **HPF** per mic, **CUTOFF** | Press **HPF** on a mic. The cutoff is shared by all mics. Leave **SOURCE** on *Auto*. |
| Limiter | Setup page **ON**, **THRESHOLD** | Acts on L/R only. Monitors are never limited. |

The **EFFECT ENGINES** box on the Setup page shows which embedded engines
loaded on your Q-SYS version. The same text is printed to the debug output
on every start, together with the plugin version.

### What changed in 2.0.0

- Control defaults now use the plugin framework's `DefaultValue` key. Older
  builds used a key Q-SYS ignores, so every knob started at its minimum: the
  main fader at -100 dB, all pans hard left, reverb returns off, reverb decay
  at 0.2 s and the limiter threshold at -24 dB. Designs built with an older
  build are fixed once at start-up: knobs still sitting on that old floor are
  lifted to sensible values, and a hidden marker prevents it from running again.
- Reverb: one engine (the Q-SYS Reverb Effect) instead of three guesses, the
  real control names tried first, and both reverb outputs returned to every
  bus so a mono or stereo engine both reach L and R. The SIZE knob, which the
  engine has no control for, is replaced by PRE-DELAY.
- HPF: the embedded crossover is 2-way by default, so the old "band 3" path
  never existed. The filtered signal is now taken from whichever output
  carries the high band: the low band is muted inside the crossover and all
  its outputs are summed, so the result is correct whatever the pin order. A
  dedicated High-Pass Filter block is declared as well and is preferred when
  the Q-SYS version provides it. **SOURCE** on the Setup page lets you force a
  specific output if Auto ever sounds wrong.
- Layout: buttons declare their style explicitly, panel strokes use the
  correct key, and the header shows the brand name and website.

### Not verified on hardware

This release was checked with a Lua syntax check and an offline mock of the
plugin host (all design-time functions, wiring consistency, and the runtime
logic for every effect, with and without each engine present). It was not
loaded in Q-SYS Designer or run on a Core. In particular these points depend
on the Q-SYS build and should be confirmed in the EFFECT ENGINES box and by
ear:

- the Type string of the dedicated High-Pass Filter block;
- the output-pin names of the embedded crossover;
- the exact Lua control names of the reverb's pre-delay and bypass.

If an engine shows **NOT AVAILABLE**, enable the *Debug* property and send
the debug output together with the Q-SYS Designer version.

## RGBW Fixture Selector

One master Red / Green / Blue / White colour and any number of fixtures
(1 to 64). Every fixture you select follows the master colour; deselected
fixtures ignore it. Each fixture has its own Red, Green, Blue and White
output pins, ready to wire to your lighting or DMX blocks.

### Install

1. Copy `plugins/NikitaRGBWSelector.qplug` to your Q-SYS plugin folder.
2. Restart Q-SYS Designer and drag **Nikita Visual Arts → RGBW Fixture
   Selector** into the schematic.
3. Set the properties, then wire the pins.

### Properties

| Property | Choices | What it does |
|---|---|---|
| Fixture Count | 1 to 64 (default 8) | Number of fixtures, select buttons and output pin groups. |
| Value Range | 0-255 (DMX), 0-100 % | Scale of the master faders and the fixture outputs. |
| Deselected Fixtures | Hold last colour, Go to black | What a fixture does when it is not selected. |

### Pins

| Direction | Pins |
|---|---|
| Input | `Red`, `Green`, `Blue`, `White`, `Select 1` … `Select N` |
| Output | `Fixture 1 Red`, `Fixture 1 Green`, `Fixture 1 Blue`, `Fixture 1 White`, … up to `Fixture N White` |
| Optional input (enable in the control pins list) | `SelectAll`, `SelectNone`, `Preset 1` … `Preset 8` |

With a single fixture the select pin is named `Select`.

### How it behaves

- Moving a master fader updates every selected fixture at once.
- Selecting a fixture makes it take the current master colour straight away.
- Deselecting a fixture keeps its last colour (or sends it to 0 with
  *Go to black*), and later master changes no longer reach it.
- **QUICK COLOURS** set the master faders to Red, Amber, Green, Cyan, Blue,
  Magenta, White or Off. **SELECT ALL** / **SELECT NONE** act on every fixture.
- The bar above the master faders and on each fixture card previews the
  colour (white is shown added to R, G and B). The outputs always carry the
  raw R, G, B, W values.

Q-SYS plugins have no colour-wheel control, so the colour picker is the four
master faders plus the quick colour buttons.

### Not verified on hardware

Checked with an offline mock of the plugin host (all design-time functions
for 1 to 64 fixtures in both ranges, every control placed on the page, pin
counts, and the runtime select / hold / black / preset logic). It was not
loaded in Q-SYS Designer or run on a Core. Points to confirm there:

- the colour preview bars depend on the runtime `.Color` property of LEDs;
  on a Q-SYS version without it they only show on/off;
- the LED style may draw a rounded or circular shape instead of a bar;
- the fixture output faders are set read-only on the page; their pins are
  outputs and are driven only by the plugin.

## Repository layout

```
plugins/NikitaMicMixer.qplug       Mic Mixer plugin
plugins/NikitaRGBWSelector.qplug   RGBW Fixture Selector plugin
plugins/NikitaAppleTV.qplug        Apple TV IP Control plugin (built file)
src/appletv/                       Apple TV plugin source (modules + layout + runtime)
tools/build_appletv.py             builds plugins/NikitaAppleTV.qplug from src/appletv
tests/appletv/                     Apple TV tests (crypto vectors, Q-SYS mock, fake Apple TV)
assets/brand/                      logo files used by the plugin and this README
```

---
Nikita Visual Arts – nikitavisual.art

## NEC NP-PA04UL-B Projector

Network control of an NEC NP-PA04UL-B projector: power on and off, shutter,
picture mute, zoom, focus and lens shift, with live feedback. When the
projector cannot be reached, the panel says so and asks the user to check
that it is plugged in to power and to the network.

### Install

1. Copy `plugins/NikitaNECProjector.qplug` to your Q-SYS plugin folder.
2. Restart Q-SYS Designer and drag **Nikita Visual Arts → NEC NP-PA04UL-B
   Projector** into the schematic.
3. Enter the projector's IP address in the **IP ADDRESS** box and keep
   **CONNECT** on.

### Projector setup

- Give the projector a fixed IP address (or a DHCP reservation).
- Set **Standby Mode** to **Network Standby** (the name depends on the
  firmware). In the deepest power-saving standby the projector's network
  port is switched off: it cannot be turned on over the network and the
  plugin will show it as *not reachable*.
- The plugin sends commands on TCP port **7142** (NEC control port) and
  reads power, picture mute and errors over **PJLink** (TCP 4352). PJLink
  is on by default on NEC projectors. If a PJLink password is set in the
  projector, enter the same password in the *PJLink Password* property.

### Panel

| Section | Controls |
|---|---|
| Connection | IP address, CONNECT, status, ONLINE LED, user message |
| Power | ON, OFF buttons, LEDs for On / Off / Warm-up / Cool-down / Error, power and error text, SHUTTER, PICTURE MUTE |
| Lens | ZOOM − / +, FOCUS − / +, lens-shift pad ▲ ▼ ◀ ▶, STOP |

Lens buttons are hold-to-move: the lens moves while the button is pressed
and stops when it is released. **STOP** stops every lens motor.

### Properties

| Property | Default | What it does |
|---|---|---|
| Port | 7142 | NEC control port (commands, and the fallback feedback). |
| Power Feedback | PJLink + NEC (recommended) | Where power, picture-mute and error feedback come from. *NEC only* reads the NEC status reply instead. |
| PJLink Port | 4352 | PJLink port. |
| PJLink Password | empty | The projector's PJLink password, if one is set. |
| Poll Interval (s) | 2 | How often the projector state is read. |
| Offline After (s) | 8 | Time without an answer before the projector is shown as not reachable. |
| Message Language | English | Language of the user message and power text (English or Hebrew). |
| Invert Horizontal Shift / Invert Vertical Shift | off | Swap the shift directions, for ceiling mounting or rear projection. |
| Debug | off | Prints every command and reply to the debug output. |

### Pins

| Direction | Pins |
|---|---|
| Input | `PowerOn`, `PowerOff` |
| Input / output | `Shutter`, `PictureMute` |
| Output | `Online`, `Message`, `PowerState`, `OffState` |
| Optional (enable in the control pins list) | `IPAddress`, `Connect`, `Status`, `PowerToggle`, `WarmingUp`, `CoolingDown`, `PowerText`, `ShutterClose`, `ShutterOpen`, `Error`, `ErrorText`, `FeedbackSource`, `ZoomPlus`, `ZoomMinus`, `FocusPlus`, `FocusMinus`, `ShiftUp`, `ShiftDown`, `ShiftLeft`, `ShiftRight`, `LensStop` |

### Offline detection

The projector is shown as **online** while it answers status requests.
If the TCP connection fails, or the projector stops answering for longer
than *Offline After*, the **Status** turns red, **ONLINE** goes off and the
message reads *"Projector not reachable – check it is plugged in to power
and network"* (or the Hebrew text). Wire the `Online` or `Message` pin to a
UCI to show this to the user.

### Power feedback

The **FEEDBACK** line at the bottom of the panel shows where the state
comes from: *PJLink* when PJLink answers, otherwise *NEC status*. With
PJLink the power text reads Off (standby), Warming up, On or Cooling down,
and the matching LED lights. If PJLink stops answering, the plugin falls
back to the NEC status reply.

The raw NEC status bytes are printed to the debug output whenever they
change (`NEC running status: …`). If the state is still wrong, send those
lines, taken once with the projector on and once off.

### What changed in 1.1.0

- Power feedback is read over PJLink, a standard protocol, because the
  power byte in the NEC status reply is not in the same place on every
  NEC model. In 1.0.0 this caused the power state to stay on *Unknown*.
- New **OFF** LED and `OffState` pin; the power text shows *Off (standby)*.
- NEC replies are matched by their command byte, so a late reply can no
  longer be taken for the answer to another command.
- Picture mute and errors are read over PJLink (AVMT and ERST).
- Picture mute and shutter feedback reset when the projector turns off.

### Not verified on hardware

Version 1.0.0 was loaded on a Core and connected to the projector; its power
feedback stayed on *Unknown*, which 1.1.0 fixes. Version 1.1.0 itself was
checked with a Lua 5.3 syntax check and an offline mock of
the plugin host and the projector (NEC and PJLink, including PJLink
password authentication, checked against a reference MD5). It has not yet
been run on the projector. To confirm on site:

- that PJLink is enabled on the projector (Network settings);
- the NEC status-byte layout, only if PJLink is not used;
- which way "+" moves zoom and focus, and which way shift goes on your
  mounting (use the invert properties if needed);
- the shutter state is taken from the projector's answer to the shutter
  command; it is not read back by polling, so a shutter changed from the
  projector's own remote is not shown.

If something does not behave as expected, turn on the *Debug* property and
send the debug output together with the Q-SYS Designer version.

## Apple TV IP Control

Controls an Apple TV over the network straight from the Q-SYS Core: no
bridge computer, no proxy, no cloud. Pairing (the 4-digit PIN shown on the
TV) and the encrypted session run inside the plugin, in plain Lua.

<p align="center">
  <img src="assets/appletv-layout-preview.png" alt="Apple TV IP Control – Remote and Setup pages" width="520"><br>
  <em>Approximate preview drawn from the plugin's layout tables – not a Q-SYS Designer screenshot.</em>
</p>

### Requirements

- Apple TV HD or Apple TV 4K, tvOS 15 or later, on the same network as the Core.
- Q-SYS Designer / Core firmware 9.0 or later.
- A fixed IP address (or DHCP reservation) for the Apple TV is recommended.

### Install and pair

1. Copy `plugins/NikitaAppleTV.qplug` to your Q-SYS plugin folder and
   restart Q-SYS Designer. Drag **Nikita Visual Arts → Apple TV IP
   Control** into the schematic, save to the Core and run.
2. On the **Setup** page enter the Apple TV **IP address**. The **PORT**
   is normally 49153. Apple can change it, so if CONNECT does not work, press
   **DISCOVER** (see below) or check the port with a network scanner.
3. Press **PAIR**. The TV shows a 4-digit PIN. Type it on the keypad (or
   in the PIN box) and press **OK**. Checking the PIN takes a few seconds,
   because the pairing maths runs on the Core in small steps.
4. The plugin connects and fills the app buttons. From now on it
   reconnects by itself, also after a Core restart, without a PIN.

**FORGET PAIRING** removes the pairing from the Core. To remove it from the
Apple TV too: *Settings → Remotes and Devices → Remote App and Devices*.
If the pairing is removed on the Apple TV, the status shows *the Apple TV
no longer accepts this pairing* – press **PAIR** to pair again.

### Pages

| Page | Contents |
|---|---|
| Remote | D-pad and OK, BACK, TV/HOME, play/pause, VOL ±, SIRI, CH ±, GUIDE, CONTROL CENTER, SCREENSAVER, PAGE ▲; power ON / ON-OFF / OFF with state; PREV, −10 s, PLAY, PAUSE, +10 s, NEXT; volume level; 24 app buttons, app drop-down, deep link box |
| Setup | IP address, port, CONNECT, DISCOVER and device list, status, device name, PAIR, FORGET PAIRING, PIN box and keypad, user message |

Remote keys are momentary: press sends *key down*, release sends *key up*,
so a long press works like holding the key on the Siri remote.

### Pins

Every control can be wired: open the control pins list of the block and
enable the pins you need. Names:

| Group | Pins |
|---|---|
| Keys (momentary) | `Up`, `Down`, `Left`, `Right`, `Select`, `Menu`, `Home`, `PlayPause`, `VolumeUp`, `VolumeDown`, `Siri`, `Screensaver`, `ChannelUp`, `ChannelDown`, `Guide`, `PageUp`, `PageDown` |
| Power | `PowerOn`, `PowerOff`, `PowerToggle` (in); `PowerState`, `PowerText` (out) |
| Playback | `Play`, `Pause`, `Next`, `Previous`, `SkipForward`, `SkipBack` |
| Volume | `VolumeLevel` (in/out, 0–100 %), `VolumeAvailable` (out) |
| Apps | `AppButton1` … `AppButton24` (in), `AppName1` … `AppName24` (out), `AppList`, `RefreshApps`, `LaunchURL` |
| Pairing | `Pair`, `Unpair`, `PIN`, `PinKey0` … `PinKey9`, `PinBack`, `PinEnter`, `WaitingForPin` |
| Connection | `IPAddress`, `Port`, `Connect`, `Discover`, `Devices`, `Status`, `Connected`, `Paired`, `DeviceName`, `Message` |

For a touch-panel PIN entry, place `PinKey0`…`PinKey9`, `PinBack`,
`PinEnter`, `PIN` and `WaitingForPin` on the UCI. After 4 digits the PIN is
sent automatically.

### Properties

| Property | Default | What it does |
|---|---|---|
| Default Port | 49153 | Port used when the PORT box is empty or invalid. |
| Remote Name | Q-SYS | Name the Apple TV shows for this remote. |
| Skip Seconds | 10 | Step of −/+ skip. |
| Health Check (s) | 20 | How often the plugin checks that the Apple TV still answers. |
| Reconnect Delay (s) | 5 | First reconnect delay; it grows up to 60 s while the TV is away. |
| CPU Slice (ms) | 30 | Longest single step of pairing maths. Lower it if the Core logs "Max execution limits exceeded". |
| Debug | off | Prints the connection steps and every request to the debug output. |

### Discovery

**DISCOVER** uses QSC's `mdnsclient` Lua module (Q-SYS Library → install
it in the design under *Design Resources*). Without the module the plugin
says so, and you enter the IP address and port by hand. QSC notes that
`mdnsclient` shares one port-5353 socket per design, so it can conflict
with another script that opens UDP port 5353.

### Where the pairing is kept

- In the plugin's embedded *SecretStorage* component (QSC's documented way
  for a plugin to keep secrets in the design state), and
- in `media/NikitaAppleTV/pairing-<ip>.dat` on the Core, encrypted with a key
  derived from that Core's own ID, so the file is useless on another Core.
  This copy is what restores the pairing after the design is deployed again
  from Designer. It is found by the IP address, so **enter the Apple TV's
  IP address in the design in Designer** (not only at run time).

When the IP address changes, the pairing moves to the new address and the
old file is deleted. FORGET PAIRING deletes both copies.

### How it works

The plugin speaks Apple's *Companion Link* protocol (the protocol of the
iPhone's remote). Everything runs in plain Lua 5.3 inside the plugin:

| Part | Implementation |
|---|---|
| Pair-setup | SRP-6a, 3072-bit group, SHA-512 (user `Pair-Setup`, PIN as password) |
| Long-term keys / signatures | Ed25519 |
| Session key exchange | X25519 |
| Key derivation | HKDF-SHA512 |
| Encryption | ChaCha20-Poly1305, separate counters per direction |
| Messages | OPACK (Apple binary format) and TLV8 |

The heavy maths (SRP and the curve operations) runs in a coroutine and
yields every *CPU Slice* milliseconds, so the Core's other scripts keep
running while a PIN is checked. When the firmware offers a SHA-512 that
returns raw bytes it is used, and the Core's random generator is mixed into
every key.

Protocol reference: the open-source pyatv project's protocol notes and
source (`pyatv/protocols/companion`, `pyatv/auth`). The curve arithmetic
follows the public-domain TweetNaCl layout. The code of the commercial
plugin named in the brief was neither available nor used.

### Tests

`tests/appletv/` holds the checks run before release:

- Crypto against the RFC test vectors (SHA-512, HMAC, HKDF, ChaCha20-Poly1305
  RFC 8439, X25519 RFC 7748, Ed25519 RFC 8032) and against random vectors
  from Python's `cryptography` library.
- 3072-bit arithmetic and the SRP client against `srptools` 1.0.1 (the SRP
  library pyatv pins), and OPACK / TLV8 byte for byte against pyatv.
- **End to end over TCP** against the fake Apple TV from pyatv's test suite,
  made stricter here: like a real Apple TV it checks the plugin's Ed25519
  signatures when pairing and on every connection, and refuses a remote it
  did not pair with. Checked: PIN pairing with a PIN that starts with zeros
  (`0042`), wrong-PIN rejection, pair-verify, session start, keys, apps,
  skip, sleep/wake, pushed power events, volume, and that wrong or tampered
  keys are refused on both sides.
- **The built `.qplug` in a Q-SYS host mock** (Controls, Timer, TcpSocket,
  Crypto, embedded component, `media/` files):
  - layout checks: no control outside a page or overlapping another;
  - pairing through the keypad, then a wrong PIN;
  - pairing interrupted in the middle of the PIN check, then paired again;
  - reconnect after a restart without a PIN;
  - restore from the media file after a redeploy, and another Core unable to
    read that file;
  - unreachable device and recovery, and a change of IP address;
  - FORGET PAIRING: both copies deleted, and still unpaired after a restart;
  - corrupt data from the network: the session drops and comes back;
  - a Core without coroutines, without the `Crypto` library, with a
    `Crypto.Digest` that fails, or without secret storage.

  The mock test runs three times: with network data as it arrives, cut
  into 1–7 byte pieces, and with several messages arriving at once. It also
  times every callback the plugin runs. On a desktop PC with the default
  CPU Slice of 30 ms, the longest one during pairing and connecting was
  about 30–55 ms; while connected (keys, apps, power) it stayed under 1 ms.
  Without coroutines the work is not cut into steps: the PIN check is one
  step of about 1.2–1.4 s, and each connection one step of about 0.35–0.45 s.

Run them with
`PY=<python with pyatv's dependencies> PYATV=<pyatv source> sh tests/appletv/run_all.sh`
(see the comment at the top of the script). Rebuild the plugin after
editing `src/appletv/` with `python3 tools/build_appletv.py`.

### Not verified on hardware

Nothing here has been run on a real Core or against a real Apple TV yet.
The fake Apple TV follows the same protocol but is not Apple's code. Points
to confirm on site:

- **Speed on the Core.** On a desktop PC the PIN check (SRP) takes about
  1.4 s of CPU time, cut into 30 ms steps. A Core may be several times
  slower, so the PIN check may take several seconds there. This is
  unmeasured.
- **Coroutines on the Core – check this first.** The time-slicing needs
  Lua coroutines. Without them, the PIN check runs as one step of about
  1.2–1.4 s even on a desktop PC, which the Core may stop as too long. The
  Debug output says "Lua coroutines are not available" if that is the case.
- **Q-SYS details not confirmed in QSC's documentation:** whether `Crypto.Digest` returns raw bytes (the plugin checks
  and falls back to its own SHA-512), runtime access to the embedded
  *SecretStorage* component, that `media/` files survive a redeploy, and
  the `mdnsclient` result fields used by DISCOVER.
- **Apple TV behaviour:**
  - the real device's answer to every message;
  - power feedback on recent tvOS versions;
  - whether PLAY / PAUSE / NEXT / skip act in every app;
  - what CH +/−, GUIDE and CONTROL CENTER do on each tvOS version and in
    each app. CONTROL CENTER sends the protocol's *Page Down* key, which
    pyatv also uses to open Control Center. PAGE ▲ sends *Page Up*: pyatv
    does not use that key anywhere, so what it does is unknown;
  - that the volume level appears only when the Apple TV controls the
    volume (HDMI-CEC or IR).
- **Protocol changes.** Apple does not publish this protocol and may change
  it in any tvOS release.

Turn on *Debug* and send the debug output together with the Q-SYS version
and tvOS version if something does not work.
