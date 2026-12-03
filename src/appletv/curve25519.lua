-- Nikita Visual Arts – nikitavisual.art
-- X25519 (RFC 7748) and Ed25519 (RFC 8032) in pure Lua 5.3.
-- Field elements use 16 signed limbs of 16 bits (the TweetNaCl layout).
-- Needs the SHA-512 module (passed to init).

local M = {}
local SHA

local function gf(init)
  local r = {}
  for i = 1, 16 do r[i] = 0 end
  if init then for i = 1, #init do r[i] = init[i] end end
  return r
end

local gf0 = gf()
local gf1 = gf({ 1 })
local _121665 = gf({ 0xDB41, 1 })
local D = gf({ 0x78a3, 0x1359, 0x4dca, 0x75eb, 0xd8ab, 0x4141, 0x0a4d, 0x0070, 0xe898, 0x7779, 0x4079, 0x8cc7, 0xfe73, 0x2b6f, 0x6cee, 0x5203 })
local D2 = gf({ 0xf159, 0x26b2, 0x9b94, 0xebd6, 0xb156, 0x8283, 0x149a, 0x00e0, 0xd130, 0xeef3, 0x80f2, 0x198e, 0xfce7, 0x56df, 0xd9dc, 0x2406 })
local X = gf({ 0xd51a, 0x8f25, 0x2d60, 0xc956, 0xa7b2, 0x9525, 0xc760, 0x692c, 0xdc5c, 0xfdd6, 0xe231, 0xc0a4, 0x53fe, 0xcd6e, 0x36d3, 0x2169 })
local Y = gf({ 0x6658, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666, 0x6666 })
local I = gf({ 0xa0b0, 0x4a0e, 0x1b27, 0xc4ee, 0xe478, 0xad2f, 0x1806, 0x2f43, 0xd7a7, 0x3dfb, 0x0099, 0x2b4d, 0xdf0b, 0x4fc1, 0x2480, 0x2b83 })

local function set25519(r, a) for i = 1, 16 do r[i] = a[i] end end

local function car25519(o)
  for i = 1, 16 do
    o[i] = o[i] + 65536
    local c = o[i] // 65536       -- arithmetic shift (limbs can be negative)
    if i < 16 then
      o[i + 1] = o[i + 1] + c - 1
    else
      o[1] = o[1] + 38 * (c - 1)
    end
    o[i] = o[i] - (c << 16)
  end
end

local function sel25519(p, q, b)
  local c = ~(b - 1)
  for i = 1, 16 do
    local t = c & (p[i] ~ q[i])
    p[i] = p[i] ~ t
    q[i] = q[i] ~ t
  end
end

local function pack25519(o, n)
  local m, t = gf(), gf()
  for i = 1, 16 do t[i] = n[i] end
  car25519(t); car25519(t); car25519(t)
  for _ = 1, 2 do
    m[1] = t[1] - 0xffed
    for i = 2, 15 do
      m[i] = t[i] - 0xffff - ((m[i - 1] >> 16) & 1)
      m[i - 1] = m[i - 1] & 0xffff
    end
    m[16] = t[16] - 0x7fff - ((m[15] >> 16) & 1)
    local b = (m[16] >> 16) & 1
    m[15] = m[15] & 0xffff
    sel25519(t, m, 1 - b)
  end
  for i = 1, 16 do
    o[2 * i - 1] = t[i] & 0xff
    o[2 * i] = (t[i] >> 8) & 0xff
  end
end

local function neq25519(a, b)
  local c, d = {}, {}
  pack25519(c, a); pack25519(d, b)
  for i = 1, 32 do if c[i] ~= d[i] then return true end end
  return false
end

local function par25519(a)
  local d = {}
  pack25519(d, a)
  return d[1] & 1
end

local function unpack25519(o, n)
  for i = 1, 16 do o[i] = n[2 * i - 1] + (n[2 * i] << 8) end
  o[16] = o[16] & 0x7fff
end

local function A(o, a, b) for i = 1, 16 do o[i] = a[i] + b[i] end end
local function Z(o, a, b) for i = 1, 16 do o[i] = a[i] - b[i] end end

local t = {}
local function Mul(o, a, b)
  for i = 1, 31 do t[i] = 0 end
  for i = 1, 16 do
    local ai = a[i]
    for j = 1, 16 do
      t[i + j - 1] = t[i + j - 1] + ai * b[j]
    end
  end
  for i = 1, 15 do t[i] = t[i] + 38 * t[i + 16] end
  for i = 1, 16 do o[i] = t[i] end
  car25519(o); car25519(o)
end
local function S(o, a) Mul(o, a, a) end

local function inv25519(o, i)
  local c = gf()
  set25519(c, i)
  for a = 253, 0, -1 do
    S(c, c)
    if a ~= 2 and a ~= 4 then Mul(c, c, i) end
  end
  set25519(o, c)
end

local function pow2523(o, i)
  local c = gf()
  set25519(c, i)
  for a = 250, 0, -1 do
    S(c, c)
    if a ~= 1 then Mul(c, c, i) end
  end
  set25519(o, c)
end

local function bytes(s) return { s:byte(1, -1) } end
local function str(b) local out = {} for i = 1, #b do out[i] = string.char(b[i]) end return table.concat(out) end

-- X25519 scalar multiplication. n, p: 32-byte strings. Returns 32-byte string.
function M.x25519(n, p)
  local z = bytes(n)
  z[32] = (z[32] & 127) | 64
  z[1] = z[1] & 248
  local x = gf()
  unpack25519(x, bytes(p))
  local a, b, c, d, e, f = gf(), gf(), gf(), gf(), gf(), gf()
  for i = 1, 16 do b[i] = x[i] end
  a[1] = 1; d[1] = 1
  for i = 254, 0, -1 do
    if M.step then M.step() end
    local r = (z[(i >> 3) + 1] >> (i & 7)) & 1
    sel25519(a, b, r); sel25519(c, d, r)
    A(e, a, c); Z(a, a, c); A(c, b, d); Z(b, b, d)
    S(d, e); S(f, a); Mul(a, c, a); Mul(c, b, e)
    A(e, a, c); Z(a, a, c); S(b, a); Z(c, d, f)
    Mul(a, c, _121665); A(a, a, d); Mul(c, c, a); Mul(a, d, f)
    Mul(d, b, x); S(b, e)
    sel25519(a, b, r); sel25519(c, d, r)
  end
  inv25519(c, c)
  Mul(a, a, c)
  local o = {}
  pack25519(o, a)
  return str(o)
end

local BASE9 = string.char(9) .. string.rep("\0", 31)
function M.x25519_base(n) return M.x25519(n, BASE9) end

-- ---------------- Ed25519 ----------------
local function add(p, q)
  local a, b, c, d, e, f, g, h, tt = gf(), gf(), gf(), gf(), gf(), gf(), gf(), gf(), gf()
  Z(a, p[2], p[1]); Z(tt, q[2], q[1]); Mul(a, a, tt)
  A(b, p[1], p[2]); A(tt, q[1], q[2]); Mul(b, b, tt)
  Mul(c, p[4], q[4]); Mul(c, c, D2)
  Mul(d, p[3], q[3]); A(d, d, d)
  Z(e, b, a); Z(f, d, c); A(g, d, c); A(h, b, a)
  Mul(p[1], e, f); Mul(p[2], h, g); Mul(p[3], g, f); Mul(p[4], e, h)
end

local function cswap(p, q, b)
  for i = 1, 4 do sel25519(p[i], q[i], b) end
end

local function pack(r, p)
  local tx, ty, zi = gf(), gf(), gf()
  inv25519(zi, p[3])
  Mul(tx, p[1], zi); Mul(ty, p[2], zi)
  pack25519(r, ty)
  r[32] = r[32] ~ (par25519(tx) << 7)
end

local function scalarmult(p, q, s)
  set25519(p[1], gf0); set25519(p[2], gf1); set25519(p[3], gf1); set25519(p[4], gf0)
  for i = 255, 0, -1 do
    if M.step then M.step() end
    local b = (s[(i >> 3) + 1] >> (i & 7)) & 1
    cswap(p, q, b)
    add(q, p)
    add(p, p)
    cswap(p, q, b)
  end
end

local function scalarbase(p, s)
  local q = { gf(), gf(), gf(), gf() }
  set25519(q[1], X); set25519(q[2], Y); set25519(q[3], gf1); Mul(q[4], X, Y)
  scalarmult(p, q, s)
end

local L = { 0xed, 0xd3, 0xf5, 0x5c, 0x1a, 0x63, 0x12, 0x58, 0xd6, 0x9c, 0xf7, 0xa2, 0xde, 0xf9, 0xde, 0x14,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x10 }

-- r (32 entries) = x (64 entries, modified) mod L. 1-based port of modL.
local function modL(r, x)
  for i = 63, 32, -1 do
    local carry = 0
    local j = i - 32
    while j < i - 12 do
      x[j + 1] = x[j + 1] + carry - 16 * x[i + 1] * L[j - (i - 32) + 1]
      carry = (x[j + 1] + 128) // 256
      x[j + 1] = x[j + 1] - (carry << 8)
      j = j + 1
    end
    x[j + 1] = x[j + 1] + carry
    x[i + 1] = 0
  end
  local carry = 0
  for j = 0, 31 do
    x[j + 1] = x[j + 1] + carry - (x[32] // 16) * L[j + 1]
    carry = x[j + 1] // 256
    x[j + 1] = x[j + 1] & 255
  end
  for j = 0, 31 do x[j + 1] = x[j + 1] - carry * L[j + 1] end
  for i = 0, 31 do
    x[i + 2] = x[i + 2] + (x[i + 1] // 256)
    r[i + 1] = x[i + 1] & 255
  end
end

local function reduce(r)
  local x = {}
  for i = 1, 64 do x[i] = r[i] end
  for i = 1, 64 do r[i] = 0 end
  modL(r, x)
end

-- Public key from a 32-byte seed.
function M.ed25519_public(seed)
  local d = bytes(SHA.sha512(seed))
  d[1] = d[1] & 248; d[32] = (d[32] & 127) | 64
  local p = { gf(), gf(), gf(), gf() }
  scalarbase(p, d)
  local pk = {}
  pack(pk, p)
  return str(pk)
end

-- Detached signature (64 bytes) of msg with a 32-byte seed.
function M.ed25519_sign(seed, msg, pub)
  pub = pub or M.ed25519_public(seed)
  local hd = SHA.sha512(seed)
  local d = bytes(hd)
  d[1] = d[1] & 248; d[32] = (d[32] & 127) | 64
  local r = bytes(SHA.sha512(hd:sub(33, 64) .. msg))
  reduce(r)
  local p = { gf(), gf(), gf(), gf() }
  scalarbase(p, r)
  local R = {}
  pack(R, p)
  local h = bytes(SHA.sha512(str(R) .. pub .. msg))
  reduce(h)
  local x = {}
  for i = 1, 64 do x[i] = 0 end
  for i = 1, 32 do x[i] = r[i] end
  for i = 1, 32 do
    for j = 1, 32 do
      x[i + j - 1] = x[i + j - 1] + h[i] * d[j]
    end
  end
  local s = {}
  modL(s, x)
  local sig = {}
  for i = 1, 32 do sig[i] = R[i]; sig[32 + i] = s[i] end
  return str(sig)
end

local function unpackneg(r, p)
  local tt, chk, num, den, den2, den4, den6 = gf(), gf(), gf(), gf(), gf(), gf(), gf()
  set25519(r[3], gf1)
  unpack25519(r[2], p)
  S(num, r[2]); Mul(den, num, D); Z(num, num, r[3]); A(den, r[3], den)
  S(den2, den); S(den4, den2); Mul(den6, den4, den2); Mul(tt, den6, num); Mul(tt, tt, den)
  pow2523(tt, tt); Mul(tt, tt, num); Mul(tt, tt, den); Mul(tt, tt, den); Mul(r[1], tt, den)
  S(chk, r[1]); Mul(chk, chk, den)
  if neq25519(chk, num) then Mul(r[1], r[1], I) end
  S(chk, r[1]); Mul(chk, chk, den)
  if neq25519(chk, num) then return false end
  if par25519(r[1]) == (p[32] >> 7) then Z(r[1], gf0, r[1]) end
  Mul(r[4], r[1], r[2])
  return true
end

-- Verify a 64-byte signature. Returns true or false.
function M.ed25519_verify(pub, msg, sig)
  if #sig ~= 64 or #pub ~= 32 then return false end
  local q = { gf(), gf(), gf(), gf() }
  if not unpackneg(q, bytes(pub)) then return false end
  local h = bytes(SHA.sha512(sig:sub(1, 32) .. pub .. msg))
  reduce(h)
  local p = { gf(), gf(), gf(), gf() }
  scalarmult(p, q, h)
  local sb = { gf(), gf(), gf(), gf() }
  scalarbase(sb, bytes(sig:sub(33, 64)))
  add(p, sb)
  local tt = {}
  pack(tt, p)
  return str(tt) == sig:sub(1, 32)
end

function M.init(sha) SHA = sha return M end

return M
