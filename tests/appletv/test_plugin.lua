-- Nikita Visual Arts – nikitavisual.art
-- Runs the built plugin in the Q-SYS mock against the fake Apple TV.
local U = dofile("/home/user/qsys/tests/appletv/util.lua")
local Mock = dofile("/home/user/qsys/tests/appletv/qsys_mock.lua")
local PLUGIN = "/home/user/qsys/plugins/NikitaAppleTV.qplug"
local port = tonumber(io.open(os.getenv("ATV_PORT_FILE")):read("a"))
local STATE = os.getenv("ATV_STATE_FILE")
local function state() local f = io.open(STATE); local s = f and f:read("a") or ""; if f then f:close() end return s end
local MEDIA = os.getenv("ATV_MEDIA") or "/tmp/atv_media"
os.execute("rm -rf '" .. MEDIA .. "' && mkdir -p '" .. MEDIA .. "'")
local verbose = os.getenv("VERBOSE") == "1"

-- ===== Design time =====
local E = Mock.new({ plugin = PLUGIN, media_root = MEDIA, props = { Debug = true }, verbose = verbose })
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
for _, d in ipairs({ "1", "1", "1" }) do E.press("PinKey" .. d) end
U.eq("PIN display", E.controls.PIN.String, "111")
E.press("PinKey1")
U.eq("connected after pairing", E.run_until(function() return E.controls.Connected.Boolean end, 60), true)
U.eq("paired LED", E.controls.Paired.Boolean, true)
U.eq("device name", E.controls.DeviceName.String, "Living Room")
U.eq("status", E.controls.Status.String, "Connected – Living Room")
U.eq("secret stored", (E.secret["text.1"].String or ""):sub(1, 5), "NVA1|")
local files = io.popen("ls '" .. MEDIA .. "/NikitaAppleTV'"):read("a")
U.eq("media file stored", files:match("pairing%-127_0_0_1%.dat") ~= nil, true)
E.run_until(function() return E.controls.AppButton1.Legend ~= "" end, 5)
U.eq("app button legend", E.controls.AppButton1.Legend, "Music")
U.eq("app button 5 disabled", E.controls.AppButton5.IsDisabled, true)
U.eq("app list choices", #E.controls.AppList.Choices, 4)
U.eq("power text", E.controls.PowerText.String, "On")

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

-- ===== Restart: reconnect without PIN (secret storage) =====
local secret = E.secret
E.stop()
local E2 = Mock.new({ plugin = PLUGIN, media_root = MEDIA, props = { Debug = true }, secret = secret, verbose = verbose })
E2.controls.Port.String = tostring(port)
E2.start()
U.eq("restart: IP restored from pairing", E2.run_until(function() return E2.controls.IPAddress.String == "127.0.0.1" end, 2), true)
U.eq("restart: reconnects without PIN", E2.run_until(function() return E2.controls.Connected.Boolean end, 30), true)
E2.stop()

-- ===== Redeploy: secret storage empty, media file used =====
local E3 = Mock.new({ plugin = PLUGIN, media_root = MEDIA, props = { Debug = true }, verbose = verbose })
E3.controls.Port.String = tostring(port)
E3.controls.IPAddress.String = "127.0.0.1"
E3.start()
U.eq("redeploy: reconnects from media file", E3.run_until(function() return E3.controls.Connected.Boolean end, 30), true)
E3.stop()

-- ===== Another Core cannot read the media file =====
local E4 = Mock.new({ plugin = PLUGIN, media_root = MEDIA, props = { Debug = true }, locking_id = "OTHER-CORE", verbose = verbose })
E4.controls.Port.String = tostring(port)
E4.controls.IPAddress.String = "127.0.0.1"
E4.start()
E4.wait(1)
U.eq("other core: not paired", E4.controls.Paired.Boolean, false)
E4.stop()

-- ===== Apple TV goes away: status and reconnect =====
local E5 = Mock.new({ plugin = PLUGIN, media_root = MEDIA, props = { Debug = true, ["Reconnect Delay (s)"] = 2 }, verbose = verbose })
E5.controls.Port.String = "1"   -- nothing listens there
E5.controls.IPAddress.String = "127.0.0.1"
E5.start()
E5.wait(1)
U.eq("unreachable: status", (E5.controls.Status.String or ""):match("^Not reachable") ~= nil, true)
U.eq("unreachable: status level fault", E5.controls.Status.Value, 2)
E5.set("Port", tostring(port))
U.eq("recovers after port fix", E5.run_until(function() return E5.controls.Connected.Boolean end, 30), true)
-- unpair
E5.press("Unpair")
U.eq("unpair clears", E5.controls.Paired.Boolean, false)
E5.stop()

-- ===== Raw-bytes Crypto.Digest is used when correct =====
local E6 = Mock.new({ plugin = PLUGIN, media_root = MEDIA, props = { Debug = true }, raw_digest = true, verbose = verbose })
E6.start()
E6.wait(0.3)
local used = false
for _, l in ipairs(E6.log) do if l:find("Using the Core's SHA-512", 1, true) then used = true end end
U.eq("native SHA-512 used when it returns raw bytes", used, true)
local used_hex = false
for _, l in ipairs(E.log) do if l:find("Using the Core's SHA-512", 1, true) then used_hex = true end end
U.eq("hex Digest is not used", used_hex, false)
E6.stop()

U.done()
