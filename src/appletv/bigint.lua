-- Nikita Visual Arts – nikitavisual.art
-- Unsigned big integers for SRP-3072: little-endian arrays of 27-bit limbs,
-- Montgomery multiplication with lazy carries (column sums stay below 2^63).

local M = {}

local W = 27
local BASE = 1 << W
local MASK = BASE - 1
M.W = W

local function norm(a)
  local n = #a
  while n > 1 and a[n] == 0 do a[n] = nil; n = n - 1 end
  if n == 0 then a[1] = 0 end
  return a
end
M.norm = norm

function M.from_int(v)
  local a = {}
  repeat a[#a + 1] = v & MASK; v = v >> W until v == 0
  return a
end

-- Big-endian byte string -> limbs.
function M.from_bytes(s)
  local a, acc, bits = {}, 0, 0
  for i = #s, 1, -1 do
    acc = acc | (s:byte(i) << bits)
    bits = bits + 8
    if bits >= W then
      a[#a + 1] = acc & MASK
      acc = acc >> W
      bits = bits - W
    end
  end
  if bits > 0 then a[#a + 1] = acc end
  if #a == 0 then a[1] = 0 end
  return norm(a)
end

-- Limbs -> big-endian bytes. len = nil gives the minimal encoding (at least
-- one byte, like Python int.to_bytes with bit_length); a number pads.
function M.to_bytes(a, len)
  local bytes, acc, bits = {}, 0, 0
  for i = 1, #a do
    acc = acc | (a[i] << bits)
    bits = bits + W
    while bits >= 8 do
      bytes[#bytes + 1] = acc & 0xff
      acc = acc >> 8
      bits = bits - 8
    end
  end
  while bits > 0 do
    bytes[#bytes + 1] = acc & 0xff
    acc = acc >> 8
    bits = bits - 8
  end
  local n = #bytes
  while n > 1 and bytes[n] == 0 do bytes[n] = nil; n = n - 1 end
  if n == 0 then bytes[1] = 0; n = 1 end
  local out = {}
  if len then for _ = n + 1, len do out[#out + 1] = "\0" end end
  for i = n, 1, -1 do out[#out + 1] = string.char(bytes[i]) end
  return table.concat(out)
end

function M.cmp(a, b)
  local na, nb = #a, #b
  while na > 1 and a[na] == 0 do na = na - 1 end
  while nb > 1 and b[nb] == 0 do nb = nb - 1 end
  if na ~= nb then return na < nb and -1 or 1 end
  for i = na, 1, -1 do
    if a[i] ~= b[i] then return a[i] < b[i] and -1 or 1 end
  end
  return 0
end

function M.is_zero(a)
  for i = 1, #a do if a[i] ~= 0 then return false end end
  return true
end

function M.add(a, b)
  local r, c = {}, 0
  local n = math.max(#a, #b)
  for i = 1, n do
    local s = (a[i] or 0) + (b[i] or 0) + c
    r[i] = s & MASK
    c = s >> W
  end
  if c > 0 then r[n + 1] = c end
  return norm(r)
end

-- a - b, requires a >= b.
function M.sub(a, b)
  local r, c = {}, 0
  for i = 1, #a do
    local s = a[i] - (b[i] or 0) - c
    if s < 0 then s = s + BASE; c = 1 else c = 0 end
    r[i] = s
  end
  return norm(r)
end

function M.mul(a, b)
  local na, nb = #a, #b
  local p = {}
  for i = 1, na + nb do p[i] = 0 end
  for i = 1, na do
    local ai = a[i]
    if ai ~= 0 then
      local k = i - 1
      for j = 1, nb do p[k + j] = p[k + j] + ai * b[j] end
    end
    -- keep columns small for long operands
    if i % 64 == 0 then
      local c = 0
      for j = 1, na + nb do
        local s = p[j] + c
        p[j] = s & MASK
        c = s >> W
      end
    end
  end
  local c = 0
  for j = 1, na + nb do
    local s = p[j] + c
    p[j] = s & MASK
    c = s >> W
  end
  return norm(p)
end

function M.bitlen(a)
  local n = #a
  while n > 1 and a[n] == 0 do n = n - 1 end
  local top = a[n]
  local b = 0
  while top > 0 do b = b + 1; top = top >> 1 end
  return (n - 1) * W + b
end

function M.bit(a, i)  -- i from 0
  local limb = a[i // W + 1]
  if not limb then return 0 end
  return (limb >> (i % W)) & 1
end

-- ---------------- Montgomery context ----------------
local Mont = {}
Mont.__index = Mont

function M.mont(N)
  local n = #N
  local ctx = setmetatable({ N = N, n = n }, Mont)
  -- -N^-1 mod 2^W by Newton iteration
  local n0 = N[1]
  local inv = 1
  for _ = 1, 6 do inv = (inv * (2 - n0 * inv)) & MASK end
  ctx.np = (-inv) & MASK
  -- R^2 mod N by doubling (R = 2^(W*n))
  local x = { 1 }
  for i = 2, n do x[i] = 0 end
  for _ = 1, 2 * W * n do
    local c = 0
    for i = 1, n do
      local s = (x[i] << 1) | c
      x[i] = s & MASK
      c = s >> W
    end
    if c > 0 or M.cmp(x, N) >= 0 then
      -- subtract N (with the carried top bit)
      local b = 0
      for i = 1, n do
        local s = x[i] - N[i] - b
        if s < 0 then s = s + BASE; b = 1 else b = 0 end
        x[i] = s
      end
    end
  end
  ctx.r2 = x
  ctx.ops = 0
  return ctx
end

local p = {}

-- Montgomery product a*b*R^-1 mod N. a, b: n limbs each, < N.
function Mont:mul(a, b)
  local n, N, np = self.n, self.N, self.np
  for i = 1, 2 * n + 1 do p[i] = 0 end
  if a == b then
    for i = 1, n do
      local ai = a[i]
      if ai ~= 0 then
        local k = i - 1
        p[k + i] = p[k + i] + ai * ai
        local ai2 = ai + ai
        for j = i + 1, n do p[k + j] = p[k + j] + ai2 * a[j] end
      end
    end
  else
    for i = 1, n do
      local ai = a[i]
      if ai ~= 0 then
        local k = i - 1
        for j = 1, n do p[k + j] = p[k + j] + ai * b[j] end
      end
    end
  end
  for i = 1, n do
    local m = ((p[i] & MASK) * np) & MASK
    local k = i - 1
    for j = 1, n do p[k + j] = p[k + j] + m * N[j] end
    p[i + 1] = p[i + 1] + (p[i] >> W)
  end
  local r, c = {}, 0
  for i = 1, n do
    local s = p[n + i] + c
    r[i] = s & MASK
    c = s >> W
  end
  -- r < 2N; reduce once
  local ge = c > 0
  if not ge then
    ge = true
    for i = n, 1, -1 do
      if r[i] ~= N[i] then ge = r[i] > N[i]; break end
    end
  end
  if ge then
    local bw = 0
    for i = 1, n do
      local s = r[i] - N[i] - bw
      if s < 0 then s = s + BASE; bw = 1 else bw = 0 end
      r[i] = s
    end
  end
  self.ops = self.ops + 1
  if self.on_op then self.on_op(self.ops) end
  return r
end

function Mont:pad(a)
  local r = {}
  for i = 1, self.n do r[i] = a[i] or 0 end
  return r
end

function Mont:to(a) return self:mul(self:pad(a), self.r2) end
function Mont:from(a)
  local one = { 1 }
  for i = 2, self.n do one[i] = 0 end
  return norm(self:mul(a, one))
end

-- (a - b) mod N for Montgomery-form values.
function Mont:subm(a, b)
  local n, N = self.n, self.N
  local r, bw = {}, 0
  for i = 1, n do
    local s = a[i] - b[i] - bw
    if s < 0 then s = s + BASE; bw = 1 else bw = 0 end
    r[i] = s
  end
  if bw > 0 then
    local c = 0
    for i = 1, n do
      local s = r[i] + N[i] + c
      r[i] = s & MASK
      c = s >> W
    end
  end
  return r
end

-- base (Montgomery form) ^ e (plain big int) -> Montgomery form.
-- Fixed 4-bit window.
function Mont:pow(base, e)
  local tbl = {}
  tbl[1] = base
  tbl[2] = self:mul(base, base)
  for i = 3, 15 do tbl[i] = self:mul(tbl[i - 1], base) end
  local bits = M.bitlen(e)
  local nwin = (bits + 3) // 4
  local acc
  for w = nwin - 1, 0, -1 do
    local v = M.bit(e, 4 * w) | (M.bit(e, 4 * w + 1) << 1) | (M.bit(e, 4 * w + 2) << 2) | (M.bit(e, 4 * w + 3) << 3)
    if acc then
      acc = self:mul(acc, acc); acc = self:mul(acc, acc)
      acc = self:mul(acc, acc); acc = self:mul(acc, acc)
      if v ~= 0 then acc = self:mul(acc, tbl[v]) end
    elseif v ~= 0 then
      acc = tbl[v]
    end
  end
  if not acc then return self:to({ 1 }) end
  return acc
end

-- Plain modular exponentiation helper: (b ^ e) mod N with plain inputs.
function Mont:modexp(b, e)
  return self:from(self:pow(self:to(b), e))
end

return M
