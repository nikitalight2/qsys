-- ============================================================
--  Nikita Visual Arts – nikitavisual.art
--  Apple TV IP Control for Q-SYS
--
--  Controls an Apple TV (tvOS 15 or later) over the network,
--  straight from the Core: no bridge computer, no cloud.
--  Pairing (4-digit PIN shown on the TV) and the encrypted
--  session run inside this plugin.
--  Protocol: Apple "Companion Link" (the protocol of the iPhone
--  remote), implemented from the open-source protocol notes.
-- ============================================================

PluginInfo = {
  Name = "Nikita Visual Arts~Apple TV IP Control",
  Version = "1.0.0",
  BuildVersion = "1.0.0.0",
  Id = "6c1f3a52-9d84-4e27-b0a3-5f7e2c19d8b4",
  Author = "Nikita Visual Arts – nikitavisual.art",
  Description = "Apple TV control over IP from the Q-SYS Core: PIN pairing, remote keys, power with feedback, transport, volume and the Apple TV's own app list. Nikita Visual Arts – nikitavisual.art",
  ShowDebug = true,
}

-- ---------- Brand style ----------
Nikita = {
  Magenta   = { 197,  19, 232 },  -- #C513E8
  Purple    = { 122,  27, 232 },  -- #7A1BE8
  Violet    = {  83,  18, 219 },  -- #5312DB
  Orange    = { 255, 138,  30 },  -- #FF8A1E
  Pink      = { 240,  50, 140 },  -- #F0328C
  BG        = {  23,  21,  28 },  -- #17151C
  Panel     = {  32,  29,  38 },  -- #201D26
  Stroke    = {  53,  49,  62 },  -- #35313E
  Key       = {  64,  59,  76 },  -- #403B4C
  Text      = { 244, 242, 247 },  -- #F4F2F7
  Muted     = { 167, 159, 179 },  -- #A79FB3
  OK        = {  46, 204, 143 },  -- #2ECC8F
  Warn      = { 255, 196,  40 },  -- #FFC428
  Fault     = { 235,  64,  64 },  -- #EB4040
}

BrandName = "Nikita Visual Arts"
BrandSite = "nikitavisual.art"

NikitaAssets = {
  -- 560x202 horizontal logo (PNG, base64)
  Logo = "@@LOGO_HORIZONTAL@@",
  -- 128x130 icon mark (PNG, base64)
  Icon = "@@LOGO_ICON@@",
}

-- ============================================================
-- Shared tables (design time AND runtime)
-- ============================================================
APP_BUTTONS = 24

-- Remote keys: momentary (press = key down, release = key up).
-- code = Apple HID command number.
REMOTE_KEYS = {
  { name = "Up",          code = 1,  legend = "▲" },
  { name = "Down",        code = 2,  legend = "▼" },
  { name = "Left",        code = 3,  legend = "◀" },
  { name = "Right",       code = 4,  legend = "▶" },
  { name = "Menu",        code = 5,  legend = "BACK" },
  { name = "Select",      code = 6,  legend = "OK" },
  { name = "Home",        code = 7,  legend = "TV / HOME" },
  { name = "VolumeUp",    code = 8,  legend = "VOL +" },
  { name = "VolumeDown",  code = 9,  legend = "VOL −" },
  { name = "Siri",        code = 10, legend = "SIRI" },
  { name = "Screensaver", code = 11, legend = "SCREENSAVER" },
  { name = "PlayPause",   code = 14, legend = "▶ ❚❚" },
  { name = "ChannelUp",   code = 15, legend = "CH +" },
  { name = "ChannelDown", code = 16, legend = "CH −" },
  { name = "Guide",       code = 17, legend = "GUIDE" },
  { name = "PageUp",      code = 18, legend = "PAGE ▲" },
  { name = "PageDown",    code = 19, legend = "CONTROL CENTER" },
}

TRANSPORT = {
  { name = "Previous",    legend = "PREV" },
  { name = "SkipBack",    legend = "−10 s" },
  { name = "Play",        legend = "PLAY" },
  { name = "Pause",       legend = "PAUSE" },
  { name = "SkipForward", legend = "+10 s" },
  { name = "Next",        legend = "NEXT" },
}

function GetColor(props) return Nikita.BG end

function GetPrettyName(props)
  return PluginInfo.Name:match("~(.+)$") or PluginInfo.Name
end

local PAGES = { "Remote", "Setup" }

function GetPages(props)
  local pages = {}
  for _, n in ipairs(PAGES) do table.insert(pages, { name = n }) end
  return pages
end

-- ---------- Properties ----------
function GetProperties()
  return {
    { Name = "Default Port", Type = "integer", Min = 1, Max = 65535, Value = 49153 },
    { Name = "Remote Name", Type = "string", Value = "Q-SYS" },
    { Name = "Skip Seconds", Type = "integer", Min = 1, Max = 600, Value = 10 },
    { Name = "Health Check (s)", Type = "integer", Min = 5, Max = 300, Value = 20 },
    { Name = "Reconnect Delay (s)", Type = "integer", Min = 2, Max = 120, Value = 5 },
    { Name = "CPU Slice (ms)", Type = "integer", Min = 5, Max = 200, Value = 30 },
    { Name = "Debug", Type = "boolean", Value = false },
  }
end

function RectifyProperties(props)
  return props
end

-- ---------- Embedded component: secret storage for the pairing keys ----------
-- (QSC's documented way for a plugin to keep secrets in the design state.)
function GetComponents(props)
  return {
    {
      Name = "SecretStorage",
      Type = "custom_controls",
      Properties = { ["type_1"] = 13, ["count_1"] = 1 },
    },
  }
end

-- ---------- Controls ----------
function GetControls(props)
  local ctls = {
    -- Setup / connection
    { Name = "IPAddress", ControlType = "Text", DefaultValue = "", Count = 1, UserPin = true, PinStyle = "Both" },
    { Name = "Port", ControlType = "Text", DefaultValue = tostring(props["Default Port"].Value), Count = 1, UserPin = true, PinStyle = "Both" },
    { Name = "Connect", ControlType = "Button", ButtonType = "Toggle", DefaultValue = 1, Count = 1, UserPin = true, PinStyle = "Both" },
    { Name = "Discover", ControlType = "Button", ButtonType = "Trigger", Count = 1, UserPin = true, PinStyle = "Input" },
    { Name = "Devices", ControlType = "Text", DefaultValue = "", Count = 1, UserPin = true, PinStyle = "Both" },
    { Name = "Status", ControlType = "Indicator", IndicatorType = "Status", Count = 1, UserPin = true, PinStyle = "Output" },
    { Name = "Connected", ControlType = "Indicator", IndicatorType = "Led", Count = 1, UserPin = true, PinStyle = "Output" },
    { Name = "Paired", ControlType = "Indicator", IndicatorType = "Led", Count = 1, UserPin = true, PinStyle = "Output" },
    { Name = "DeviceName", ControlType = "Indicator", IndicatorType = "Text", Count = 1, UserPin = true, PinStyle = "Output" },
    { Name = "Message", ControlType = "Indicator", IndicatorType = "Text", Count = 1, UserPin = true, PinStyle = "Output" },

    -- Pairing
    { Name = "Pair", ControlType = "Button", ButtonType = "Trigger", Count = 1, UserPin = true, PinStyle = "Input" },
    { Name = "Unpair", ControlType = "Button", ButtonType = "Trigger", Count = 1, UserPin = true, PinStyle = "Input" },
    { Name = "PIN", ControlType = "Text", DefaultValue = "", Count = 1, UserPin = true, PinStyle = "Both" },
    { Name = "PinBack", ControlType = "Button", ButtonType = "Trigger", Count = 1, UserPin = true, PinStyle = "Input" },
    { Name = "PinEnter", ControlType = "Button", ButtonType = "Trigger", Count = 1, UserPin = true, PinStyle = "Input" },
    { Name = "WaitingForPin", ControlType = "Indicator", IndicatorType = "Led", Count = 1, UserPin = true, PinStyle = "Output" },

    -- Power
    { Name = "PowerOn", ControlType = "Button", ButtonType = "Trigger", Count = 1, UserPin = true, PinStyle = "Input" },
    { Name = "PowerOff", ControlType = "Button", ButtonType = "Trigger", Count = 1, UserPin = true, PinStyle = "Input" },
    { Name = "PowerToggle", ControlType = "Button", ButtonType = "Trigger", Count = 1, UserPin = true, PinStyle = "Input" },
    { Name = "PowerState", ControlType = "Indicator", IndicatorType = "Led", Count = 1, UserPin = true, PinStyle = "Output" },
    { Name = "PowerText", ControlType = "Indicator", IndicatorType = "Text", Count = 1, UserPin = true, PinStyle = "Output" },

    -- Volume level (only when the Apple TV reports it)
    { Name = "VolumeLevel", ControlType = "Knob", ControlUnit = "Percent", Min = 0, Max = 100, Count = 1, UserPin = true, PinStyle = "Both" },
    { Name = "VolumeAvailable", ControlType = "Indicator", IndicatorType = "Led", Count = 1, UserPin = true, PinStyle = "Output" },

    -- Apps
    { Name = "AppList", ControlType = "Text", DefaultValue = "", Count = 1, UserPin = true, PinStyle = "Both" },
    { Name = "RefreshApps", ControlType = "Button", ButtonType = "Trigger", Count = 1, UserPin = true, PinStyle = "Input" },
    { Name = "LaunchURL", ControlType = "Text", DefaultValue = "", Count = 1, UserPin = true, PinStyle = "Both" },
  }

  for i = 0, 9 do
    table.insert(ctls, { Name = "PinKey" .. i, ControlType = "Button", ButtonType = "Trigger", Count = 1, UserPin = true, PinStyle = "Input" })
  end
  for _, k in ipairs(REMOTE_KEYS) do
    table.insert(ctls, { Name = k.name, ControlType = "Button", ButtonType = "Momentary", Count = 1, UserPin = true, PinStyle = "Input" })
  end
  for _, t in ipairs(TRANSPORT) do
    table.insert(ctls, { Name = t.name, ControlType = "Button", ButtonType = "Trigger", Count = 1, UserPin = true, PinStyle = "Input" })
  end
  for i = 1, APP_BUTTONS do
    table.insert(ctls, { Name = "AppButton" .. i, ControlType = "Button", ButtonType = "Trigger", Count = 1, UserPin = true, PinStyle = "Input" })
    table.insert(ctls, { Name = "AppName" .. i, ControlType = "Indicator", IndicatorType = "Text", Count = 1, UserPin = true, PinStyle = "Output" })
  end
  return ctls
end

-- ---------- Layout ----------
function GetControlLayout(props)
  local layout, graphics = {}, {}
  local page = PAGES[props["page_index"] and props["page_index"].Value or 1] or "Remote"

  local HEADER, M, GAP = 48, 16, 12
  local W = 784

  local function panel(pos, size)
    table.insert(graphics, { Type = "GroupBox", Fill = Nikita.Panel, StrokeColor = Nikita.Stroke, StrokeWidth = 1, CornerRadius = 6, Position = pos, Size = size })
  end
  local function caption(text, pos, size, align)
    table.insert(graphics, { Type = "Label", Text = text, FontSize = 8, FontStyle = "Bold", HTextAlign = align or "Center", Color = Nikita.Muted, Position = pos, Size = size })
  end
  local function title(text, pos, size)
    table.insert(graphics, { Type = "Label", Text = text, FontSize = 10, FontStyle = "Bold", HTextAlign = "Left", Color = Nikita.Muted, Position = pos, Size = size })
  end
  local function button(name, legend, kind, color, pos, size, fontSize)
    layout[name] = {
      Style = "Button", ButtonStyle = kind, Legend = legend, FontSize = fontSize or 10, CornerRadius = 6,
      Color = color, UnlinkOffColor = true, OffColor = Nikita.Key,
      Position = pos, Size = size,
    }
  end
  local function led(name, color, pos, size)
    layout[name] = { Style = "Led", Color = color, UnlinkOffColor = true, OffColor = Nikita.BG, Position = pos, Size = size or { 16, 16 } }
  end
  local function textOut(name, pos, size, fontSize, align)
    layout[name] = { Style = "Text", FontSize = fontSize or 10, HTextAlign = align or "Left", IsReadOnly = true, Color = Nikita.BG, Position = pos, Size = size }
  end
  local function textIn(name, pos, size, fontSize)
    layout[name] = { Style = "Text", FontSize = fontSize or 11, HTextAlign = "Center", Color = Nikita.Text, Position = pos, Size = size }
  end
  local function combo(name, pos, size)
    layout[name] = { Style = "ComboBox", FontSize = 10, Color = Nikita.Text, Position = pos, Size = size }
  end

  -- Height per page
  local H = (page == "Remote") and 600 or 520

  -- Background + header: icon, brand name and website on the left,
  -- plugin name on the right, brand rule under it.
  table.insert(graphics, { Type = "GroupBox", Fill = Nikita.BG, StrokeWidth = 0, Position = { 0, 0 }, Size = { W, H } })
  table.insert(graphics, { Type = "GroupBox", Fill = Nikita.Panel, StrokeWidth = 0, CornerRadius = 0, Position = { 0, 0 }, Size = { W, HEADER } })
  table.insert(graphics, { Type = "Image", Image = NikitaAssets.Icon, Position = { M, 11 }, Size = { 26, 26 } })
  table.insert(graphics, { Type = "Label", Text = BrandName, FontSize = 13, FontStyle = "Bold", HTextAlign = "Left", Color = Nikita.Text, Position = { M + 32, 7 }, Size = { 220, 18 } })
  table.insert(graphics, { Type = "Label", Text = BrandSite, FontSize = 9, HTextAlign = "Left", Color = Nikita.Muted, Position = { M + 32, 26 }, Size = { 220, 14 } })
  table.insert(graphics, { Type = "Label", Text = GetPrettyName(props) .. "  ·  " .. page, FontSize = 13, FontStyle = "Bold", HTextAlign = "Right", Color = Nikita.Text, Position = { W - 380 - M, 14 }, Size = { 380, 20 } })
  local seg = math.floor(W / 3)
  table.insert(graphics, { Type = "GroupBox", Fill = Nikita.Purple, StrokeWidth = 0, CornerRadius = 0, Position = { 0, HEADER - 2 }, Size = { seg, 2 } })
  table.insert(graphics, { Type = "GroupBox", Fill = Nikita.Pink, StrokeWidth = 0, CornerRadius = 0, Position = { seg, HEADER - 2 }, Size = { seg, 2 } })
  table.insert(graphics, { Type = "GroupBox", Fill = Nikita.Orange, StrokeWidth = 0, CornerRadius = 0, Position = { 2 * seg, HEADER - 2 }, Size = { W - 2 * seg, 2 } })

  local top = HEADER + GAP

  if page == "Remote" then
    -- ===== Remote column (left) =====
    local RW = 272
    local RH = H - top - M
    panel({ M, top }, { RW, RH })
    title("R E M O T E", { M + 12, top + 10 }, { 120, 12 })
    led("Connected", Nikita.OK, { M + RW - 12 - 16, top + 8 })
    caption("ONLINE", { M + RW - 12 - 16 - 50, top + 10 }, { 46, 12 }, "Right")

    local B = 64
    local cx = M + math.floor(RW / 2) - math.floor(B / 2)
    local cy = top + 40 + B + 8
    button("Up", "▲", "Momentary", Nikita.Purple, { cx, cy - B - 8 }, { B, B }, 18)
    button("Left", "◀", "Momentary", Nikita.Purple, { cx - B - 8, cy }, { B, B }, 18)
    button("Select", "OK", "Momentary", Nikita.Magenta, { cx, cy }, { B, B }, 14)
    button("Right", "▶", "Momentary", Nikita.Purple, { cx + B + 8, cy }, { B, B }, 18)
    button("Down", "▼", "Momentary", Nikita.Purple, { cx, cy + B + 8 }, { B, B }, 18)

    local ry = cy + 2 * B + 24
    local bw = math.floor((RW - 24 - 16) / 3)
    button("Menu", "BACK", "Momentary", Nikita.Violet, { M + 12, ry }, { bw, 40 }, 11)
    button("Home", "TV / HOME", "Momentary", Nikita.Violet, { M + 12 + bw + 8, ry }, { bw, 40 }, 9)
    button("PlayPause", "▶ ❚❚", "Momentary", Nikita.Violet, { M + 12 + 2 * (bw + 8), ry }, { bw, 40 }, 13)
    ry = ry + 48
    button("VolumeDown", "VOL −", "Momentary", Nikita.Key, { M + 12, ry }, { bw, 36 }, 11)
    button("Siri", "SIRI", "Momentary", Nikita.Key, { M + 12 + bw + 8, ry }, { bw, 36 }, 10)
    button("VolumeUp", "VOL +", "Momentary", Nikita.Key, { M + 12 + 2 * (bw + 8), ry }, { bw, 36 }, 11)
    ry = ry + 44
    button("ChannelDown", "CH −", "Momentary", Nikita.Key, { M + 12, ry }, { bw, 30 }, 9)
    button("Guide", "GUIDE", "Momentary", Nikita.Key, { M + 12 + bw + 8, ry }, { bw, 30 }, 9)
    button("ChannelUp", "CH +", "Momentary", Nikita.Key, { M + 12 + 2 * (bw + 8), ry }, { bw, 30 }, 9)
    ry = ry + 38
    local hw2 = math.floor((RW - 24 - 8) / 2)
    button("PageDown", "CONTROL CENTER", "Momentary", Nikita.Key, { M + 12, ry }, { hw2, 30 }, 8)
    button("Screensaver", "SCREENSAVER", "Momentary", Nikita.Key, { M + 12 + hw2 + 8, ry }, { hw2, 30 }, 8)
    ry = ry + 38
    button("PageUp", "PAGE ▲", "Momentary", Nikita.Key, { M + 12, ry }, { bw, 30 }, 8)
    caption("HOLD A KEY FOR A LONG PRESS", { M + 12, top + RH - 22 }, { RW - 24, 12 })

    -- ===== Middle column: power, transport, volume =====
    local MX = M + RW + GAP
    local MW = 200
    local PH = 118
    panel({ MX, top }, { MW, PH })
    title("P O W E R", { MX + 12, top + 10 }, { 120, 12 })
    local hw = math.floor((MW - 24 - 16) / 3)
    button("PowerOn", "ON", "Trigger", Nikita.OK, { MX + 12, top + 30 }, { hw, 36 }, 12)
    button("PowerToggle", "ON/OFF", "Trigger", Nikita.Key, { MX + 12 + hw + 8, top + 30 }, { hw, 36 }, 9)
    button("PowerOff", "OFF", "Trigger", Nikita.Fault, { MX + 12 + 2 * (hw + 8), top + 30 }, { hw, 36 }, 12)
    led("PowerState", Nikita.OK, { MX + 12, top + 78 }, { 18, 18 })
    textOut("PowerText", { MX + 36, top + 76 }, { MW - 48, 22 }, 10, "Center")

    local TY = top + PH + GAP
    local TH = 168
    panel({ MX, TY }, { MW, TH })
    title("P L A Y B A C K", { MX + 12, TY + 10 }, { 160, 12 })
    local tw = math.floor((MW - 24 - 16) / 3)
    for i, t in ipairs(TRANSPORT) do
      local col = (i - 1) % 3
      local row = (i - 1) // 3
      button(t.name, t.legend, "Trigger", Nikita.Purple, { MX + 12 + col * (tw + 8), TY + 32 + row * 46 }, { tw, 38 }, 9)
    end
    caption("RESULT DEPENDS ON THE APP", { MX + 12, TY + TH - 22 }, { MW - 24, 12 })

    local VY = TY + TH + GAP
    local VH = H - VY - M
    panel({ MX, VY }, { MW, VH })
    title("V O L U M E", { MX + 12, VY + 10 }, { 120, 12 })
    led("VolumeAvailable", Nikita.OK, { MX + MW - 12 - 16, VY + 8 })
    layout["VolumeLevel"] = { Style = "Fader", Color = Nikita.Magenta, Position = { MX + 12, VY + 34 }, Size = { MW - 24, 32 } }
    caption("SHOWN WHEN THE TV REPORTS IT", { MX + 12, VY + 72 }, { MW - 24, 12 })

    -- ===== Apps (right) =====
    local AX = MX + MW + GAP
    local AW = W - AX - M
    local AH = H - top - M
    panel({ AX, top }, { AW, AH })
    title("A P P S", { AX + 12, top + 10 }, { 80, 12 })
    combo("AppList", { AX + 12, top + 30 }, { AW - 24 - 72 - 8, 26 })
    button("RefreshApps", "REFRESH", "Trigger", Nikita.Key, { AX + AW - 12 - 72, top + 30 }, { 72, 26 }, 9)
    local cols = 3
    local aw = math.floor((AW - 24 - (cols - 1) * 8) / cols)
    local ah = 44
    for i = 1, APP_BUTTONS do
      local col = (i - 1) % cols
      local row = (i - 1) // cols
      button("AppButton" .. i, "App " .. i, "Trigger", Nikita.Violet, { AX + 12 + col * (aw + 8), top + 68 + row * (ah + 8) }, { aw, ah }, 9)
    end
    local ly = top + 68 + 8 * (ah + 8)
    caption("DEEP LINK", { AX + 12, ly + 4 }, { 64, 12 }, "Left")
    layout["LaunchURL"] = { Style = "Text", FontSize = 9, HTextAlign = "Left", Color = Nikita.Text, Position = { AX + 76, ly }, Size = { AW - 88, 22 } }
  else
    -- ===== Setup page =====
    local CW = 470
    local CH = 196
    panel({ M, top }, { CW, CH })
    title("C O N N E C T I O N", { M + 12, top + 10 }, { 200, 12 })
    caption("APPLE TV IP ADDRESS", { M + 12, top + 32 }, { 160, 10 }, "Left")
    textIn("IPAddress", { M + 12, top + 44 }, { 160, 26 })
    caption("PORT", { M + 180, top + 32 }, { 70, 10 }, "Left")
    textIn("Port", { M + 180, top + 44 }, { 70, 26 })
    button("Connect", "CONNECT", "Toggle", Nikita.Purple, { M + 258, top + 44 }, { 96, 26 }, 10)
    led("Connected", Nikita.OK, { M + CW - 12 - 20, top + 47 }, { 20, 20 })
    caption("ONLINE", { M + CW - 12 - 20 - 60, top + 50 }, { 56, 12 }, "Right")

    caption("DISCOVERED APPLE TVs", { M + 12, top + 82 }, { 200, 10 }, "Left")
    combo("Devices", { M + 12, top + 94 }, { CW - 24 - 96 - 8, 26 })
    button("Discover", "DISCOVER", "Trigger", Nikita.Key, { M + CW - 12 - 96, top + 94 }, { 96, 26 }, 10)

    caption("STATUS", { M + 12, top + 132 }, { 80, 10 }, "Left")
    layout["Status"] = { Style = "Text", FontSize = 10, HTextAlign = "Center", Position = { M + 12, top + 144 }, Size = { CW - 24, 26 } }
    caption("DEVICE", { M + 12, top + 176 }, { 50, 10 }, "Left")
    textOut("DeviceName", { M + 64, top + 172 }, { CW - 24 - 52, 18 }, 9, "Left")

    -- Pairing panel
    local PY = top + CH + GAP
    local PH = H - PY - M
    panel({ M, PY }, { CW, PH })
    title("P A I R I N G", { M + 12, PY + 10 }, { 200, 12 })
    led("Paired", Nikita.OK, { M + CW - 12 - 20, PY + 8 }, { 20, 20 })
    caption("PAIRED", { M + CW - 12 - 20 - 60, PY + 11 }, { 56, 12 }, "Right")
    button("Pair", "PAIR", "Trigger", Nikita.Magenta, { M + 12, PY + 34 }, { 120, 36 }, 12)
    button("Unpair", "FORGET PAIRING", "Trigger", Nikita.Key, { M + 12, PY + 78 }, { 120, 28 }, 8)
    led("WaitingForPin", Nikita.Warn, { M + 12, PY + 118 }, { 16, 16 })
    caption("ENTER PIN", { M + 32, PY + 120 }, { 100, 12 }, "Left")
    textOut("Message", { M + 12, PY + 142 }, { 120 + 8 + 160, 54 }, 9, "Left")
    layout["Message"].WordWrap = true

    -- Keypad
    local KX = M + 12 + 120 + 16
    caption("PIN SHOWN ON THE TV", { KX, PY + 32 }, { 160, 10 }, "Left")
    layout["PIN"] = { Style = "Text", FontSize = 18, HTextAlign = "Center", Color = Nikita.Text, Position = { KX, PY + 44 }, Size = { 160, 34 } }
    local KB = 48
    local keys = { "1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "↵" }
    for i, k in ipairs(keys) do
      local col = (i - 1) % 3
      local row = (i - 1) // 3
      local pos = { KX + 176 + col * (KB + 6), PY + 34 + row * (40 + 6) }
      local size = { KB, 40 }
      if k == "⌫" then button("PinBack", k, "Trigger", Nikita.Key, pos, size, 14)
      elseif k == "↵" then button("PinEnter", "OK", "Trigger", Nikita.OK, pos, size, 12)
      else button("PinKey" .. k, k, "Trigger", Nikita.Purple, pos, size, 16) end
    end

    -- About panel (right)
    local AX = M + CW + GAP
    local AW = W - AX - M
    local AH = H - top - M
    panel({ AX, top }, { AW, AH })
    table.insert(graphics, { Type = "Image", Image = NikitaAssets.Logo, Position = { AX + 24, top + 20 }, Size = { AW - 48, math.floor((AW - 48) * 202 / 560) } })
    local ty = top + 20 + math.floor((AW - 48) * 202 / 560) + 12
    table.insert(graphics, { Type = "Label", Text = BrandName .. " – " .. BrandSite, FontSize = 10, FontStyle = "Bold", HTextAlign = "Center", Color = Nikita.Text, Position = { AX + 12, ty }, Size = { AW - 24, 16 } })
    table.insert(graphics, { Type = "Label", Text = GetPrettyName(props) .. "  v" .. PluginInfo.Version, FontSize = 9, HTextAlign = "Center", Color = Nikita.Muted, Position = { AX + 12, ty + 18 }, Size = { AW - 24, 14 } })
    local help = {
      "1. Enter the Apple TV IP address,",
      "    or press DISCOVER and pick it.",
      "    Keep CONNECT on.",
      "2. Press PAIR: a 4-digit PIN",
      "    appears on the TV.",
      "3. Type the PIN and press OK.",
      "",
      "The pairing stays on the Core:",
      "after a restart the plugin",
      "reconnects without a PIN.",
      "",
      "Apple TV HD / 4K, tvOS 15+,",
      "same network as the Core.",
      "Use a fixed IP for the Apple TV.",
    }
    for i, line in ipairs(help) do
      table.insert(graphics, { Type = "Label", Text = line, FontSize = 9, HTextAlign = "Left", Color = Nikita.Muted, Position = { AX + 16, ty + 44 + (i - 1) * 16 }, Size = { AW - 32, 14 } })
    end
  end

  return layout, graphics
end
