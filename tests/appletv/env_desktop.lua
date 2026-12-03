-- Nikita Visual Arts – nikitavisual.art
-- Desktop event loop (LuaSocket) providing the `env` table of companion.lua.
local socket = require("socket")
local E = { timers = {}, socks = {} }

function E.clock() return socket.gettime() end

function E.after(sec, fn)
  local t = { at = socket.gettime() + sec, fn = fn }
  E.timers[#E.timers + 1] = t
  function t:cancel() self.fn = nil end
  return t
end

function E.tcp()
  local s = { }
  function s:connect(host, port)
    local c = socket.tcp()
    c:settimeout(5)
    local ok, err = c:connect(host, port)
    if not ok then E.after(0, function() s.on_close("connect failed: " .. tostring(err)) end) return end
    c:settimeout(0)
    s.c = c
    E.socks[s] = true
    E.after(0, function() s.on_connect() end)
  end
  function s:send(data) if self.c then self.c:send(data) end end
  function s:close() if self.c then self.c:close(); self.c = nil end E.socks[self] = nil end
  return s
end

function E.step(max_wait)
  local now = socket.gettime()
  local due = {}
  local keep = {}
  for _, t in ipairs(E.timers) do
    if t.fn and t.at <= now then due[#due + 1] = t elseif t.fn then keep[#keep + 1] = t end
  end
  E.timers = keep
  for _, t in ipairs(due) do local f = t.fn; t.fn = nil; f() end
  local rs = {}
  for s in pairs(E.socks) do if s.c then rs[#rs + 1] = s.c end end
  if #rs > 0 then
    local r = socket.select(rs, nil, #E.timers > 0 and 0.002 or (max_wait or 0.01))
    for s in pairs(E.socks) do
      for _, c in ipairs(r) do
        if c == s.c then
          local data, err, partial = c:receive(65536)
          data = data or partial
          if data and #data > 0 then s.on_data(data) end
          if err == "closed" then s:close(); s.on_close("closed by peer") end
        end
      end
    end
  elseif #E.timers == 0 then
    socket.sleep(max_wait or 0.01)
  end
end

function E.run_until(pred, timeout)
  local t0 = socket.gettime()
  while not pred() do
    if socket.gettime() - t0 > timeout then return false end
    E.step(0.005)
  end
  return true
end

return E
