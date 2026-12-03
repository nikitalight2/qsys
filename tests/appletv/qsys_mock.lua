-- Nikita Visual Arts – nikitavisual.art
-- Minimal Q-SYS host mock: Controls, Properties, Timer, TcpSocket, Crypto,
-- embedded components, io paths under a temporary media folder.
-- Runs the built .qplug on a desktop Lua 5.3 with LuaSocket.
-- Options for harder conditions than localhost gives:
--   rx = "split" delivers received data in 1–7 byte pieces, one Data event each;
--   rx = "batch" holds data back 60 ms so several frames arrive in one event;
--   no_coroutine, no_crypto, digest_throws, no_secret: host without these.
-- Every timer callback and socket event is timed (E.max_cb, E.max_cb_name).
local socket = require("socket")
local Mock = {}
local HERE = debug.getinfo(1, "S").source:match("^@(.*/)") or "./"

function Mock.new(opts)
  opts.src = opts.src or os.getenv("ATV_SRC") or (HERE .. "../../src/appletv")
  local E = { timers = {}, socks = {}, log = {}, max_cb = 0, max_cb_name = "", cb_count = 0 }
  local G = setmetatable({}, { __index = _G })
  G._G = G
  if opts.no_coroutine then G.coroutine = false end   -- "absent" (a nil would fall through to _G)
  local function timed(name, fn, ...)
    local t0 = socket.gettime()
    fn(...)
    local dt = socket.gettime() - t0
    E.cb_count = E.cb_count + 1
    if dt > E.max_cb then E.max_cb, E.max_cb_name = dt, name end
  end
  E.timed = timed

  -- ---------- Timer ----------
  local function add_timer(at, fn) local t = { at = at, fn = fn } E.timers[#E.timers + 1] = t return t end
  G.Timer = {
    CallAfter = function(fn, sec) add_timer(socket.gettime() + (sec or 0), fn) end,
    Now = function() return socket.gettime() end,
    New = function()
      local t = { running = false }
      function t:Start(sec)
        self.running = true
        self.period = sec
        local function tick()
          if not t.running then return end
          if t.EventHandler then t.EventHandler(t) end
          add_timer(socket.gettime() + t.period, tick)
        end
        add_timer(socket.gettime() + sec, tick)
      end
      function t:Stop() self.running = false end
      return t
    end,
  }

  -- ---------- TcpSocket ----------
  G.TcpSocket = { Events = { Connected = "C", Reconnect = "R", Data = "D", Closed = "X", Error = "E", Timeout = "T" } }
  function G.TcpSocket.New()
    local s = { BufferLength = 0, rx = "", inq = "", inq_t = 0 }
    function s:Connect(host, port)
      local c = socket.tcp()
      c:settimeout(3)
      local ok, err = c:connect(host, port)
      if not ok then
        add_timer(socket.gettime(), function() s.EventHandler(s, G.TcpSocket.Events.Error, err) end)
        return
      end
      c:settimeout(0)
      s.c = c
      E.socks[s] = true
      add_timer(socket.gettime(), function() s.EventHandler(s, G.TcpSocket.Events.Connected) end)
    end
    function s:Write(d) if not self.c then error("not connected") end self.c:send(d) end
    function s:Read(n) local d = self.rx:sub(1, n) self.rx = self.rx:sub(n + 1) self.BufferLength = #self.rx return d end
    function s:Disconnect() if self.c then self.c:close() self.c = nil end E.socks[self] = nil end
    return s
  end

  -- ---------- Crypto (Digest returns HEX here, to test the raw-bytes check) ----------
  local SHA = dofile(opts.src .. "/sha512.lua")
  G.Crypto = {
    Digest = function(alg, d) assert(alg == "sha512") return (SHA.sha512_lua(d):gsub(".", function(c) return string.format("%02x", c:byte()) end)) end,
    GetRandomBytes = function(n) local f = io.open("/dev/urandom", "rb") local d = f:read(n) f:close() return d end,
  }
  if opts.raw_digest then G.Crypto.Digest = function(alg, d) return SHA.sha512_lua(d) end end
  if opts.digest_throws then G.Crypto.Digest = function() error("bad argument #1 to 'Digest'") end end
  if opts.no_crypto then G.Crypto = false end

  G.System = { LockingId = opts.locking_id or "CORE-1234" }

  -- ---------- files: media/ mapped to a temp dir ----------
  local root = opts.media_root
  local function map(p) return (p:gsub("^media/", root .. "/")) end
  G.io = setmetatable({ open = function(p, m) return io.open(map(p), m) end }, { __index = io })
  G.os = setmetatable({ remove = function(p) return os.remove(map(p)) end }, { __index = os })
  G.dir = { create = function(p) os.execute("mkdir -p '" .. map(p) .. "'") end }

  G.print = function(...)
    local t = {}
    for i = 1, select("#", ...) do t[i] = tostring(select(i, ...)) end
    local line = table.concat(t, " ")
    E.log[#E.log + 1] = line
    if opts.verbose then print("  | " .. line) end
  end

  -- ---------- load plugin (design time) ----------
  local chunk = assert(loadfile(opts.plugin, "t", G))
  chunk()   -- defines functions; runtime block skipped (Controls is nil)

  local props = {}
  for _, p in ipairs(G.GetProperties()) do props[p.Name] = { Value = p.Value } end
  for k, v in pairs(opts.props or {}) do props[k].Value = v end
  E.props = props
  E.G = G

  -- ---------- controls ----------
  local function make_control(def)
    local c = { def = def, Legend = "", IsDisabled = false, Choices = {} }
    local store = { Value = 0, String = "" }
    if def.DefaultValue ~= nil then
      if type(def.DefaultValue) == "string" then store.String = def.DefaultValue else store.Value = def.DefaultValue end
    end
    return setmetatable(c, {
      __index = function(_, k)
        if k == "Value" then return store.Value
        elseif k == "String" then
          if def.ControlType == "Text" or def.IndicatorType == "Text" or def.IndicatorType == "Status" then return store.String end
          return tostring(store.Value)
        elseif k == "Boolean" then return store.Value ~= 0 end
      end,
      __newindex = function(t, k, v)
        if k == "Value" then store.Value = v
        elseif k == "String" then store.String = v
        elseif k == "Boolean" then store.Value = v and 1 or 0
        else rawset(t, k, v) end
      end,
    })
  end

  E.controls = {}
  for _, def in ipairs(G.GetControls(props)) do E.controls[def.Name] = make_control(def) end
  E.secret = opts.secret or { ["text.1"] = make_control({ ControlType = "Text" }) }
  if opts.no_secret then E.secret = nil end
  E.make_control = make_control

  function E.start()
    G.Controls = E.controls
    G.Properties = props
    G.SecretStorage = E.secret
    local chunk2 = assert(loadfile(opts.plugin, "t", G))
    timed("plugin start", chunk2)
  end

  -- user interaction helpers
  function E.set(name, v)
    local c = E.controls[name]
    if type(v) == "string" then c.String = v else c.Value = v end
    if c.EventHandler then timed("control " .. name, c.EventHandler, c) end
  end
  function E.press(name)
    local c = E.controls[name]
    c.Value = 1
    if c.EventHandler then timed("control " .. name, c.EventHandler, c) end
    if c.def.ButtonType == "Momentary" then
      c.Value = 0
      if c.EventHandler then timed("control " .. name, c.EventHandler, c) end
    end
  end

  function E.step()
    local now = socket.gettime()
    local due, keep = {}, {}
    for _, t in ipairs(E.timers) do if t.at <= now then due[#due + 1] = t else keep[#keep + 1] = t end end
    E.timers = keep
    for _, t in ipairs(due) do timed("timer", t.fn) end
    -- hand received data to the plugin (whole, in small pieces, or batched)
    for s in pairs(E.socks) do
      if #s.inq > 0 and s.EventHandler then
        local n = #s.inq
        if opts.rx == "split" then n = math.min(n, math.random(1, 7)) end
        if opts.rx ~= "batch" or now - s.inq_t > 0.06 then
          s.rx = s.rx .. s.inq:sub(1, n)
          s.inq = s.inq:sub(n + 1)
          s.BufferLength = #s.rx
          timed("socket data", s.EventHandler, s, G.TcpSocket.Events.Data)
        end
      end
    end
    local rs = {}
    for s in pairs(E.socks) do if s.c then rs[#rs + 1] = s.c end end
    if #rs > 0 then
      local r = socket.select(rs, nil, 0.002)
      for s in pairs(E.socks) do
        for _, c in ipairs(r) do
          if c == s.c then
            local data, err, partial = c:receive(65536)
            data = data or partial
            if data and #data > 0 then
              if #s.inq == 0 then s.inq_t = socket.gettime() end
              s.inq = s.inq .. data
            end
            if err == "closed" and s.c then
              s.c:close(); s.c = nil; E.socks[s] = nil
              if #s.inq > 0 then
                s.rx = s.rx .. s.inq; s.inq = ""; s.BufferLength = #s.rx
                timed("socket data", s.EventHandler, s, G.TcpSocket.Events.Data)
              end
              timed("socket closed", s.EventHandler, s, G.TcpSocket.Events.Closed)
            end
          end
        end
      end
    else
      socket.sleep(0.003)
    end
  end

  function E.run_until(pred, timeout)
    local t0 = socket.gettime()
    while not pred() do
      if socket.gettime() - t0 > timeout then return false end
      E.step()
    end
    return true
  end

  function E.wait(sec) E.run_until(function() return false end, sec) end

  function E.stop()
    for s in pairs(E.socks) do if s.c then s.c:close() end end
    E.socks = {}
    E.timers = {}
  end

  return E
end

return Mock
