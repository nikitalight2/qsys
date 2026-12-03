-- Nikita Visual Arts – nikitavisual.art
-- End-to-end: pair with PIN, verify, start session, send commands, against
-- the fake Apple TV (fake_atv.py).
local U = dofile((arg[0]:match("(.*/)") or "./") .. "util.lua")
local E = dofile(U.HERE .. "env_desktop.lua")
local SHA = U.load("sha512")
local CP = U.load("chachapoly")
local lib = { sha = SHA, cp = CP, curve = U.load("curve25519").init(SHA), opack = U.load("opack") }
lib.srp = U.load("srp").init(U.load("bigint"), SHA)
local RNG = U.load("rng").init(SHA, CP)
local Companion = U.load("companion")

local port = tonumber(io.open(os.getenv("ATV_PORT_FILE")):read("a"))
local PIN = os.getenv("ATV_PIN") or "1111"      -- the fake device is started with the same PIN
local WRONG = (PIN == "2222") and "3333" or "2222"
local STATE = os.getenv("ATV_STATE_FILE")
local function state() local f = io.open(STATE); local s = f and f:read("a") or ""; if f then f:close() end return s end

E.random = RNG.bytes
E.log = function(m) print("[log] " .. m) end
E.debug = function(m) print("[dbg] " .. m) end

local opts = { host = "127.0.0.1", port = port, name = "Q-SYS Test", rp_id = "a1b2c3d4e5f6", device_id = "AA:BB:CC:DD:EE:01" }
local c = Companion.new(E, lib, opts)
local states, power, apps, flags = {}, nil, nil, nil
c.on_state = function(s, d) states[#states + 1] = s; print("[state] " .. s .. " – " .. tostring(d)) end
local creds
c.on_paired = function(cr, info) creds = cr; print("[paired] name=" .. tostring(info.name) .. " model=" .. tostring(info.model)) end
c.on_power = function(p) power = p end
c.on_apps = function(l) apps = l end
c.on_flags = function(f) flags = f end

-- 1. Pair
c:pair_start()
U.eq("waits for PIN", E.run_until(function() return c.state == "pairing_wait_pin" end, 10), true)
local t0 = E.clock()
print("PIN used: " .. PIN)
c:pair_pin(PIN)
U.eq("paired", E.run_until(function() return c.state == "paired" or c.state == "auth_failed" end, 60) and c.state, "paired")
print(string.format("pair time after PIN: %.2f s", E.clock() - t0))
U.eq("credentials format", Companion.parse_credentials(creds) ~= nil, true)
E.run_until(function() return false end, 0.5)
U.eq("fake device has_paired", state():match('"has_paired": (%a+)'), "true")

-- 2. Wrong PIN is reported
local c2 = Companion.new(E, lib, { host = "127.0.0.1", port = port, name = "x" })
c2.on_state = function(s, d) print("[state2] " .. s .. " – " .. tostring(d)) end
c2:pair_start()
E.run_until(function() return c2.state == "pairing_wait_pin" end, 10)
c2:pair_pin(WRONG)
E.run_until(function() return c2.state == "auth_failed" or c2.state == "paired" end, 60)
U.eq("wrong PIN rejected", c2.state, "auth_failed")

-- 3. Connect with stored credentials
opts.credentials = creds
c:connect()
U.eq("connected", E.run_until(function() return c.state == "connected" or c.state == "auth_failed" end, 30) and c.state, "connected")
E.run_until(function() return apps ~= nil and power ~= nil end, 10)
U.eq("app list size", apps and #apps, 4)
U.eq("app list sorted", apps and apps[1].name, "Music")
U.eq("power awake", power, 3)
E.run_until(function() return false end, 0.6)
local st = state()
U.eq("systemInfo name", st:match('"name": "([^"]*)"'), "Q-SYS Test")
U.eq("systemInfo _i", st:match('"_i": "([^"]*)"'), "a1b2c3d4e5f6")
U.eq("session service", st:match('"service_type": "([^"]*)"'), "com.apple.tvremoteservices")
U.eq("tvrc version", st:match('"tv_rc": "([^"]*)"'), "1.2")
U.eq("touch size", st:match('"touch": %[([^%]]*)%]'), "1000.0, 1000.0")
U.eq("interests", st:match('"interests": %[([^%]]*)%]'), '"SystemStatus", "TVSystemStatus", "_iMC"')

-- 4. Commands
local function after_cmd() E.run_until(function() return false end, 0.6) return state() end
c:press(Companion.HID.Select)
U.eq("select pressed", after_cmd():match('"latest_button": "([^"]*)"'), "select")
c:hid(Companion.HID.Menu, true); E.run_until(function() return false end, 0.3); c:hid(Companion.HID.Menu, false)
U.eq("menu pressed", after_cmd():match('"latest_button": "([^"]*)"'), "menu")
c:launch("com.netflix.Netflix")
U.eq("launch app", after_cmd():match('"active_app": "([^"]*)"'), "com.netflix.Netflix")
c:skip(-10)
U.eq("skip back", tonumber(after_cmd():match('"duration": ([%d%.]+)')), 0)
c:skip(30)
U.eq("skip forward", tonumber(after_cmd():match('"duration": ([%d%.]+)')), 30)
c:sleep()
U.eq("sleep", after_cmd():match('"powered_on": (%a+)'), "false")
c:wake()
U.eq("wake", after_cmd():match('"powered_on": (%a+)'), "true")
-- push event
io.open(STATE .. ".cmd", "w"):write("sleep"):close()
U.eq("power push event", E.run_until(function() return power == 1 end, 3), true)
os.remove(STATE .. ".cmd")
c:set_volume(40)
local vol
c.on_volume = function(v) vol = v end
U.eq("volume feedback", E.run_until(function() return vol ~= nil end, 3) and math.floor(vol + 0.5), 40)
c:disconnect()

-- 5. The fake device checked our signatures (pair-setup M5, pair-verify M3)
E.run_until(function() return false end, 0.5)
local function check(name) return tonumber(state():match('"' .. name .. '": (%d+)')) end
U.eq("device accepted our pair-setup signature", check("setup_sig_ok"), 1)
U.eq("device accepted our pair-verify signature", check("verify_sig_ok") >= 1, true)
U.eq("no bad signatures seen", check("setup_sig_bad") + check("verify_sig_bad"), 0)

-- 6. Tampered credentials are rejected on both sides
local good = Companion.parse_credentials(creds)
local function try(mod)
  local cr = {}
  for k, v in pairs(good) do cr[k] = v end
  mod(cr)
  local cx = Companion.new(E, lib, { host = "127.0.0.1", port = port, name = "x", credentials = Companion.format_credentials(cr) })
  local detail
  cx.on_state = function(st, d) if st == "auth_failed" then detail = d end end
  cx:connect()
  E.run_until(function() return cx.state == "auth_failed" or cx.state == "connected" end, 30)
  local st = cx.state
  cx:disconnect()
  E.run_until(function() return false end, 0.5)   -- the fake device writes its state every 0.2 s
  return st, tostring(detail)
end
local function flip(b) return string.char(b:byte(1) ~ 1) .. b:sub(2) end
local st, d = try(function(cr) cr.ltsk = flip(cr.ltsk) end)
U.eq("wrong own key: refused by the device", st, "auth_failed")
U.eq("wrong own key: message says pair again", d:find("press PAIR", 1, true) ~= nil, true)
U.eq("device saw the bad verify signature", check("verify_sig_bad"), 1)
st, d = try(function(cr) cr.client_id = "00000000-0000-0000-0000-000000000000" end)
U.eq("unknown remote id: refused by the device", st, "auth_failed")
E.run_until(function() return false end, 0.5)
U.eq("device saw the unknown remote", check("verify_unknown_client"), 1)
st, d = try(function(cr) cr.ltpk = flip(cr.ltpk) end)
U.eq("wrong Apple TV key: refused by us", st, "auth_failed")
U.eq("wrong Apple TV key: reason", d, "Apple TV signature is not valid – pair again")
st, d = try(function(cr) cr.atv_id = "someone-else" end)
U.eq("other Apple TV id: refused by us", st, "auth_failed")
st = try(function() end)
U.eq("good credentials still work", st, "connected")
U.done()
