-- Nikita Visual Arts – nikitavisual.art
-- Runs the built plugin in the Q-SYS mock against the fake Apple TV.
local U = dofile((arg[0]:match("(.*/)") or "./") .. "util.lua")
local Mock = dofile(U.HERE .. "qsys_mock.lua")
local PLUGIN = U.ROOT .. "plugins/NikitaAppleTV.qplug"
local port = tonumber(io.open(os.getenv("ATV_PORT_FILE")):read("a"))
local STATE = os.getenv("ATV_STATE_FILE")
local function state() local f = io.open(STATE); local s = f and f:read("a") or ""; if f then f:close() end return s end
local MEDIA = os.getenv("ATV_MEDIA") or "/tmp/atv_media"
os.execute("rm -rf '" .. MEDIA .. "' && mkdir -p '" .. MEDIA .. "'")
local verbose = os.getenv("VERBOSE") == "1"
local RX = os.getenv("ATV_RX")             -- nil, "split" or "batch" (see qsys_mock.lua)
if RX == "" then RX = nil end
local PIN = os.getenv("ATV_PIN") or "1111"
local timing = {}
local function note_timing(label, E)
  timing[#timing + 1] = string.format("%-34s longest callback %6.1f ms (%s), %d callbacks", label, E.max_cb * 1000, E.max_cb_name, E.cb_count)
end
local function media_files()
  local p = io.popen("ls '" .. MEDIA .. "/NikitaAppleTV' 2>/dev/null")
  local t = p:read("a"); p:close()
  return t
end
local function newmock(o)
  o.plugin, o.media_root, o.verbose, o.rx = PLUGIN, MEDIA, verbose, RX
  o.props = o.props or {}
  o.props.Debug = true
  if o.props["Reconnect Delay (s)"] == nil then o.props["Reconnect Delay (s)"] = 1 end
  return Mock.new(o)
end

-- ===== Design time =====
local E = newmock({})
local G = E.G
U.eq("PluginInfo author", G.PluginInfo.Author, "Nikita Visual Arts – nikitavisual.art")
local names = {}
for n in pairs(E.controls) do names[n] = true end
local pages = G.GetPages(E.props)
U.eq("two pages", #pages, 2)
local placed = {}
for idx, pg in ipairs(pages) do
  E.props["page_index"] = { Value = idx }
  local layout, graphics = G.GetControlLayout(E.props)
  local W, H = 0, 0
  for _, g in ipairs(graphics) do
    if g.Position[1] == 0 and g.Position[2] == 0 and g.Type == "GroupBox" and g.Size[1] > W then W, H = g.Size[1], g.Size[2] end
  end
  local bad, images = {}, 0
  for _, g in ipairs(graphics) do
    if g.Type == "Image" then
      images = images + 1
      if #g.Image < 1000 or g.Image:find("@@") then bad[#bad + 1] = "image not embedded" end
    end
  end
  for n, l in pairs(layout) do
    if not names[n] then bad[#bad + 1] = "unknown control " .. n end
    placed[n] = true
    local x, y = l.Position[1], l.Position[2]
    if x < 0 or y < 0 or x + l.Size[1] > W or y + l.Size[2] > H then bad[#bad + 1] = n .. " outside page" end
  end
  U.eq("layout page " .. pg.name .. " ok", table.concat(bad, "; "), "")
  U.eq("logo images on page " .. pg.name, images >= 1, true)
  -- simple overlap check between controls
  local list = {}
  for n, l in pairs(layout) do list[#list + 1] = { n = n, l = l } end
  local overlaps = {}
  for i = 1, #list do for j = i + 1, #list do
    local a, b = list[i].l, list[j].l
    if a.Position[1] < b.Position[1] + b.Size[1] and b.Position[1] < a.Position[1] + a.Size[1]
      and a.Position[2] < b.Position[2] + b.Size[2] and b.Position[2] < a.Position[2] + a.Size[2] then
      overlaps[#overlaps + 1] = list[i].n .. "/" .. list[j].n
    end
  end end
  U.eq("no overlapping controls on " .. pg.name, table.concat(overlaps, ", "), "")
end
local unplaced = {}
for n in pairs(names) do if not placed[n] and not n:match("^AppName") then unplaced[#unplaced + 1] = n end end
U.eq("all controls placed (except AppName pins)", table.concat(unplaced, ","), "")
local comps = G.GetComponents(E.props)
U.eq("secret storage component", comps[1].Type, "custom_controls")

-- ===== Runtime: pairing via keypad =====
E.start()
E.wait(0.3)
U.eq("status without IP", E.controls.Status.String, "Enter the Apple TV IP address")
E.controls.Port.String = tostring(port)
E.set("IPAddress", "127.0.0.1")
E.wait(0.3)
U.eq("asks for pairing", E.controls.Status.String, "Not paired – press PAIR")
E.press("Pair")
U.eq("waiting for PIN", E.run_until(function() return E.controls.WaitingForPin.Boolean end, 10), true)
for i = 1, 3 do E.press("PinKey" .. PIN:sub(i, i)) end
U.eq("PIN display", E.controls.PIN.String, PIN:sub(1, 3))
E.press("PinKey" .. PIN:sub(4, 4))
U.eq("connected after pairing", E.run_until(function() return E.controls.Connected.Boolean end, 60), true)
U.eq("paired LED", E.controls.Paired.Boolean, true)
U.eq("device name", E.controls.DeviceName.String, "Living Room")
U.eq("status", E.controls.Status.String, "Connected – Living Room")
U.eq("secret stored", (E.secret["text.1"].String or ""):sub(1, 5), "NVA1|")
U.eq("media file stored", media_files():match("pairing%-127_0_0_1%.dat") ~= nil, true)
E.run_until(function() return E.controls.AppButton1.Legend ~= "" end, 5)
U.eq("app button legend", E.controls.AppButton1.Legend, "Music")
U.eq("app button 5 disabled", E.controls.AppButton5.IsDisabled, true)
U.eq("app list choices", #E.controls.AppList.Choices, 4)
U.eq("power text", E.controls.PowerText.String, "On")
note_timing("start + pairing" .. (RX and (" (rx " .. RX .. ")") or ""), E)
E.max_cb, E.max_cb_name, E.cb_count = 0, "", 0      -- from here: connected use only

-- commands
local function check(desc, pattern, want)
  E.wait(0.6)
  U.eq(desc, state():match(pattern), want)
end
E.press("Select"); check("Select key", '"latest_button": "([^"]*)"', "select")
E.press("Home"); check("Home key", '"latest_button": "([^"]*)"', "home")
E.press("AppButton3"); check("app button launches", '"active_app": "([^"]*)"', "com.apple.TVSettings")
E.set("AppList", "YouTube"); check("app list launches", '"active_app": "([^"]*)"', "com.google.ios.youtube")
E.press("PowerOff"); check("power off", '"powered_on": (%a+)', "false")
E.press("PowerOn"); check("power on", '"powered_on": (%a+)', "true")
local before = tonumber(state():match('"duration": ([%d%.]+)'))
E.press("SkipForward"); E.wait(0.6)
U.eq("skip +10", tonumber(state():match('"duration": ([%d%.]+)')) - before, 10)
local reconnects = 0
for _, l in ipairs(E.log) do if l:find("Reconnecting in", 1, true) then reconnects = reconnects + 1 end end
U.eq("no reconnect scheduled during normal use", reconnects, 0)
note_timing("commands while connected", E)

-- garbage from the network: the session is dropped and comes back by itself
for s in pairs(E.socks) do s.inq = s.inq .. "\8\0\0\20" .. string.rep("\171", 20) end
U.eq("garbage frame: session dropped", E.run_until(function() return not E.controls.Connected.Boolean end, 3), true)
U.eq("garbage frame: reconnects", E.run_until(function() return E.controls.Connected.Boolean end, 15), true)
E.press("Select"); check("keys work after reconnect", '"latest_button": "([^"]*)"', "select")

-- ===== Restart: reconnect without PIN (secret storage) =====
local secret = E.secret
E.stop()
local E2 = newmock({ secret = secret })
E2.controls.Port.String = tostring(port)
E2.start()
U.eq("restart: IP restored from pairing", E2.run_until(function() return E2.controls.IPAddress.String == "127.0.0.1" end, 2), true)
U.eq("restart: reconnects without PIN", E2.run_until(function() return E2.controls.Connected.Boolean end, 30), true)
note_timing("restart + pair-verify", E2)
E2.stop()

-- ===== Redeploy: secret storage empty, media file used =====
local E3 = newmock({})
E3.controls.Port.String = tostring(port)
E3.controls.IPAddress.String = "127.0.0.1"
E3.start()
U.eq("redeploy: reconnects from media file", E3.run_until(function() return E3.controls.Connected.Boolean end, 30), true)
E3.stop()

-- ===== Another Core cannot read the media file =====
local E4 = newmock({ locking_id = "OTHER-CORE" })
E4.controls.Port.String = tostring(port)
E4.controls.IPAddress.String = "127.0.0.1"
E4.start()
E4.wait(1)
U.eq("other core: not paired", E4.controls.Paired.Boolean, false)
E4.stop()

-- ===== Apple TV goes away: status and reconnect =====
local E5 = newmock({ props = { ["Reconnect Delay (s)"] = 2 } })
E5.controls.Port.String = "1"   -- nothing listens there
E5.controls.IPAddress.String = "127.0.0.1"
E5.start()
E5.wait(1)
U.eq("unreachable: status", (E5.controls.Status.String or ""):match("^Not reachable") ~= nil, true)
U.eq("unreachable: status level fault", E5.controls.Status.Value, 2)
E5.set("Port", tostring(port))
U.eq("recovers after port fix", E5.run_until(function() return E5.controls.Connected.Boolean end, 30), true)
-- IP address change: the pairing follows the new address, the old file goes
E5.set("IPAddress", "localhost")
U.eq("new IP: reconnects with the same pairing", E5.run_until(function() return E5.controls.Connected.Boolean end, 30), true)
U.eq("new IP: file moved", media_files(), "pairing-localhost.dat\n")
E5.set("IPAddress", "127.0.0.1")
E5.run_until(function() return E5.controls.Connected.Boolean end, 30)
-- IP address changed while the plugin waits for the PIN: pairing is cancelled cleanly
E5.press("Pair")
U.eq("pairing cancel: waiting for PIN", E5.run_until(function() return E5.controls.WaitingForPin.Boolean end, 10), true)
E5.set("IPAddress", "localhost")
U.eq("pairing cancel: no longer waiting", E5.controls.WaitingForPin.Boolean, false)
U.eq("pairing cancel: message", E5.controls.Message.String, "Pairing was cancelled. Press PAIR to try again.")
U.eq("pairing cancel: old pairing reconnects", E5.run_until(function() return E5.controls.Connected.Boolean end, 30), true)
E5.set("IPAddress", "127.0.0.1")
E5.run_until(function() return E5.controls.Connected.Boolean end, 30)
local errs5 = 0
for _, l in ipairs(E5.log) do if l:find("Error", 1, true) then errs5 = errs5 + 1 end end
U.eq("pairing cancel: no script errors", errs5, 0)
-- unpair
local secret5 = E5.secret
E5.press("Unpair")
U.eq("unpair clears", E5.controls.Paired.Boolean, false)
U.eq("unpair: secret cleared", secret5["text.1"].String, "")
U.eq("unpair: media file removed", media_files(), "")
E5.wait(2)
U.eq("unpair: stays disconnected", E5.controls.Connected.Boolean, false)
E5.stop()
local E5b = newmock({ secret = secret5 })
E5b.controls.Port.String = tostring(port)
E5b.controls.IPAddress.String = "127.0.0.1"
E5b.start()
E5b.wait(1.5)
U.eq("unpair: still unpaired after restart", E5b.controls.Paired.Boolean or E5b.controls.Connected.Boolean, false)

-- wrong PIN from the keypad
E5b.press("Pair")
E5b.run_until(function() return E5b.controls.WaitingForPin.Boolean end, 10)
local wrong = (PIN == "2222") and "3333" or "2222"
for i = 1, 4 do E5b.press("PinKey" .. wrong:sub(i, i)) end
E5b.run_until(function() return (E5b.controls.Status.String or ""):find("^Pairing failed") ~= nil end, 30)
U.eq("wrong PIN: status", E5b.controls.Status.String, "Pairing failed: wrong PIN (authentication failed)")

-- pairing interrupted in the middle of the PIN check, then paired again
E5b.press("Pair")
E5b.run_until(function() return E5b.controls.WaitingForPin.Boolean end, 10)
E5b.set("PIN", PIN)
E5b.wait(0.1)
E5b.press("Unpair")
E5b.wait(2)
U.eq("interrupted pairing: not paired", E5b.controls.Paired.Boolean, false)
local errs = 0
for _, l in ipairs(E5b.log) do if l:find("Error", 1, true) then errs = errs + 1 end end
U.eq("interrupted pairing: no script errors", errs, 0)
E5b.press("Pair")
E5b.run_until(function() return E5b.controls.WaitingForPin.Boolean end, 10)
E5b.set("PIN", PIN)
U.eq("paired again after interruption", E5b.run_until(function() return E5b.controls.Connected.Boolean end, 60), true)
E5b.stop()

-- ===== Raw-bytes Crypto.Digest is used when correct =====
local E6 = newmock({ raw_digest = true })
E6.start()
E6.wait(0.3)
local used = false
for _, l in ipairs(E6.log) do if l:find("Using the Core's SHA-512", 1, true) then used = true end end
U.eq("native SHA-512 used when it returns raw bytes", used, true)
local used_hex = false
for _, l in ipairs(E.log) do if l:find("Using the Core's SHA-512", 1, true) then used_hex = true end end
U.eq("hex Digest is not used", used_hex, false)
E6.stop()

-- ===== Hosts without some features: the plugin must still work =====
local function degraded(label, o)
  local Ex = newmock(o)
  Ex.controls.Port.String = tostring(port)
  Ex.controls.IPAddress.String = "127.0.0.1"
  local ok, err = pcall(Ex.start)
  U.eq(label .. ": starts", ok and true or tostring(err), true)
  U.eq(label .. ": reconnects from the media file", Ex.run_until(function() return Ex.controls.Connected.Boolean end, 30), true)
  note_timing(label, Ex)
  Ex.stop()
end
degraded("no secret storage", { no_secret = true })
degraded("no Crypto library", { no_crypto = true })
degraded("Crypto.Digest throws", { digest_throws = true })
degraded("no coroutines (verify)", { no_coroutine = true })
-- pairing in one step without coroutines (slow callback expected)
local E7 = newmock({ no_coroutine = true })
E7.controls.Port.String = tostring(port)
E7.controls.IPAddress.String = "127.0.0.1"
E7.start()
E7.press("Unpair")
E7.press("Pair")
E7.run_until(function() return E7.controls.WaitingForPin.Boolean end, 10)
E7.set("PIN", PIN)
U.eq("no coroutines: pairing works", E7.run_until(function() return E7.controls.Connected.Boolean end, 60), true)
note_timing("no coroutines (pairing)", E7)
E7.stop()

print("---- callback timing (desktop PC; a Core is slower) ----")
for _, l in ipairs(timing) do print(l) end
U.done()
