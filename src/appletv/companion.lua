-- Nikita Visual Arts – nikitavisual.art
-- Apple TV "Companion Link" client: framing, pair-setup (PIN), pair-verify,
-- encrypted OPACK session, remote keys, media control, apps and power state.
--
-- Host independent. The host passes an `env` table:
--   env.tcp()            -> socket object with :connect(host, port), :send(data),
--                           :close(); and fields on_connect(), on_data(bytes),
--                           on_close(reason) that the client sets.
--   env.after(sec, fn)   -> calls fn once after sec seconds; returns a handle
--                           with :cancel().
--   env.clock()          -> seconds (float), used for timeouts and time slices.
--   env.random(n)        -> n random bytes.
--   env.log(msg), env.debug(msg)
-- and the crypto modules in `lib` (sha, cp, curve, srp, opack).

local Companion = {}
Companion.__index = Companion

local FRAME = { PS_Start = 3, PS_Next = 4, PV_Start = 5, PV_Next = 6, U_OPACK = 7, E_OPACK = 8, P_OPACK = 9 }
Companion.FRAME = FRAME

Companion.HID = {
  Up = 1, Down = 2, Left = 3, Right = 4, Menu = 5, Select = 6, Home = 7,
  VolumeUp = 8, VolumeDown = 9, Siri = 10, Screensaver = 11, Sleep = 12, Wake = 13,
  PlayPause = 14, ChannelUp = 15, ChannelDown = 16, Guide = 17, PageUp = 18, PageDown = 19,
}

Companion.MCC = { Play = 1, Pause = 2, NextTrack = 3, PreviousTrack = 4, GetVolume = 5, SetVolume = 6, SkipBy = 7 }

Companion.MCF = { Play = 0x1, Pause = 0x2, NextTrack = 0x4, PreviousTrack = 0x8, FastForward = 0x10,
  Rewind = 0x20, Volume = 0x100, SkipForward = 0x200, SkipBackward = 0x400 }

local TLV_ERRORS = { [1] = "unknown error", [2] = "wrong PIN (authentication failed)", [3] = "try again later (back-off)",
  [4] = "the Apple TV has too many paired devices", [5] = "too many attempts, restart pairing", [6] = "pairing unavailable",
  [7] = "the Apple TV is busy pairing with another device" }

local REQUEST_TIMEOUT = 6
local SLICE = 0.04        -- seconds of crypto work per time slice

local function hex(s) return (s:gsub(".", function(c) return string.format("%02x", c:byte()) end)) end
local function unhex(h) return (h:gsub("..", function(x) return string.char(tonumber(x, 16)) end)) end
Companion.hex, Companion.unhex = hex, unhex

local function uuid(rand)
  local b = { rand(16):byte(1, 16) }
  b[7] = (b[7] & 0x0f) | 0x40
  b[9] = (b[9] & 0x3f) | 0x80
  local h = {}
  for i = 1, 16 do h[i] = string.format("%02X", b[i]) end
  local s = table.concat(h)
  return s:sub(1, 8) .. "-" .. s:sub(9, 12) .. "-" .. s:sub(13, 16) .. "-" .. s:sub(17, 20) .. "-" .. s:sub(21, 32)
end

-- Credentials string, same layout as the open-source tools use:
-- ltpk:ltsk:atv_id:client_id (hex).
function Companion.parse_credentials(s)
  if type(s) ~= "string" then return nil end
  local a, b, c, d = s:match("^(%x+):(%x+):(%x+):(%x+)$")
  if not a or #a ~= 64 or #b ~= 64 then return nil end
  return { ltpk = unhex(a), ltsk = unhex(b), atv_id = unhex(c), client_id = unhex(d) }
end

function Companion.format_credentials(c)
  return hex(c.ltpk) .. ":" .. hex(c.ltsk) .. ":" .. hex(c.atv_id) .. ":" .. hex(c.client_id)
end

function Companion.new(env, lib, opts)
  local self = setmetatable({}, Companion)
  self.env, self.lib, self.opts = env, lib, opts or {}
  self.O = lib.opack
  self.state = "idle"
  self.pending = {}
  self.xid = (string.unpack("<I2", env.random(2)))
  self.buffer = ""
  -- callbacks (host sets them)
  self.on_state = function() end
  self.on_paired = function() end
  self.on_event = function() end
  self.on_apps = function() end
  self.on_power = function() end
  self.on_flags = function() end
  self.on_volume = function() end
  return self
end

function Companion:log(msg) self.env.log(msg) end
function Companion:dbg(msg) if self.env.debug then self.env.debug(msg) end end

function Companion:set_state(state, detail)
  self.state = state
  self.on_state(state, detail)
end

-- ------------------------------------------------------------------
-- Heavy work in time slices (coroutine), so the host stays responsive.
-- ------------------------------------------------------------------
function Companion:run_heavy(fn, done)
  local env, lib = self.env, self.lib
  local slice_start = env.clock()
  local function hook()
    if coroutine.isyieldable() and env.clock() - slice_start > (Companion.SLICE or SLICE) then
      coroutine.yield()
    end
  end
  if not (coroutine and coroutine.create) then
    -- no coroutines on this host: run in one step
    local ok, r1, r2 = pcall(fn, function() end)
    env.after(0, function()
      if ok then done(true, r1, r2) else done(false, tostring(r1)) end
    end)
    return
  end
  local co = coroutine.create(function()
    lib.curve.step = hook
    local ok, r1, r2 = pcall(fn, hook)
    lib.curve.step = nil
    return ok, r1, r2
  end)
  local token = {}
  self.heavy = token
  local function resume()
    if self.heavy ~= token then return end   -- cancelled
    slice_start = env.clock()
    local ok, a, b, c = coroutine.resume(co)
    if not ok then
      lib.curve.step = nil
      self.heavy = nil
      done(false, tostring(a))
      return
    end
    if coroutine.status(co) == "dead" then
      self.heavy = nil
      if a then done(true, b, c) else done(false, tostring(b)) end
    else
      env.after(0.001, resume)
    end
  end
  resume()
end

-- ------------------------------------------------------------------
-- Connection and framing
-- ------------------------------------------------------------------
function Companion:connect(mode)
  self:close_socket()
  self.mode = mode or "verify"   -- "verify" (normal) or "pair"
  self.buffer = ""
  self.enc = nil
  self.pending = {}
  self.auth_cb = nil
  local sock = self.env.tcp()
  self.sock = sock
  sock.on_connect = function()
    if self.sock ~= sock then return end
    self:dbg("TCP connected")
    if self.mode == "pair" then self:ps_m1() else self:pv_m1() end
  end
  sock.on_data = function(data)
    if self.sock ~= sock then return end
    self.buffer = self.buffer .. data
    self:process_buffer()
  end
  sock.on_close = function(reason)
    if self.sock ~= sock then return end
    self.sock = nil
    self:fail_pending("connection closed")
    self.heavy = nil
    self:set_state("disconnected", reason or "connection closed")
  end
  self:set_state("connecting", self.opts.host .. ":" .. tostring(self.opts.port))
  sock:connect(self.opts.host, self.opts.port)
end

function Companion:close_socket()
  self.heavy = nil
  if self.sock then
    local s = self.sock
    self.sock = nil
    pcall(function() s:close() end)
  end
  self.enc = nil
end

function Companion:disconnect(reason)
  self:fail_pending("disconnected")
  self:close_socket()
  self:set_state("disconnected", reason or "disconnected")
end

function Companion:send_frame(ftype, payload)
  if not self.sock then return false end
  local len = #payload
  if self.enc and len > 0 then len = len + 16 end
  local header = string.char(ftype) .. string.pack(">I3", len)
  if self.enc and #payload > 0 then
    local nonce = string.pack("<I8I4", self.enc.out_n, 0)
    self.enc.out_n = self.enc.out_n + 1
    payload = self.lib.cp.seal(self.enc.out_key, nonce, payload, header)
  end
  self.sock:send(header .. payload)
  return true
end

local MAX_FRAME = 1048576   -- far above any real Companion message

function Companion:process_buffer()
  local sock = self.sock
  while sock and self.sock == sock and #self.buffer >= 4 do
    local ftype = self.buffer:byte(1)
    local len = string.unpack(">I3", self.buffer, 2)
    if len > MAX_FRAME then
      self:log("Invalid frame length – reconnecting")
      self:disconnect("invalid data from the Apple TV")
      return
    end
    if #self.buffer < 4 + len then return end
    local header = self.buffer:sub(1, 4)
    local payload = self.buffer:sub(5, 4 + len)
    self.buffer = self.buffer:sub(5 + len)
    local ok, err = pcall(self.handle_frame, self, ftype, header, payload)
    if not ok then self:log("Frame error: " .. tostring(err)) end
  end
end

function Companion:handle_frame(ftype, header, payload)
  if self.enc and #payload > 0 then
    local nonce = string.pack("<I8I4", self.enc.in_n, 0)
    self.enc.in_n = self.enc.in_n + 1
    local plain = self.lib.cp.open(self.enc.in_key, nonce, payload, header)
    if not plain then
      self:log("Decryption failed – reconnecting")
      self:disconnect("decryption failed")
      return
    end
    payload = plain
  end
  if ftype >= FRAME.PS_Start and ftype <= FRAME.PV_Next then
    local msg = self.O.unpack(payload)
    local cb = self.auth_cb
    self.auth_cb = nil
    if self.auth_timer then self.auth_timer:cancel(); self.auth_timer = nil end
    if cb then cb(msg) else self:dbg("Unexpected auth frame") end
  elseif ftype == FRAME.E_OPACK or ftype == FRAME.U_OPACK or ftype == FRAME.P_OPACK then
    local msg = self.O.unpack(payload)
    if type(msg) ~= "table" then return end
    self:handle_message(msg)
  else
    self:dbg("Ignoring frame type " .. ftype)
  end
end

-- ------------------------------------------------------------------
-- Auth exchange helpers
-- ------------------------------------------------------------------
function Companion:next_xid()
  local x = self.xid
  self.xid = (self.xid + 1) & 0xffffffff
  return x
end

function Companion:send_auth(ftype, plist, cb, timeout)
  local O = self.O
  plist[#plist + 1] = { "_x", self:next_xid() }
  self.auth_cb = cb
  if self.auth_timer then self.auth_timer:cancel() end
  self.auth_timer = self.env.after(timeout or REQUEST_TIMEOUT, function()
    self.auth_timer = nil
    if self.auth_cb == cb then
      self.auth_cb = nil
      self:auth_failed("no answer from the Apple TV")
    end
  end)
  self:send_frame(ftype, O.pack(O.dict(plist)))
end

function Companion:pairing_data(msg)
  local O = self.O
  if type(msg) ~= "table" or type(msg._pd) ~= "string" then return nil, "no pairing data" end
  local tlv = O.tlv_unpack(msg._pd)
  if tlv[O.TLV.Error] then
    local code = tlv[O.TLV.Error]:byte(1) or 1
    return nil, TLV_ERRORS[code] or ("error " .. code), code
  end
  return tlv
end

function Companion:auth_failed(reason)
  self:log("Authentication failed: " .. reason)
  self:close_socket()
  self:set_state("auth_failed", reason)
end

-- ------------------------------------------------------------------
-- Pair-setup (PIN shown on the TV)
-- ------------------------------------------------------------------
function Companion:pair_start()
  self.pair = nil
  self:connect("pair")
end

function Companion:ps_m1()
  local O, T = self.O, self.O.TLV
  self:set_state("pairing_start", "asking the Apple TV for a PIN")
  local pd = O.tlv_pack({ { T.Method, "\0" }, { T.SeqNo, "\1" } })
  self:send_auth(FRAME.PS_Start, { { "_pd", O.bytes(pd) }, { "_pwTy", 1 } }, function(msg)
    local tlv, err = self:pairing_data(msg)
    if not tlv then return self:auth_failed(err) end
    self.pair = { salt = tlv[T.Salt], B = tlv[T.PublicKey] }
    if not self.pair.salt or not self.pair.B then return self:auth_failed("bad pairing answer") end
    -- precompute our SRP key pair while the user reads the PIN
    self.pair.a = self.env.random(32)
    self:set_state("pairing_wait_pin", "enter the PIN shown on the TV")
    self:run_heavy(function(hook)
      return self.lib.srp.public(self.pair.a, hook)
    end, function(ok, A)
      if not self.pair then return end
      if not ok or type(A) ~= "string" then
        return self:auth_failed("SRP setup failed: " .. tostring(A))
      end
      self.pair.A = A
      if self.pair.pin_pending then
        local pin = self.pair.pin_pending
        self.pair.pin_pending = nil
        self:pair_pin(pin)
      end
    end)
  end, 30)
end

function Companion:pair_pin(pin)
  pin = tostring(pin or ""):gsub("%D", "")
  if self.state ~= "pairing_wait_pin" or not self.pair then
    self:log("PIN ignored: no pairing in progress")
    return false
  end
  if #pin ~= 4 then
    self:log("The PIN must have 4 digits")
    return false
  end
  if not self.pair.A then
    self.pair.pin_pending = pin
    return true
  end
  local O, T, lib = self.O, self.O.TLV, self.lib
  local p = self.pair
  self:set_state("pairing", "checking the PIN")
  local t0 = self.env.clock()
  self:run_heavy(function(hook)
    return lib.srp.client(pin, p.a, p.salt, p.B, p.A, hook)
  end, function(ok, r)
    if not ok or not r then return self:auth_failed("SRP failed: " .. tostring(r)) end
    self:dbg(string.format("SRP computed in %.2f s", self.env.clock() - t0))
    p.srp = r
    local pd = O.tlv_pack({ { T.SeqNo, "\3" }, { T.PublicKey, r.A }, { T.Proof, r.M1 } })
    self:send_auth(FRAME.PS_Next, { { "_pd", O.bytes(pd) }, { "_pwTy", 1 } }, function(msg)
      local tlv, err = self:pairing_data(msg)
      if not tlv then return self:auth_failed(err) end
      if tlv[T.Proof] ~= r.M2 then
        self:dbg("Device proof differs from the expected value (continuing)")
      end
      self:ps_m5()
    end, 30)
  end)
  return true
end

function Companion:ps_m5()
  local O, T, lib = self.O, self.O.TLV, self.lib
  local p = self.pair
  local K = p.srp.K
  self:run_heavy(function()
    local seed = self.env.random(32)
    local pub = lib.curve.ed25519_public(seed)
    local client_id = uuid(self.env.random)
    local x = lib.sha.hkdf(K, "Pair-Setup-Controller-Sign-Salt", "Pair-Setup-Controller-Sign-Info", 32)
    local sig = lib.curve.ed25519_sign(seed, x .. client_id .. pub, pub)
    local key = lib.sha.hkdf(K, "Pair-Setup-Encrypt-Salt", "Pair-Setup-Encrypt-Info", 32)
    return { seed = seed, pub = pub, client_id = client_id, sig = sig, key = key }
  end, function(ok, k)
    if not ok then return self:auth_failed("key generation failed: " .. tostring(k)) end
    p.keys = k
    local items = { { T.Identifier, k.client_id }, { T.PublicKey, k.pub }, { T.Signature, k.sig } }
    if self.opts.name and self.opts.name ~= "" then
      items[#items + 1] = { T.Name, O.pack(O.dict({ { "name", self.opts.name } })) }
    end
    local enc = lib.cp.seal(k.key, "\0\0\0\0PS-Msg05", O.tlv_pack(items))
    local pd = O.tlv_pack({ { T.SeqNo, "\5" }, { T.EncryptedData, enc } })
    self:send_auth(FRAME.PS_Next, { { "_pd", O.bytes(pd) }, { "_pwTy", 1 } }, function(msg)
      local tlv, err = self:pairing_data(msg)
      if not tlv then return self:auth_failed(err) end
      local plain = tlv[T.EncryptedData] and lib.cp.open(k.key, "\0\0\0\0PS-Msg06", tlv[T.EncryptedData])
      if not plain then return self:auth_failed("could not decrypt the Apple TV answer") end
      local inner = O.tlv_unpack(plain)
      local creds = { ltpk = inner[T.Identifier] and inner[T.PublicKey], ltsk = k.seed,
        atv_id = inner[T.Identifier], client_id = k.client_id }
      if not creds.ltpk or not creds.atv_id then return self:auth_failed("incomplete pairing answer") end
      local info = {}
      if inner[T.Name] then
        local okn, d = pcall(O.unpack, inner[T.Name])
        if okn and type(d) == "table" then info = d end
      end
      self.pair = nil
      self:log("Paired with " .. tostring(info.name or "Apple TV"))
      self.opts.credentials = Companion.format_credentials(creds)
      self:close_socket()
      self.on_paired(self.opts.credentials, info)
      self:set_state("paired", info.name)
    end, 30)
  end)
end

-- ------------------------------------------------------------------
-- Pair-verify (every connection) and session start
-- ------------------------------------------------------------------
function Companion:pv_m1()
  local creds = Companion.parse_credentials(self.opts.credentials)
  if not creds then
    self:close_socket()
    self:set_state("need_pairing", "not paired")
    return
  end
  self.creds = creds
  local O, T, lib = self.O, self.O.TLV, self.lib
  self:set_state("verifying", "checking pairing")
  self:run_heavy(function()
    local priv = self.env.random(32)
    return { priv = priv, pub = lib.curve.x25519_base(priv) }
  end, function(ok, kp)
    if not ok then return self:auth_failed(tostring(kp)) end
    local pd = O.tlv_pack({ { T.SeqNo, "\1" }, { T.PublicKey, kp.pub } })
    self:send_auth(FRAME.PV_Start, { { "_pd", O.bytes(pd) }, { "_auTy", 4 } }, function(msg)
      local tlv, err, code = self:pairing_data(msg)
      if not tlv then
        if code == 2 then return self:auth_failed("pairing was removed on the Apple TV – pair again") end
        return self:auth_failed(err)
      end
      local spub, enc = tlv[T.PublicKey], tlv[T.EncryptedData]
      if not spub or not enc then return self:auth_failed("bad verify answer") end
      self:pv_m3(kp, spub, enc)
    end)
  end)
end

function Companion:pv_m3(kp, spub, enc)
  local O, T, lib, creds = self.O, self.O.TLV, self.lib, self.creds
  self:run_heavy(function()
    local shared = lib.curve.x25519(kp.priv, spub)
    local key = lib.sha.hkdf(shared, "Pair-Verify-Encrypt-Salt", "Pair-Verify-Encrypt-Info", 32)
    local plain = lib.cp.open(key, "\0\0\0\0PV-Msg02", enc)
    if not plain then return { err = "could not decrypt the verify answer" } end
    local inner = O.tlv_unpack(plain)
    local ident, sig = inner[T.Identifier], inner[T.Signature]
    if ident ~= creds.atv_id then return { err = "this is not the paired Apple TV – pair again", repair = true } end
    if not lib.curve.ed25519_verify(creds.ltpk, spub .. ident .. kp.pub, sig or "") then
      return { err = "Apple TV signature is not valid – pair again", repair = true }
    end
    local my_sig = lib.curve.ed25519_sign(creds.ltsk, kp.pub .. creds.client_id .. spub)
    local reply = lib.cp.seal(key, "\0\0\0\0PV-Msg03",
      O.tlv_pack({ { T.Identifier, creds.client_id }, { T.Signature, my_sig } }))
    return {
      reply = reply,
      out_key = lib.sha.hkdf(shared, "", "ClientEncrypt-main", 32),
      in_key = lib.sha.hkdf(shared, "", "ServerEncrypt-main", 32),
    }
  end, function(ok, r)
    if not ok then return self:auth_failed(tostring(r)) end
    if r.err then return self:auth_failed(r.err) end
    local pd = O.tlv_pack({ { T.SeqNo, "\3" }, { T.EncryptedData, r.reply } })
    self:send_auth(FRAME.PV_Next, { { "_pd", O.bytes(pd) } }, function(msg)
      local tlv, err, code = self:pairing_data(msg)
      if not tlv then
        -- At this step the Apple TV checks that it knows this remote: an
        -- authentication error means the pairing was removed on the Apple TV.
        if code == 2 then return self:auth_failed("the Apple TV no longer accepts this pairing (removed on the Apple TV?) – press PAIR") end
        return self:auth_failed(err)
      end
      self.enc = { out_key = r.out_key, in_key = r.in_key, out_n = 0, in_n = 0 }
      self:dbg("Encrypted session established")
      self:session_start()
    end)
  end)
end

-- ------------------------------------------------------------------
-- Encrypted OPACK messages
-- ------------------------------------------------------------------
function Companion:fail_pending(reason)
  local p = self.pending
  self.pending = {}
  for _, req in pairs(p) do
    if req.timer then req.timer:cancel() end
    if req.cb then pcall(req.cb, nil, reason) end
  end
end

-- Send a request; cb(response_or_nil, error_text).
function Companion:request(identifier, content_plist, cb, timeout)
  if not self.enc or not self.sock then
    if cb then cb(nil, "not connected") end
    return
  end
  local O = self.O
  local x = self:next_xid()
  local req = { cb = cb, id = identifier }
  self.pending[x] = req
  req.timer = self.env.after(timeout or REQUEST_TIMEOUT, function()
    if self.pending[x] == req then
      self.pending[x] = nil
      if cb then cb(nil, "timeout") end
      if self.on_timeout then self.on_timeout(identifier) end
    end
  end)
  self:dbg("> " .. identifier)
  self:send_frame(FRAME.E_OPACK, O.pack(O.dict({
    { "_i", identifier }, { "_t", 2 }, { "_c", O.dict(content_plist) }, { "_x", x } })))
end

function Companion:send_event(identifier, content_plist)
  if not self.enc or not self.sock then return end
  local O = self.O
  self:send_frame(FRAME.E_OPACK, O.pack(O.dict({
    { "_i", identifier }, { "_t", 1 }, { "_c", O.dict(content_plist) }, { "_x", self:next_xid() } })))
end

function Companion:handle_message(msg)
  local t = msg._t
  if t == 3 then
    local req = self.pending[msg._x]
    if req then
      self.pending[msg._x] = nil
      if req.timer then req.timer:cancel() end
      self:dbg("< " .. tostring(req.id) .. (msg._em and (" error: " .. tostring(msg._em)) or ""))
      if req.cb then
        if msg._em then req.cb(nil, tostring(msg._em), msg) else req.cb(msg) end
      end
    end
  elseif t == 1 then
    local name, content = msg._i, msg._c
    self:dbg("event " .. tostring(name))
    if (name == "SystemStatus" or name == "TVSystemStatus") and type(content) == "table" then
      local st = tonumber(content.state)
      if st then self.on_power(st) end
    elseif name == "_iMC" and type(content) == "table" then
      local f = tonumber(content._mcF) or 0
      self.on_flags(f)
      if f & Companion.MCF.Volume ~= 0 then self:fetch_volume() end
    end
    self.on_event(name, content)
  elseif t == 2 then
    -- requests from the device are not expected; answer with an empty response
    local O = self.O
    self:send_frame(FRAME.E_OPACK, O.pack(O.dict({ { "_i", msg._i }, { "_t", 3 }, { "_c", O.dict({}) }, { "_x", msg._x } })))
  end
end

function Companion:session_start()
  local O, opts = self.O, self.opts
  local creds = self.creds
  self:set_state("starting", "starting session")
  self:request("_systemInfo", {
    { "_bf", 0 }, { "_cf", 512 }, { "_clFl", 128 },
    { "_i", opts.rp_id }, { "_idsID", O.bytes(creds.client_id) }, { "_pubID", opts.device_id },
    { "_sf", 256 }, { "_sv", "170.18" }, { "model", opts.model or "iPhone10,6" }, { "name", opts.name or "Q-SYS" },
  }, function()
    self:request("_touchStart", { { "_height", 1000.0 }, { "_tFl", 0 }, { "_width", 1000.0 } }, function()
      local local_sid = string.unpack("<I4", self.env.random(4))
      self:request("_sessionStart", { { "_srvT", "com.apple.tvremoteservices" }, { "_sid", local_sid } }, function(resp, err)
        if not resp then
          return self:auth_failed("session start failed: " .. tostring(err))
        end
        local remote = type(resp._c) == "table" and tonumber(resp._c._sid) or 0
        self.sid = (remote << 32) | local_sid
        self:request("TVRCSessionStart", { { "ProtocolVersionKey", "1.2" } }, function()
          self:request("_tiStart", {}, function()
            self:send_event("_interest", { { "_regEvents", O.array({ "_iMC" }) } })
            self:send_event("_interest", { { "_regEvents", O.array({ "SystemStatus" }) } })
            self:send_event("_interest", { { "_regEvents", O.array({ "TVSystemStatus" }) } })
            self:set_state("connected", "connected")
            self:fetch_power()
            self:fetch_apps()
          end)
        end)
      end)
    end)
  end)
end

-- ------------------------------------------------------------------
-- Commands
-- ------------------------------------------------------------------
function Companion:hid(code, down)
  self:request("_hidC", { { "_hBtS", down and 1 or 2 }, { "_hidC", code } })
end

function Companion:press(code)
  self:hid(code, true)
  self:hid(code, false)
end

function Companion:wake() self:hid(Companion.HID.Wake, false) end
function Companion:sleep() self:hid(Companion.HID.Sleep, false) end

function Companion:mcc(cmd, extra, cb)
  local plist = { { "_mcc", cmd } }
  for _, kv in ipairs(extra or {}) do plist[#plist + 1] = kv end
  self:request("_mcc", plist, cb)
end

function Companion:skip(seconds)
  self:mcc(Companion.MCC.SkipBy, { { "_skpS", seconds + 0.0 } })
end

function Companion:fetch_volume()
  self:mcc(Companion.MCC.GetVolume, nil, function(resp)
    if resp and type(resp._c) == "table" and tonumber(resp._c._vol) then
      self.on_volume(tonumber(resp._c._vol) * 100.0)
    end
  end)
end

function Companion:set_volume(percent)
  self:mcc(Companion.MCC.SetVolume, { { "_vol", math.max(0, math.min(100, percent)) / 100.0 } })
end

function Companion:launch(bundle_or_url)
  local key = bundle_or_url:find("://", 1, true) and "_urlS" or "_bundleID"
  self:request("_launchApp", { { key, bundle_or_url } })
end

function Companion:fetch_apps()
  self:request("FetchLaunchableApplicationsEvent", {}, function(resp)
    if not resp or type(resp._c) ~= "table" then return end
    local list = {}
    for id, name in pairs(resp._c) do
      if type(id) == "string" then list[#list + 1] = { id = id, name = tostring(name) } end
    end
    table.sort(list, function(a, b)
      local la, lb = a.name:lower(), b.name:lower()
      if la == lb then return a.id < b.id end
      return la < lb
    end)
    self.on_apps(list)
  end, 10)
end

function Companion:fetch_power(cb)
  self:request("FetchAttentionState", {}, function(resp, err)
    if resp and type(resp._c) == "table" and tonumber(resp._c.state) then
      self.on_power(tonumber(resp._c.state))
    end
    if cb then cb(resp ~= nil or err ~= "timeout") end
  end)
end

return Companion
