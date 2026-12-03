-- Nikita Visual Arts – nikitavisual.art
-- Runtime of the Apple TV IP Control plugin (runs on the Core).
-- The modules SHA, CP, CURVE, BIG, SRP, OPACK, RNG and Companion are
-- defined above this block by the build script.

print(string.format("%s Apple TV IP Control %s – %s", BrandName, PluginInfo.Version, BrandSite))

local P = {
  port = Properties["Default Port"].Value,
  name = Properties["Remote Name"].Value,
  skip = Properties["Skip Seconds"].Value,
  health = Properties["Health Check (s)"].Value,
  retry = Properties["Reconnect Delay (s)"].Value,
  slice = Properties["CPU Slice (ms)"].Value / 1000,
  debug = Properties["Debug"].Value,
}
if not P.name or P.name == "" then P.name = "Q-SYS" end

local function log(msg) print("[Apple TV] " .. msg) end
local function dbg(msg) if P.debug then print("[Apple TV] " .. msg) end end

-- ------------------------------------------------------------------
-- Native helpers when the firmware offers them
-- ------------------------------------------------------------------
if Crypto and Crypto.Digest then
  if SHA.try_native(function(d) return Crypto.Digest("sha512", d) end) then
    dbg("Using the Core's SHA-512")
  end
end
local native_random = nil
if Crypto and Crypto.GetRandomBytes then
  native_random = function(n) return Crypto.GetRandomBytes(n) end
end
RNG.init(SHA, CP, native_random)
dbg("Random source: " .. (RNG.native_used() and "Core + mixed pool" or "mixed pool"))

local lib = { sha = SHA, cp = CP, curve = CURVE, srp = SRP, opack = OPACK }
Companion.SLICE = P.slice

-- ------------------------------------------------------------------
-- Host environment for the Companion client (TcpSocket + Timer)
-- ------------------------------------------------------------------
local now = (Timer and Timer.Now) and Timer.Now or function() return 0 end

local env = {}
env.clock = (os and os.clock) or now   -- time source for slicing heavy work
env.random = RNG.bytes
env.log = log
env.debug = dbg

function env.after(sec, fn)
  local h = { alive = true }
  function h:cancel() self.alive = false end
  Timer.CallAfter(function() if h.alive then h.alive = false; fn() end end, sec)
  return h
end

function env.tcp()
  local s = {}
  local sock = TcpSocket.New()
  sock.ReadTimeout = 0
  sock.WriteTimeout = 0
  sock.ReconnectTimeout = 0      -- the plugin decides when to reconnect
  local closed = false
  local function closed_with(reason)
    if closed then return end
    closed = true
    pcall(function() sock:Disconnect() end)
    if s.on_close then s.on_close(reason) end
  end
  sock.EventHandler = function(_, evt, err)
    if closed then return end
    if evt == TcpSocket.Events.Connected then
      if s.on_connect then s.on_connect() end
    elseif evt == TcpSocket.Events.Data then
      local data = sock:Read(sock.BufferLength)
      while data and #data > 0 do
        if s.on_data then s.on_data(data) end
        if closed then return end
        if sock.BufferLength > 0 then data = sock:Read(sock.BufferLength) else data = nil end
      end
    elseif evt == TcpSocket.Events.Closed then
      closed_with("closed by the Apple TV")
    elseif evt == TcpSocket.Events.Error then
      closed_with("network error: " .. tostring(err))
    elseif evt == TcpSocket.Events.Timeout then
      closed_with("timeout")
    end
  end
  function s:connect(host, port)
    local ok, e = pcall(function() sock:Connect(host, port) end)
    if not ok then env.after(0, function() closed_with("connect failed: " .. tostring(e)) end) end
  end
  function s:send(data)
    local ok, e = pcall(function() sock:Write(data) end)
    if not ok then closed_with("write failed: " .. tostring(e)) end
  end
  function s:close()
    closed = true
    pcall(function() sock:Disconnect() end)
  end
  s.sock = sock
  return s
end

-- ------------------------------------------------------------------
-- Status helpers
-- ------------------------------------------------------------------
local STATUS_OK, STATUS_WARN, STATUS_FAULT, STATUS_MISSING, STATUS_INIT = 0, 1, 2, 4, 5

local function set_status(level, text)
  Controls.Status.Value = level
  Controls.Status.String = text
end

local function message(text)
  Controls.Message.String = text or ""
end

-- ------------------------------------------------------------------
-- Pairing storage: embedded secret storage + encrypted media file
-- ------------------------------------------------------------------
local Store = {}

local function secret_ctl()
  local comp = rawget(_G, "SecretStorage")
  if not comp and Component and Component.New then
    local ok, c = pcall(Component.New, "SecretStorage")
    if ok then comp = c end
  end
  if not comp then return nil end
  local ok, ctl = pcall(function() return comp["text.1"] end)
  if ok then return ctl end
  return nil
end

local function core_key()
  local id = "no-locking-id"
  if System and System.LockingId then
    local ok, v = pcall(function() return System.LockingId end)
    if ok and v then id = tostring(v) end
  end
  return SHA.sha512("Nikita Visual Arts – Apple TV pairing – " .. id):sub(1, 32)
end

local function media_path(ip)
  return "media/NikitaAppleTV/pairing-" .. tostring(ip):gsub("[^%w]", "_") .. ".dat"
end

-- record: { creds, rp_id, device_id, name, ip, port }
local function encode_record(r)
  return table.concat({ "NVA1", r.creds or "", r.rp_id or "", r.device_id or "", (r.name or ""):gsub("[|\r\n]", " "), r.ip or "", tostring(r.port or "") }, "|")
end

local function decode_record(s)
  if type(s) ~= "string" then return nil end
  local f = {}
  for part in (s .. "|"):gmatch("([^|]*)|") do f[#f + 1] = part end
  if f[1] ~= "NVA1" or not Companion.parse_credentials(f[2]) then return nil end
  return { creds = f[2], rp_id = f[3], device_id = f[4], name = f[5], ip = f[6], port = tonumber(f[7]) }
end

function Store.save(r)
  local data = encode_record(r)
  local ctl = secret_ctl()
  if ctl then pcall(function() ctl.String = data end) end
  -- encrypted copy in media/ (survives a redeploy of the design)
  local ok, err = pcall(function()
    if dir and dir.create then pcall(dir.create, "media/NikitaAppleTV") end
    local nonce = RNG.bytes(12)
    local blob = nonce .. CP.seal(core_key(), nonce, data, "NVA1")
    local f = io.open(media_path(r.ip), "w")
    if not f then error("cannot open file") end
    f:write(Companion.hex(blob))
    f:close()
  end)
  if not ok then dbg("Pairing file not written: " .. tostring(err)) end
  dbg("Pairing saved" .. (ctl and " (secret storage" or " (no secret storage") .. (ok and " + media file)" or ")"))
end

function Store.load(ip)
  local ctl = secret_ctl()
  if ctl then
    local ok, s = pcall(function() return ctl.String end)
    local r = ok and decode_record(s)
    if r then return r, "secret storage" end
  end
  if ip and ip ~= "" then
    local ok, r = pcall(function()
      local f = io.open(media_path(ip), "r")
      if not f then return nil end
      local h = f:read("a")
      f:close()
      local blob = Companion.unhex((h or ""):gsub("%s", ""))
      local plain = CP.open(core_key(), blob:sub(1, 12), blob:sub(13), "NVA1")
      return decode_record(plain)
    end)
    if ok and r then return r, "media file" end
  end
  return nil
end

function Store.remove_file(ip)
  if ip and ip ~= "" and os and os.remove then pcall(os.remove, media_path(ip)) end
end

function Store.clear(...)
  local ctl = secret_ctl()
  if ctl then pcall(function() ctl.String = "" end) end
  for _, a in ipairs({ ... }) do Store.remove_file(a) end
end

-- ------------------------------------------------------------------
-- Connection manager
-- ------------------------------------------------------------------
local S = {
  record = nil,       -- stored pairing
  client = nil,
  retry_handle = nil,
  health_timer = nil,
  pairing = false,
  power = nil,        -- 1 asleep, 2 screensaver, 3 awake
  apps = {},
  failures = 0,
  vol_from_device = false,
}

local function ip() return (Controls.IPAddress.String or ""):gsub("^%s+", ""):gsub("%s+$", "") end
local function port()
  local p = tonumber(Controls.Port.String)
  if not p or p < 1 or p > 65535 then p = P.port end
  return math.floor(p)
end

local function random_hex(n) return Companion.hex(RNG.bytes(n)) end
local function random_mac()
  local b = { RNG.bytes(6):byte(1, 6) }
  b[1] = (b[1] | 0x02) & 0xFE
  local t = {}
  for i = 1, 6 do t[i] = string.format("%02X", b[i]) end
  return table.concat(t, ":")
end

local function update_power_ui()
  local st = S.power
  Controls.PowerState.Boolean = (st == 2 or st == 3)
  local text = ({ [1] = "Off (asleep)", [2] = "On (screensaver)", [3] = "On", [4] = "On (idle)" })[st or 0] or "Unknown"
  Controls.PowerText.String = text
end

local function update_apps_ui()
  local names = {}
  for i, a in ipairs(S.apps) do names[i] = a.name end
  Controls.AppList.Choices = names
  for i = 1, APP_BUTTONS do
    local a = S.apps[i]
    local b = Controls["AppButton" .. i]
    b.Legend = a and a.name or ""
    b.IsDisabled = (a == nil)
    Controls["AppName" .. i].String = a and a.name or ""
  end
end

local function cancel_retry()
  if S.retry_handle then S.retry_handle:cancel(); S.retry_handle = nil end
end

local connect_now   -- forward declaration

-- Deferred connect (start-up, after pairing): never cuts into a pairing
-- that the user started in the meantime.
local function connect_later(sec)
  env.after(sec, function() if not S.pairing then connect_now() end end)
end


local function schedule_retry(delay)
  cancel_retry()
  if Controls.Connect.Boolean ~= true or S.pairing then return end
  if not S.record or ip() == "" then return end
  delay = delay or math.min(P.retry * (2 ^ math.min(S.failures, 3)), 60)
  dbg(string.format("Reconnecting in %d s", delay))
  S.retry_handle = env.after(delay, function()
    S.retry_handle = nil
    connect_now()
  end)
end

local function on_state(state, detail)
  dbg("State: " .. state .. (detail and (" – " .. tostring(detail)) or ""))
  local connected = (state == "connected")
  Controls.Connected.Boolean = connected
  Controls.WaitingForPin.Boolean = (state == "pairing_wait_pin")
  if state == "connecting" then
    set_status(STATUS_INIT, "Connecting to " .. tostring(detail))
  elseif state == "verifying" or state == "starting" then
    set_status(STATUS_INIT, (state == "verifying") and "Verifying pairing…" or "Starting session…")
  elseif state == "connected" then
    S.failures = 0
    set_status(STATUS_OK, "Connected" .. ((S.record and S.record.name ~= "") and (" – " .. S.record.name) or ""))
    message("")
  elseif state == "pairing_start" then
    set_status(STATUS_INIT, "Pairing: asking the Apple TV for a PIN…")
  elseif state == "pairing_wait_pin" then
    set_status(STATUS_WARN, "Pairing: enter the PIN shown on the TV")
    message("A 4-digit PIN is shown on the TV. Type it and press OK.")
  elseif state == "pairing" then
    set_status(STATUS_INIT, "Pairing: checking the PIN (this can take a few seconds)…")
    message("Checking the PIN…")
  elseif state == "paired" then
    set_status(STATUS_OK, "Paired – connecting…")
    message("Paired" .. (detail and (" with " .. tostring(detail)) or "") .. ".")
  elseif state == "need_pairing" then
    set_status(STATUS_WARN, "Not paired – press PAIR")
    message("Press PAIR to pair with the Apple TV.")
  elseif state == "auth_failed" then
    if S.pairing then
      S.pairing = false
      set_status(STATUS_FAULT, "Pairing failed: " .. tostring(detail))
      message("Pairing failed: " .. tostring(detail) .. ". Press PAIR to try again.")
      Controls.PIN.String = ""
      schedule_retry(P.retry)
    else
      S.failures = S.failures + 1
      set_status(STATUS_FAULT, "Not connected: " .. tostring(detail))
      message(tostring(detail))
      schedule_retry()
    end
  elseif state == "disconnected" then
    if S.pairing then
      S.pairing = false
      set_status(STATUS_FAULT, "Pairing interrupted: " .. tostring(detail))
      message("Pairing was interrupted. Press PAIR to try again.")
      schedule_retry(P.retry)
    elseif Controls.Connect.Boolean then
      S.failures = S.failures + 1
      set_status(STATUS_FAULT, "Not reachable – " .. tostring(detail))
      message("Apple TV not reachable – check that it is powered and on the network.")
      schedule_retry()
    else
      set_status(STATUS_MISSING, "Disconnected")
    end
  end
end

local function new_client(credentials)
  local rec = S.record or {}
  local c = Companion.new(env, lib, {
    host = ip(), port = port(), name = P.name, model = "iPhone10,6",
    credentials = credentials, rp_id = rec.rp_id, device_id = rec.device_id,
  })
  c.on_state = function(st, d)
    if S.client ~= c then return end
    on_state(st, d)
  end
  c.on_power = function(st)
    if S.client ~= c then return end
    S.power = st
    update_power_ui()
  end
  c.on_apps = function(list)
    if S.client ~= c then return end
    S.apps = list
    update_apps_ui()
    dbg(#list .. " apps")
  end
  c.on_flags = function(f)
    if S.client ~= c then return end
    local has = (f & Companion.MCF.Volume) ~= 0
    Controls.VolumeAvailable.Boolean = has
  end
  c.on_volume = function(v)
    if S.client ~= c then return end
    S.vol_from_device = true
    Controls.VolumeLevel.Value = v
    S.vol_from_device = false
  end
  c.on_paired = function(creds, info)
    if S.client ~= c then return end
    local rec2 = {
      creds = creds,
      rp_id = random_hex(6),
      device_id = random_mac(),
      name = type(info) == "table" and info.name and tostring(info.name) or "Apple TV",
      ip = ip(), port = port(),
    }
    S.record = rec2
    Store.save(rec2)
    Controls.Paired.Boolean = true
    Controls.DeviceName.String = rec2.name
    S.pairing = false
    Controls.PIN.String = ""
    connect_later(0.5)
  end
  return c
end

connect_now = function()
  cancel_retry()
  if S.client then
    -- detach first: closing our own old connection is not a failure
    local old = S.client
    S.client = nil
    old:disconnect("reconnect")
    Controls.Connected.Boolean = false
    Controls.WaitingForPin.Boolean = false
    if S.pairing then
      S.pairing = false
      Controls.PIN.String = ""
      message("Pairing was cancelled. Press PAIR to try again.")
    end
  end
  if ip() == "" then
    set_status(STATUS_MISSING, "Enter the Apple TV IP address")
    return
  end
  if not S.record then
    set_status(STATUS_WARN, "Not paired – press PAIR")
    message("Press PAIR to pair with the Apple TV.")
    return
  end
  if Controls.Connect.Boolean ~= true then
    set_status(STATUS_MISSING, "Connection is off")
    return
  end
  S.client = new_client(S.record.creds)
  S.client:connect("verify")
end

local function disconnect_all(text)
  cancel_retry()
  if S.client then
    local c = S.client
    S.client = nil
    c:disconnect(text)
  end
  Controls.Connected.Boolean = false
  Controls.WaitingForPin.Boolean = false
  S.pairing = false
end

local function start_pairing()
  if ip() == "" then
    set_status(STATUS_MISSING, "Enter the Apple TV IP address first")
    return
  end
  disconnect_all("pairing")
  S.pairing = true
  Controls.PIN.String = ""
  S.client = new_client(nil)
  S.client:pair_start()
end

local function submit_pin()
  local pin = (Controls.PIN.String or ""):gsub("%D", "")
  if not S.pairing or not S.client then
    message("Press PAIR first, then enter the PIN shown on the TV.")
    return
  end
  if #pin ~= 4 then
    message("The PIN has 4 digits.")
    return
  end
  S.client:pair_pin(pin)
end

local function client_ready()
  return S.client and S.client.state == "connected"
end

-- Health check: the Apple TV must answer a request regularly.
S.health_timer = Timer.New()
S.health_timer.EventHandler = function()
  if client_ready() then
    S.client:fetch_power(function(alive)
      if not alive and S.client then
        log("No answer from the Apple TV – reconnecting")
        S.client:disconnect("no answer")
      end
    end)
  end
end
S.health_timer:Start(P.health)

-- ------------------------------------------------------------------
-- Discovery (mDNS, needs QSC's "mdnsclient" module in the design)
-- ------------------------------------------------------------------
local Disc = { found = {}, list = {} }

local function add_device(name, addr, p)
  if not addr or addr == "" then return end
  p = tonumber(p) or P.port
  local key = addr
  local entry = Disc.found[key]
  if not entry then
    entry = { name = name or addr, ip = addr, port = p }
    Disc.found[key] = entry
    Disc.list[#Disc.list + 1] = entry
  else
    if name and name ~= "" then entry.name = name end
    if p then entry.port = p end
  end
  local choices = {}
  for i, e in ipairs(Disc.list) do choices[i] = string.format("%s – %s:%d", e.name, e.ip, e.port) end
  Controls.Devices.Choices = choices
end

local function discover()
  local ok, mdnsclient = pcall(require, "mdnsclient")
  if not ok or type(mdnsclient) ~= "table" then
    set_status(STATUS_WARN, "Discovery needs the mdnsclient module – enter the IP address")
    message("Discovery uses QSC's mdnsclient module (Q-SYS Library → install it in Design Resources). Without it, enter the Apple TV IP address; the port is usually 49153.")
    return
  end
  Disc.found, Disc.list = {}, {}
  Controls.Devices.Choices = {}
  local ok2, err = pcall(function()
    if not Disc.client then
      Disc.client = mdnsclient.New()
      Disc.client.EventHandler = function(data)
        if type(data) ~= "table" or data.Error then return end
        local name
        for _, r in ipairs(data.Records or {}) do
          local v = type(r.Value) == "string" and r.Value or ""
          local n = v:match("^(.-)%._companion%-link%._tcp") or (tostring(r.Name or "")):match("^(.-)%._companion%-link%._tcp")
          if n and n ~= "" then name = n end
        end
        local addr = data.IPV4
        if type(addr) == "table" then addr = addr[1] end
        if name or (data.Port and addr) then add_device(name, addr, data.Port) end
      end
      Disc.client:Open()
    end
    Disc.client:Send("_companion-link._tcp.local")
  end)
  if ok2 then
    set_status(STATUS_INIT, "Searching for Apple TVs…")
    env.after(4, function()
      if #Disc.list == 0 then
        set_status(STATUS_WARN, "No Apple TV found – enter the IP address")
      else
        set_status(STATUS_OK, #Disc.list .. " device(s) found – pick one")
      end
    end)
  else
    set_status(STATUS_WARN, "Discovery failed – enter the IP address")
    dbg("mDNS error: " .. tostring(err))
  end
end

-- ------------------------------------------------------------------
-- Control handlers
-- ------------------------------------------------------------------
local function guard(fn)
  return function(ctl)
    local ok, err = pcall(fn, ctl)
    if not ok then log("Error: " .. tostring(err)) end
  end
end

local function need_connection()
  if client_ready() then return true end
  dbg("Command ignored: not connected")
  return false
end

Controls.IPAddress.EventHandler = guard(function()
  local rec = Store.load(ip()) or S.record
  if rec and ip() ~= "" and rec.ip ~= ip() then
    -- keep the pairing: the Apple TV may simply have a new address
    local old = rec.ip
    rec.ip = ip()
    Store.save(rec)
    Store.remove_file(old)
  end
  S.record = rec
  connect_now()
end)

Controls.Port.EventHandler = guard(function() connect_now() end)

Controls.Connect.EventHandler = guard(function(ctl)
  if ctl.Boolean then connect_now() else
    disconnect_all("connection turned off")
    set_status(STATUS_MISSING, "Connection is off")
  end
end)

Controls.Discover.EventHandler = guard(discover)

Controls.Devices.EventHandler = guard(function(ctl)
  local sel = ctl.String or ""
  for _, e in ipairs(Disc.list) do
    if sel == string.format("%s – %s:%d", e.name, e.ip, e.port) then
      Controls.IPAddress.String = e.ip
      Controls.Port.String = tostring(e.port)
      if S.record then
        local old = S.record.ip
        S.record.ip, S.record.port = e.ip, e.port
        Store.save(S.record)
        if old ~= e.ip then Store.remove_file(old) end
      end
      connect_now()
      return
    end
  end
end)

Controls.Pair.EventHandler = guard(start_pairing)

Controls.Unpair.EventHandler = guard(function()
  disconnect_all("pairing removed")
  Store.clear(ip(), S.record and S.record.ip)
  S.record = nil
  S.apps = {}
  update_apps_ui()
  Controls.Paired.Boolean = false
  Controls.DeviceName.String = ""
  set_status(STATUS_WARN, "Pairing removed – press PAIR")
  message("The pairing was removed from the Core. To remove it on the Apple TV too: Settings → Remotes and Devices → Remote App and Devices.")
end)

Controls.PIN.EventHandler = guard(function(ctl)
  local pin = (ctl.String or ""):gsub("%D", "")
  if #pin == 4 then submit_pin() end
end)

for d = 0, 9 do
  Controls["PinKey" .. d].EventHandler = guard(function()
    local pin = (Controls.PIN.String or ""):gsub("%D", "")
    if #pin >= 4 then pin = "" end
    pin = pin .. d
    Controls.PIN.String = pin
    if #pin == 4 then submit_pin() end
  end)
end
Controls.PinBack.EventHandler = guard(function()
  local pin = (Controls.PIN.String or ""):gsub("%D", "")
  Controls.PIN.String = pin:sub(1, -2)
end)
Controls.PinEnter.EventHandler = guard(submit_pin)

-- Remote keys: press = down, release = up.
for _, k in ipairs(REMOTE_KEYS) do
  local code = k.code
  Controls[k.name].EventHandler = guard(function(ctl)
    if not need_connection() then return end
    S.client:hid(code, ctl.Boolean)
  end)
end

-- Power
Controls.PowerOn.EventHandler = guard(function()
  if not need_connection() then return end
  S.client:wake()
  env.after(1.5, function() if client_ready() then S.client:fetch_power() end end)
end)
Controls.PowerOff.EventHandler = guard(function()
  if not need_connection() then return end
  S.client:sleep()
  env.after(1.5, function() if client_ready() then S.client:fetch_power() end end)
end)
Controls.PowerToggle.EventHandler = guard(function()
  if not need_connection() then return end
  if S.power == 1 then S.client:wake() else S.client:sleep() end
  env.after(1.5, function() if client_ready() then S.client:fetch_power() end end)
end)

-- Transport
local MCC = Companion.MCC
Controls.Play.EventHandler = guard(function() if need_connection() then S.client:mcc(MCC.Play) end end)
Controls.Pause.EventHandler = guard(function() if need_connection() then S.client:mcc(MCC.Pause) end end)
Controls.Next.EventHandler = guard(function() if need_connection() then S.client:mcc(MCC.NextTrack) end end)
Controls.Previous.EventHandler = guard(function() if need_connection() then S.client:mcc(MCC.PreviousTrack) end end)
Controls.SkipForward.EventHandler = guard(function() if need_connection() then S.client:skip(P.skip) end end)
Controls.SkipBack.EventHandler = guard(function() if need_connection() then S.client:skip(-P.skip) end end)
Controls.SkipForward.Legend = "+" .. P.skip .. " s"
Controls.SkipBack.Legend = "−" .. P.skip .. " s"

-- Volume level
Controls.VolumeLevel.EventHandler = guard(function(ctl)
  if S.vol_from_device then return end
  if need_connection() then S.client:set_volume(ctl.Value) end
end)

-- Apps
local function launch(i)
  local a = S.apps[i]
  if not a then return end
  if not need_connection() then return end
  dbg("Launch " .. a.id)
  S.client:launch(a.id)
end
for i = 1, APP_BUTTONS do
  Controls["AppButton" .. i].EventHandler = guard(function() launch(i) end)
end
Controls.AppList.EventHandler = guard(function(ctl)
  for i, a in ipairs(S.apps) do
    if a.name == ctl.String then launch(i) return end
  end
end)
Controls.RefreshApps.EventHandler = guard(function()
  if need_connection() then S.client:fetch_apps() end
end)
Controls.LaunchURL.EventHandler = guard(function(ctl)
  local u = ctl.String or ""
  if u ~= "" and need_connection() then S.client:launch(u) end
end)

-- ------------------------------------------------------------------
-- Start
-- ------------------------------------------------------------------
do
  Controls.Connected.Boolean = false
  Controls.WaitingForPin.Boolean = false
  Controls.VolumeAvailable.Boolean = false
  if Controls.Port.String == "" then Controls.Port.String = tostring(P.port) end
  update_power_ui()
  update_apps_ui()
  local rec, where = Store.load(ip())
  S.record = rec
  Controls.Paired.Boolean = rec ~= nil
  Controls.DeviceName.String = rec and rec.name or ""
  if rec then
    dbg("Pairing loaded from " .. tostring(where))
    if ip() == "" and rec.ip and rec.ip ~= "" then Controls.IPAddress.String = rec.ip end
  end
  if not coroutine or not coroutine.create then
    log("Lua coroutines are not available: pairing maths will run in one step")
  end
  connect_later(0.2)
end
