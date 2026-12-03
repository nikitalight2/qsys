-- Nikita Visual Arts – nikitavisual.art
-- Random bytes: a ChaCha20 stream keyed from a SHA-512 entropy pool.
-- The host's own random source (when there is one) is mixed in on every
-- request; timing jitter and addresses are mixed in as extra entropy.

local R = {}
local SHA, CP
local key, counter = nil, 0
local native

local clock = (os and os.clock) or function() return 0 end
local time = (os and os.time) or function() return 0 end

local function jitter()
  local parts = { tostring(time()), tostring(clock()), tostring({}), tostring(R), tostring(collectgarbage("count")) }
  -- busy-loop timing noise
  local t0 = clock()
  local n = 0
  while clock() == t0 and n < 100000 do n = n + 1 end
  parts[#parts + 1] = tostring(n)
  parts[#parts + 1] = tostring(math.random(0, 0x7fffffff))
  return table.concat(parts, "|")
end

function R.init(sha, chachapoly, native_fn)
  SHA, CP, native = sha, chachapoly, native_fn
  math.randomseed(time() + math.floor(clock() * 1000000))
  key = SHA.sha512("seed" .. jitter() .. jitter()):sub(1, 32)
  return R
end

function R.add_entropy(s)
  key = SHA.sha512(key .. tostring(s) .. jitter()):sub(1, 32)
end

function R.bytes(n)
  local extra = ""
  if native then
    local ok, v = pcall(native, n)
    if ok and type(v) == "string" and #v == n then extra = v end
  end
  key = SHA.sha512(key .. extra .. tostring(clock()) .. tostring(counter)):sub(1, 32)
  counter = counter + 1
  local stream = CP.chacha20(key, 0, string.pack("<I8I4", counter, 0), string.rep("\0", n + 32))
  key = stream:sub(n + 1, n + 32)   -- forward secrecy: rekey from the stream
  local out = stream:sub(1, n)
  if #extra == n then
    local x = {}
    for i = 1, n do x[i] = string.char(out:byte(i) ~ extra:byte(i)) end
    out = table.concat(x)
  end
  return out
end

R.native_used = function() return native ~= nil end

return R
