-- Nikita Visual Arts - nikitavisual.art
-- Offline tests for plugins/NikitaHisenseDisplay.qplug with a mock of the
-- Q-SYS plugin host and a simulated display.
-- Run from the repository root: lua5.3 tests/hisense_display_test.lua
local PLUGIN = "plugins/NikitaHisenseDisplay.qplug"
local passed, failures = 0, 0
local function check(ok, name, detail)
  if ok then passed = passed + 1 else failures = failures + 1; io.write("FAIL ", name, " ", tostring(detail or ""), "\n") end
end
local function eq(a, b, name) check(a == b, name, string.format("got [%s] expected [%s]", tostring(a), tostring(b))) end
local function hex(s) return (s:gsub(".", function(c) return string.format("%02X ", c:byte()) end)):sub(1, -2) end
local function bin(h) return (h:gsub("%s", ""):gsub("%x%x", function(x) return string.char(tonumber(x, 16)) end)) end

local function newEnv() return setmetatable({ print = function() end }, { __index = _G }) end
local function props(env, over)
  local p = { page_index = { Value = 1 } }
  for _, d in ipairs(env.GetProperties()) do p[d.Name] = { Value = d.Value } end
  for k, v in pairs(over or {}) do p[k] = { Value = v } end
  return env.RectifyProperties(p)
end
local design = newEnv(); assert(loadfile(PLUGIN, "t", design))()

-- ---------- Protocol functions ----------
local C = bin
eq(hex(design.BuildFrame(C"C1280000", 1, "")), "DD FF 00 06 C1 28 00 00 01 EE BB CC", "status frame")
eq(hex(design.BuildFrame(C"C1150000", 1, C"AAAA")), "DD FF 00 08 C1 15 00 00 01 AA AA DD BB CC", "power off frame")
local CAP = bin"AB AB 00 0C C1 28 00 00 01 64 00 00 00 00 00 80 CD CD"
local f, rest = design.ParseFrames(CAP:sub(1, 7)); eq(#f, 0, "split part 1")
f, rest = design.ParseFrames(rest .. CAP:sub(8)); eq(#f, 1, "split part 2"); eq(rest, "", "split remainder")
f = design.ParseFrames(CAP .. CAP); eq(#f, 2, "two replies together")
f = design.ParseFrames("\x01\xAB\x07" .. CAP); eq(#f, 1, "noise before a reply")
f = design.ParseFrames(CAP:sub(1, 15) .. "\x81\xCD\xCD" .. CAP); eq(#f, 1, "wrong checksum skipped")
local st = design.ParseStatus(design.ParseFrames(CAP)[1].data)
eq(st.volume, 100, "status volume"); eq(st.power, true, "status power"); eq(st.mute, false, "status mute"); eq(st.source, "0000", "status source")
eq(#design.MagicPacket("dc:62:94:55:af:54"), 102, "magic packet size"); eq(design.MagicPacket("dc:62"), nil, "bad mac")

-- ---------- Command table against the example frames of the specification ----------
-- name = { set frame, query frame }; checksums prove the frames themselves.
local SPEC = {
  PictureMode={"C1 0F 06 00 01 03 CD","C1 6D 00 00 01 AB"}, Brightness={"C1 36 00 00 01 32 C3","C1 36 00 01 01 F1"}, Contrast={"C1 37 00 00 01 32 C2"},
  Sharpness={"C1 38 00 00 01 0A F5"}, Backlight={"C1 32 00 00 01 06 20 DC"}, ColourTemperature={"C1 39 00 00 01 01 FF","C1 3C 00 04 01 FE"},
  NoiseReduction={"C1 3A 00 00 01 03 FE"}, ImageScaling={"C1 3B 00 00 01 00 FC"}, EyeProtection={"C1 FF 00 1E 01 01 27","C1 FF 00 1D 01 24"},
  SoundMode={"C1 FF 00 03 01 00 3B","C1 FF 00 02 01 3B"}, MaxVolume={"B1 D1 00 00 01 58 3E","B1 D1 00 01 01 66"}, MinVolume={"B1 D2 00 00 01 0F 6A","B1 D2 00 01 01 65"},
  WiredWakeUp={"B1 A0 00 00 01 01 16","B1 A0 00 01 01 17"}, WakeOnSignal={"B1 E0 00 00 01 01 56","B1 E0 00 01 01 57"}, NoSignalStandby={"B1 80 00 00 01 00 37","B1 80 00 01 01 37"},
  IdleStandby={"B1 90 00 00 01 00 27","B1 90 00 01 01 27"}, SleepMode={"B1 B0 00 00 01 01 06","B1 B0 00 01 01 07"}, PowerOnSource={"B1 70 00 00 01 02 C5","B1 70 00 01 01 C7"},
  ACRecovery={"C1 FF 00 09 01 00 31","C1 FF 00 08 01 31"}, PowerOnDelay={"C1 3C 00 00 01 0A F1"}, KeyLock={"C1 0B 00 00 01 01 CD"}, UsbLock={"C1 FF 00 0E 01 00 36","C1 6E 00 00 01 A8"},
  MenuLock={"B1 23 00 00 01 01 95"}, AndroidLock={"B1 26 00 00 01 01 90"}, WifiLock={"B1 2D 00 00 01 01 9B"}, NetworkLock={"B1 2E 00 00 01 01 98"},
  IRBuiltIn={"C1 0F 08 01 01 01 C0"}, IRExternal={"C1 0F 08 02 01 01 C3"}, BacklightAuto={"C1 34 00 00 01 00 F3"}, DynamicContrast={"B1 50 00 00 01 01 E6"},
  ColourGamut={"B1 40 00 00 01 01 F6"}, DynamicBrightness={"B1 60 00 00 01 01 D6"}, ScreenRotation={"C1 35 00 00 01 00 F2","C1 35 00 01 01 F2"}, MenuRotation={"B1 D3 00 00 01 00 64"},
  AutoSource={"B1 C0 00 00 01 01 76"}, MainChannel={"B1 D0 01 00 01 0E 68"}, BackupChannel={"B1 D0 02 00 01 0E 6B"}, BurnMode={"B1 30 00 00 01 01 86"},
  StandbyLED={"B1 2B 00 00 01 01 9D"}, PowerIndicator={"B1 2C 00 00 01 01 9A"}, TimeSync={"B1 11 00 00 01 01 A7"},
  KeyMenu={"C1 17 00 00 01 00 00 DF"}, KeyUp={"C1 17 00 00 01 00 01 DE"}, KeyDown={"C1 17 00 00 01 00 02 DD"}, KeyLeft={"C1 17 00 00 01 00 03 DC"}, KeyRight={"C1 17 00 00 01 00 04 DB"},
  KeyOK={"C1 17 00 00 01 00 05 DA"}, KeyReturn={"C1 17 00 00 01 00 06 D9"}, KeySource={"C1 17 00 00 01 00 07 D8"}, KeyHome={"C1 FF 00 1A 01 23"}, KeySettings={"C1 41 00 00 01 87"},
  OpenCMS={"C1 FF 00 13 01 2A"}, HotspotOn={"C1 44 00 00 01 82"}, Screenshot={"C1 4B 00 00 01 8D"},
}
-- Inline commands that must appear in the plugin source.
local INLINE = { "C1 31 00 00 01 00 F6", "C1 1E 00 00 01 D8", "C1 3E 00 00 01 01 09 0A F5", "C1 3F 00 00 01 01 12 0A EF", "C1 27 00 00 01 32 D2", "C1 26 00 00 01 01 E0",
  "B1 31 00 00 01 0E 01 86", "C1 1C 00 00 01 17 01 02 C1", "C1 1D 00 00 01 0C 19 02 C3", "C1 0A 00 00 01 03 04 06 C2", "B1 10 00 00 01 09 00 A1", "B1 20 00 00 01 09 00 91", "C1 10 00 00 01 D6",
  "C1 32 00 01 01 F5", "C1 3E 00 24 01 DC", "C1 FE 00 00 01 38", "C1 1B 20 00 01 FD", "C1 6C 00 00 01 AA", "C1 1B 00 00 01 DD", "C1 FF 00 0B 01 32", "C1 FF 00 0D 01 34", "C1 FE 00 01 01 39", "C1 FE 00 02 01 3A" }
local function frameOk(h, name) local b = bin(h); eq(hex(design.BuildFrame(b:sub(1, 4), b:byte(5), b:sub(6, -2))):sub(13, -7), h, "spec frame " .. name); return b end
for _, list in ipairs({ design.SETTINGS, design.ACTIONS }) do
  for _, s in ipairs(list) do
    local e = SPEC[s.name]; check(e, "in specification", s.name)
    local b = frameOk(e[1], s.name); eq(hex(s.set or s.cmd), hex(b:sub(1, 4)), "command " .. s.name)
    if s.data then eq(hex(s.data), hex(b:sub(6, -2)), "data " .. s.name) end
    eq(s.query and hex(s.query), e[2] and hex(frameOk(e[2], s.name):sub(1, 4)), "query " .. s.name)
  end
end
local file = assert(io.open(PLUGIN, "rb")); local source = file:read("a"); file:close()
eq(source:match("^[^\n]*"), "-- Nikita Visual Arts - nikitavisual.art", "first line")
for _, h in ipairs(INLINE) do
  local b = frameOk(h, h); check(source:find((b:sub(1, 4):gsub(".", function(c) return string.format("\\x%02X", c:byte()) end)), 1, true), "inline command", h)
end
local SEL = { HDMI1=0xC1, HDMI2=0xC0, HDMI3=0xDD, TypeC=0xD3, DP=0xD9, VGA=0xD8, DVI=0xC6, PC=0xC3, HDBaseT=0xE5, SideHDMI1=0xEB, SideHDMI2=0xEA, FrontHDMI=0xD5 }
for _, s in ipairs(design.SOURCES) do eq(design.BuildFrame(C"C1080000", 1, string.char(s.select)):byte(-3), SEL[s.name], "source checksum " .. s.name) end

-- ---------- Design time: every page, all property combinations that matter ----------
local ALL = {}
for _, d in ipairs(design.GetProperties()) do if d.Type == "boolean" then ALL[d.Name] = true end end
for _, over in ipairs({ {}, { ["Allow Factory Reset"] = true }, { ["Show Advanced Page"] = true }, ALL }) do
  local p = props(design, over)
  local names, placed = {}, {}
  for _, c in ipairs(design.GetControls(p)) do
    check(not names[c.Name], "duplicate control", c.Name); names[c.Name] = c
  end
  for i, pg in ipairs(design.GetPages(p)) do
    p.page_index.Value = i
    local lay, gfx = design.GetControlLayout(p)
    local H = gfx[1].Size[2]
    local boxes = {}
    for n, l in pairs(lay) do
      check(names[n], "layout without control", n); placed[n] = true
      local x, y, w, h = l.Position[1], l.Position[2], l.Size[1], l.Size[2]
      check(x >= 0 and y >= 56 and x + w <= 640 and y + h <= H, "outside page", pg.name .. " " .. n)
      for _, b in ipairs(boxes) do
        check(x >= b[2] + b[4] or b[2] >= x + w or y >= b[3] + b[5] or b[3] >= y + h, "overlap", pg.name .. " " .. n .. "/" .. b[1])
      end
      boxes[#boxes + 1] = { n, x, y, w, h }
    end
    local brand = false
    for _, g in ipairs(gfx) do brand = brand or g.Text == "Nikita Visual Arts - nikitavisual.art" end
    check(brand, "name and website on page", pg.name)
  end
  for n in pairs(names) do check(placed[n], "control never placed", n) end
  if names.FactoryReset then eq(names.FactoryReset.PinStyle, nil, "factory reset has no pin") end
  if not over["Show Advanced Page"] then eq(names.FactoryReset, nil, "no reset without advanced page") end
end

-- ---------- Host and display simulation ----------
local function start(over, init)
  local env, h = newEnv(), { log = {}, tx = {}, wakes = {}, t = 0 }
  h.env = env
  env.print = function(s) h.log[#h.log + 1] = tostring(s) end
  local disp = { net = true, on = true, vol = 40, mute = 0, src = "\x05\x05", boot = 48, offDelay = 6, refuse = {}, silent = {}, panel = 1 }
  h.disp = disp
  assert(loadfile(PLUGIN, "t", env))()
  local P = props(env, over)
  env.Properties, env.Controls = P, {}
  for _, c in ipairs(env.GetControls(P)) do
    local v = { Value = c.DefaultValue or 0, String = "", Boolean = c.DefaultValue == 1 }
    if c.ControlType == "Text" then v.String = c.DefaultValue or "" end
    if c.ControlType == "Knob" then v.Min, v.Max = c.Min, c.Max end
    env.Controls[c.Name] = v
  end
  local X = env.Controls
  X.IPAddress.String, X.MACAddress.String = "192.0.2.20", "dc:62:94:55:af:54"
  for k, v in pairs(init or {}) do X[k].String = v end
  local Ev = { Connected = "CONNECTED", Reconnect = "RECONNECT", Data = "DATA", Closed = "CLOSED", Error = "ERROR", Timeout = "TIMEOUT" }
  local sock = { connected = false, buf = "", later = {} }
  h.sock = sock
  local function reply(cmd, data, isErr)
    local body = (isErr and "\xFF\xFF\xFF\xFF" or cmd) .. "\x01" .. data
    local len, x = #body + 1, 0
    x = len; for i = 1, #body do x = x ~ body:byte(i) end
    return "\xAB\xAB\x00" .. string.char(len) .. body .. string.char(x) .. "\xCD\xCD"
  end
  function sock:Connect(ip, port) h.connectTo = ip .. ":" .. port; self.pending = true end
  function sock:Disconnect() self.connected, self.pending = false, false; self.later = {} end
  function sock:Read(n) local b = self.buf; self.buf = ""; self.BufferLength = 0; return b end
  function sock:Write(d)
    check(self.connected, "write while connected")
    local cmd, data = d:sub(5, 8), d:sub(10, -4)
    h.tx[#h.tx + 1] = { t = h.t, hex = hex(cmd .. data), cmd = cmd, data = data }
    if not disp.net or disp.silent[hex(cmd)] then return end
    local out
    if disp.refuse[hex(cmd)] then out = reply(cmd, "", true)
    elseif cmd == C"C1280000" then
      out = reply(cmd, string.char(disp.vol) .. disp.src .. (disp.on and "\0" or "\xFF") .. string.char(disp.mute) .. "\1")
    elseif cmd == C"C1150000" and data == C"AAAA" then disp.downAt = h.t + disp.offDelay; out = reply(cmd, data)
    elseif cmd == C"C1150000" and data == C"BBBB" then disp.on = true; out = reply(cmd, data)
    elseif cmd == C"C1270000" then disp.vol = data:byte(1); out = reply(cmd, data)
    elseif cmd == C"C1260000" then disp.mute = data:byte(1); out = reply(cmd, data)
    elseif cmd == C"C1080000" then disp.src = ({ ["\x0E"] = "\5\5", ["\x0F"] = "\5\4", ["\x12"] = "\5\x0B", ["\x16"] = "\5\7" })[data]; out = reply(cmd, data)
    elseif cmd == C"C16C0000" then out = reply(cmd, C"d40adce59c82")
    elseif cmd == C"C1FE0002" then out = reply(cmd, "55GM50GE")
    elseif cmd == C"C1320001" then out = reply(cmd, string.char(disp.panel))
    elseif cmd == C"B1A00001" then out = reply(cmd, "\1")
    elseif data == "" then out = reply(cmd, "\0")
    else out = reply(cmd, data) end
    self.later[#self.later + 1] = out
  end
  env.TcpSocket = { Events = Ev, New = function() return sock end }
  env.UdpSocket = { New = function() return {
    Open = function() end,
    Send = function(_, ip, port, d)
      h.wakes[#h.wakes + 1] = { t = h.t, ip = ip, port = port, d = d }
      if not disp.net and not disp.dead and not disp.bootAt then disp.bootAt = h.t + disp.boot end
    end } end }
  local timer = {}
  env.Timer = { New = function() return timer end }
  function timer:Start(i) self.i = i end
  local function fireEv(e) if sock.EventHandler then sock.EventHandler(sock, e, "") end end
  function h.run(sec)
    for _ = 1, math.floor(sec * 10 + 0.5) do
      h.t = h.t + 0.1
      if disp.downAt and h.t >= disp.downAt then
        disp.downAt, disp.net = nil, false
        if sock.connected and not disp.noFin then sock.connected = false; fireEv(Ev.Closed) end
      end
      if disp.bootAt and h.t >= disp.bootAt then disp.bootAt, disp.net, disp.on = nil, true, true end
      if sock.pending and disp.net then sock.pending = false; sock.connected = true; fireEv(Ev.Connected) end
      local l = sock.later; sock.later = {}
      for _, d in ipairs(l) do sock.buf = sock.buf .. d; sock.BufferLength = #sock.buf; fireEv(Ev.Data) end
      timer.EventHandler()
    end
  end
  function h.press(n) X[n].EventHandler(X[n]) end
  function h.set(n, k, v) X[n][k] = v; X[n].EventHandler(X[n]) end
  function h.sent(prefix, since)
    local n = 0
    for _, t in ipairs(h.tx) do if t.hex:sub(1, #prefix) == prefix and t.t >= (since or 0) then n = n + 1 end end
    return n
  end
  function h.logged(pat) for _, s in ipairs(h.log) do if s:find(pat) then return true end end return false end
  -- Real host: assert that loading in run mode works
  assert(loadfile(PLUGIN, "t", env))()
  return h, X
end
local function state(X) return X.PowerState.String end

do -- connect and feedback
  local h, X = start(ALL)
  h.run(3)
  eq(h.connectTo, "192.0.2.20:8000", "default port"); eq(state(X), "On", "on after connect"); eq(X.Status.Value, 0, "status OK")
  eq(X.Volume.Value, 40, "volume feedback"); eq(X.SourceHDMI1.Boolean, true, "source button"); eq(X.CurrentSource.String, "HDMI 1", "source text")
  eq(X.Signal.Boolean, true, "signal"); h.run(5)
  eq(X.Model.String, "55GM50GE", "model"); eq(X.ReportedMAC.String, "d4:0a:dc:e5:9c:82", "reported mac")
  eq(X.MACAddress.String, "dc:62:94:55:af:54", "mac never overwritten"); eq(X.WiredWakeUp.Boolean, true, "wake-up read back")
  eq(X.UsbLock.Boolean, true, "usb lock polarity read"); eq(X.ScreenState.Boolean, true, "panel state")
  -- polling interval and external changes
  local n, t = h.sent("C1 28"), h.t; h.run(50); local d = h.sent("C1 28") - n; check(d >= 9 and d <= 11, "poll every 5 s", d)
  h.disp.vol, h.disp.src, h.disp.mute = 12, "\5\4", 1; h.run(6)
  eq(X.Volume.Value, 12, "remote volume followed"); eq(X.SourceHDMI2.Boolean, true, "remote source followed"); eq(X.SourceHDMI1.Boolean, false, "old source cleared"); eq(X.Mute.Boolean, true, "remote mute followed")
  eq(h.sent("C1 27", 0), 0, "feedback sends no volume"); eq(h.sent("C1 08", 0), 0, "feedback sends no source")
  -- fader: throttled, last value wins
  t = h.t
  for v = 20, 60 do h.set("Volume", "Value", v); if v % 4 == 0 then h.run(0.1) end end
  h.run(3)
  local c, last, bad = 0, nil, false
  for _, x in ipairs(h.tx) do if x.t >= t and x.cmd == C"C1270000" then if last and x.t - last < 0.19 then bad = true end; c, last = c + 1, x.t end end
  check(not bad and c <= 7, "fader throttle", c); eq(h.disp.vol, 60, "fader final value"); eq(X.Volume.Value, 60, "fader feedback")
  h.press("VolumeUp"); h.press("VolumeUp"); h.run(1); eq(h.disp.vol, 64, "two volume steps"); h.set("Volume", "Value", 100); h.run(1); h.press("VolumeUp"); h.run(1); eq(h.disp.vol, 100, "volume clamp")
  -- unknown source code
  h.set("SourceDP", "Boolean", true); h.run(3); eq(X.CurrentSource.String, "Unknown (05 07)", "unknown source"); check(h.logged("Unknown source code 05 07 %(last source selected here: DisplayPort"), "unknown source logged")
  h.disp.src = "\0\0"; h.run(6); eq(X.CurrentSource.String, "Home / Android (00 00)", "home source")
  -- setting frames
  h.set("PictureMode", "String", "Movie"); h.set("Backlight", "Value", 32); h.set("UsbLock", "Boolean", false); h.set("KeyLock", "Boolean", true)
  h.press("KeyUp"); h.press("KeyUp"); h.set("PowerOnDelay", "Value", 1); h.run(3)
  eq(h.sent("C1 0F 06 00 03"), 1, "picture mode"); eq(h.sent("C1 32 00 00 06 20"), 1, "backlight prefix"); eq(h.sent("C1 FF 00 0E 01"), 1, "usb unlock"); eq(h.sent("C1 0B 00 00 01"), 1, "key lock")
  eq(h.sent("C1 17 00 00 00 01"), 2, "both key presses sent"); eq(h.sent("C1 3C 00 00 02"), 1, "delay 1 becomes 2")
  X.OnScheduleEnable.Boolean = true; X.OnHour.Value = 9; X.OnMinute.Value = 10; h.press("OnScheduleApply"); h.run(1); eq(h.sent("C1 3E 00 00 01 09 0A"), 1, "schedule")
  X.SignalLockSource.String = "HDMI 1"; h.press("SignalLockOn"); h.press("SetClock"); h.run(1); eq(h.sent("B1 31 00 00 0E 01"), 1, "signal lock"); eq(h.sent("C1 1D"), 1, "clock")
  -- confirmation
  h.set("WiredWakeUp", "Boolean", false); eq(X.WiredWakeUp.Boolean, true, "wake-up stays on until confirmed"); h.run(11); h.press("Confirm"); h.run(1); eq(h.sent("B1 A0 00 00"), 0, "expired confirmation")
  h.set("WiredWakeUp", "Boolean", false); h.press("Confirm"); h.run(1); eq(h.sent("B1 A0 00 00 00"), 1, "confirmed"); eq(X.WiredWakeUp.Boolean, false, "wake-up off shown")
  -- factory reset
  h.set("FactoryReset", "Boolean", true); h.run(2); h.set("FactoryReset", "Boolean", false); h.run(3); eq(h.sent("C1 10"), 0, "short press ignored")
  h.set("FactoryReset", "Boolean", true); h.run(6); eq(h.sent("C1 10"), 1, "long press once")
  -- refusal
  h.disp.refuse["C1 37 00 00"] = true; h.set("Contrast", "Value", 5); h.run(1); check(X.Message.String:find("refused"), "refusal shown"); eq(h.sent("C1 37"), 1, "refusal not retried")
  -- no reply: 1 try + 2 retries, more than 500 ms apart
  h.disp.silent["C1 38 00 00"] = true; h.set("Sharpness", "Value", 5); h.run(12); eq(h.sent("C1 38"), 3, "two retries"); check(X.Message.String:find("no reply"), "no reply shown", X.Message.String); eq(state(X), "On", "still on")
  -- reboot
  h.press("Reboot"); h.disp.downAt = h.t + 5; h.disp.bootAt = h.t + 55; h.run(10); eq(state(X), "Warming up", "restarting"); h.run(60); eq(state(X), "On", "back after reboot")
end

do -- off, on, deferred commands
  local h, X = start()
  h.run(3); h.press("PowerOff"); h.run(1); eq(state(X), "Turning off", "cooling"); eq(X.Status.Value, 5, "cooling status"); eq(X.PowerToggle.Boolean, false, "toggle off while cooling")
  h.run(10); eq(state(X), "Off", "off after drop"); eq(X.Status.Value, 0, "off is not a fault"); h.run(120); eq(state(X), "Off", "stays off")
  local t = h.t
  h.press("PowerOn"); eq(state(X), "Warming up", "warming"); eq(X.Status.Value, 5, "warming status")
  h.set("SourceHDMI1", "Boolean", true); h.set("SourceHDMI2", "Boolean", true); h.set("Volume", "Value", 10); h.set("Volume", "Value", 33); h.set("Mute", "Boolean", true)
  h.run(5); eq(#h.wakes, 3, "three wake packets"); check(math.abs(h.wakes[2].t - h.wakes[1].t - 1) < 0.15, "one second apart"); eq(h.wakes[1].ip, "192.0.2.255", "broadcast"); eq(h.wakes[1].port, 9, "port 9"); eq(#h.wakes[1].d, 102, "packet")
  h.run(30); eq(#h.wakes, 6, "sent again after 30 s"); h.run(25); eq(state(X), "On", "on after boot"); h.run(2)
  eq(h.sent("C1 08", t), 1, "only latest source"); eq(h.sent("C1 08 00 00 0F", t), 1, "latest source"); eq(h.sent("C1 27", t), 1, "only latest volume"); eq(h.disp.vol, 33, "deferred volume"); eq(h.disp.mute, 1, "deferred mute"); eq(X.Volume.Value, 33, "volume shown")
  -- off while warming
  h.press("PowerOff"); h.run(20); h.press("PowerOn"); h.run(3); h.press("PowerOff"); h.run(80); eq(state(X), "Off", "off requested while warming")
  -- on while cooling
  h.press("PowerOn"); h.run(60); eq(state(X), "On", "on again"); h.press("PowerOff"); h.run(1); h.press("PowerOn"); h.run(9); eq(state(X), "Warming up", "on requested while cooling"); h.run(80); eq(state(X), "On", "on after cooling")
  -- no FIN: detected by missing replies
  h.disp.noFin = true; h.press("PowerOff"); h.run(15); eq(state(X), "Off", "off without a TCP close")
  -- never wakes
  h.disp.dead = true; h.press("PowerOn"); h.run(89); eq(state(X), "Warming up", "still trying"); h.run(2); eq(state(X), "Did not wake", "fault"); eq(X.Status.Value, 2, "fault status")
  h.disp.net = true; h.run(7); eq(state(X), "On", "recovers when it answers")
  -- power off acknowledged but ignored
  h.disp.offDelay = 1000; h.press("PowerOff"); h.run(35); eq(state(X), "On", "power off ignored by display")
end

do -- lost link, status says off, no MAC, disabled
  local h, X = start(nil, { MACAddress = "" })
  h.disp.refuse["C1 6C 00 00"] = true   -- this display does not report a MAC
  h.run(3); eq(X.MACAddress.String, "", "nothing to fill in"); h.disp.net = false; h.run(25); eq(state(X), "Offline", "silent loss is offline"); eq(X.Status.Value, 4, "missing")
  h.press("PowerOn"); eq(state(X), "Offline", "no wake without a MAC"); check(X.Message.String:find("MAC"), "MAC message")
  h.press("PowerOff"); h.set("SourceHDMI1", "Boolean", true); eq(X.SourceHDMI1.Boolean, false, "source rejected offline")
  h.sock.connected = false; h.disp.net = true; h.disp.on = false; h.run(8); eq(state(X), "Off", "network up, power off"); h.press("PowerOn"); h.run(3); eq(h.sent("C1 15 00 00 BB BB"), 1, "serial power-on fallback"); eq(state(X), "On", "fallback worked")
  h.set("Connect", "Boolean", false); eq(X.Status.Value, 3, "disabled"); h.run(10); eq(X.Status.Value, 3, "stays disconnected")
  local h2, X2 = start(nil, { MACAddress = "" }); h2.run(20); eq(X2.MACAddress.String, "d4:0a:dc:e5:9c:82", "empty MAC filled in"); check(X2.Message.String:find("filled in"), "fill message")
  h2.press("PowerOff"); h2.run(20); h2.press("PowerOn"); h2.run(60); eq(state(X2), "On", "wakes with the filled MAC"); eq(h2.wakes[1].d, design.MagicPacket("d4:0a:dc:e5:9c:82"), "packet uses the filled MAC")
  X2.MACAddress.String = "dc:62:94:55:af:54"; h2.press("UseReportedMAC"); eq(X2.MACAddress.String, "d4:0a:dc:e5:9c:82", "reported MAC button")
end

do -- many silent queries must not block the user or the status poll
  local h, X = start()
  setmetatable(h.disp.silent, { __index = function(_, k) return k ~= "C1 28 00 00" and k ~= "C1 08 00 00" end })
  h.run(20); local t = h.t; h.set("SourceHDMI2", "Boolean", true); h.run(3)
  check(h.sent("C1 08", t) == 1, "user command goes before queries"); h.run(100); eq(state(X), "On", "stays on")
end

do -- two displays: independent instances
  local a, A = start(); local b, B = start(nil, { IPAddress = "192.0.2.21" }); a.run(3); b.run(3); a.press("PowerOff"); a.run(10); b.run(10)
  eq(state(A), "Off", "display A off"); eq(state(B), "On", "display B on")
end

io.write(passed, " passed, ", failures, " failed\n")
os.exit(failures == 0)
