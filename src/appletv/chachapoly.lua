-- Nikita Visual Arts – nikitavisual.art
-- ChaCha20 and Poly1305 AEAD (RFC 8439) in pure Lua 5.3.

local M = {}

local spack, sunpack, srep, concat = string.pack, string.unpack, string.rep, table.concat
local MASK = 0xffffffff

local function qr(s, a, b, c, d)
  local x
  s[a] = (s[a] + s[b]) & MASK; x = s[d] ~ s[a]; s[d] = ((x << 16) | (x >> 16)) & MASK
  s[c] = (s[c] + s[d]) & MASK; x = s[b] ~ s[c]; s[b] = ((x << 12) | (x >> 20)) & MASK
  s[a] = (s[a] + s[b]) & MASK; x = s[d] ~ s[a]; s[d] = ((x << 8) | (x >> 24)) & MASK
  s[c] = (s[c] + s[d]) & MASK; x = s[b] ~ s[c]; s[b] = ((x << 7) | (x >> 25)) & MASK
end

local st, init = {}, {}

local function block(key_words, counter, nonce_words)
  init[1], init[2], init[3], init[4] = 0x61707865, 0x3320646e, 0x79622d32, 0x6b206574
  for i = 1, 8 do init[4 + i] = key_words[i] end
  init[13] = counter & MASK
  init[14], init[15], init[16] = nonce_words[1], nonce_words[2], nonce_words[3]
  for i = 1, 16 do st[i] = init[i] end
  for _ = 1, 10 do
    qr(st, 1, 5, 9, 13); qr(st, 2, 6, 10, 14); qr(st, 3, 7, 11, 15); qr(st, 4, 8, 12, 16)
    qr(st, 1, 6, 11, 16); qr(st, 2, 7, 12, 13); qr(st, 3, 8, 9, 14); qr(st, 4, 5, 10, 15)
  end
  for i = 1, 16 do st[i] = (st[i] + init[i]) & MASK end
  return spack("<I4I4I4I4I4I4I4I4I4I4I4I4I4I4I4I4", st[1], st[2], st[3], st[4], st[5], st[6], st[7], st[8],
    st[9], st[10], st[11], st[12], st[13], st[14], st[15], st[16])
end

-- XOR data with the ChaCha20 key stream (key 32 bytes, nonce 12 bytes).
function M.chacha20(key, counter, nonce, data)
  local kw = { sunpack("<I4I4I4I4I4I4I4I4", key) }
  local nw = { sunpack("<I4I4I4", nonce) }
  local out, n = {}, 0
  for pos = 1, #data, 64 do
    local ks = block(kw, counter, nw)
    counter = counter + 1
    local chunk = data:sub(pos, pos + 63)
    local len = #chunk
    local parts = {}
    local i = 1
    while i + 7 <= len do
      local a = sunpack("<i8", chunk, i)
      local b = sunpack("<i8", ks, i)
      parts[#parts + 1] = spack("<i8", a ~ b)
      i = i + 8
    end
    while i <= len do
      parts[#parts + 1] = string.char(chunk:byte(i) ~ ks:byte(i))
      i = i + 1
    end
    n = n + 1
    out[n] = concat(parts)
  end
  return concat(out)
end

function M.block(key, counter, nonce)
  return block({ sunpack("<I4I4I4I4I4I4I4I4", key) }, counter, { sunpack("<I4I4I4", nonce) })
end

-- Poly1305 one-time authenticator (26-bit limbs).
function M.poly1305(key, msg)
  local t0, t1, t2, t3 = sunpack("<I4I4I4I4", key)
  local r0 = t0 & 0x3ffffff
  local r1 = ((t0 >> 26) | (t1 << 6)) & 0x3ffff03
  local r2 = ((t1 >> 20) | (t2 << 12)) & 0x3ffc0ff
  local r3 = ((t2 >> 14) | (t3 << 18)) & 0x3f03fff
  local r4 = (t3 >> 8) & 0x00fffff
  local s1, s2, s3, s4 = r1 * 5, r2 * 5, r3 * 5, r4 * 5
  local h0, h1, h2, h3, h4 = 0, 0, 0, 0, 0
  local len = #msg
  local pos = 1
  while pos <= len do
    local chunk = msg:sub(pos, pos + 15)
    local hibit = 1 << 24
    if #chunk < 16 then
      chunk = chunk .. "\1" .. srep("\0", 15 - #chunk)
      hibit = 0
    end
    local m0, m1, m2, m3 = sunpack("<I4I4I4I4", chunk)
    h0 = h0 + (m0 & 0x3ffffff)
    h1 = h1 + (((m0 >> 26) | (m1 << 6)) & 0x3ffffff)
    h2 = h2 + (((m1 >> 20) | (m2 << 12)) & 0x3ffffff)
    h3 = h3 + (((m2 >> 14) | (m3 << 18)) & 0x3ffffff)
    h4 = h4 + ((m3 >> 8) | hibit)
    local d0 = h0 * r0 + h1 * s4 + h2 * s3 + h3 * s2 + h4 * s1
    local d1 = h0 * r1 + h1 * r0 + h2 * s4 + h3 * s3 + h4 * s2
    local d2 = h0 * r2 + h1 * r1 + h2 * r0 + h3 * s4 + h4 * s3
    local d3 = h0 * r3 + h1 * r2 + h2 * r1 + h3 * r0 + h4 * s4
    local d4 = h0 * r4 + h1 * r3 + h2 * r2 + h3 * r1 + h4 * r0
    local c
    c = d0 >> 26; h0 = d0 & 0x3ffffff
    d1 = d1 + c; c = d1 >> 26; h1 = d1 & 0x3ffffff
    d2 = d2 + c; c = d2 >> 26; h2 = d2 & 0x3ffffff
    d3 = d3 + c; c = d3 >> 26; h3 = d3 & 0x3ffffff
    d4 = d4 + c; c = d4 >> 26; h4 = d4 & 0x3ffffff
    h0 = h0 + c * 5; c = h0 >> 26; h0 = h0 & 0x3ffffff
    h1 = h1 + c
    pos = pos + 16
  end
  -- full carry
  local c
  c = h1 >> 26; h1 = h1 & 0x3ffffff
  h2 = h2 + c; c = h2 >> 26; h2 = h2 & 0x3ffffff
  h3 = h3 + c; c = h3 >> 26; h3 = h3 & 0x3ffffff
  h4 = h4 + c; c = h4 >> 26; h4 = h4 & 0x3ffffff
  h0 = h0 + c * 5; c = h0 >> 26; h0 = h0 & 0x3ffffff
  h1 = h1 + c
  -- compute h + -p
  local g0 = h0 + 5; c = g0 >> 26; g0 = g0 & 0x3ffffff
  local g1 = h1 + c; c = g1 >> 26; g1 = g1 & 0x3ffffff
  local g2 = h2 + c; c = g2 >> 26; g2 = g2 & 0x3ffffff
  local g3 = h3 + c; c = g3 >> 26; g3 = g3 & 0x3ffffff
  local g4 = h4 + c - (1 << 26)
  if g4 >= 0 then
    h0, h1, h2, h3, h4 = g0, g1, g2, g3, g4
  end
  -- h = h % 2^128 + s
  local f0 = (h0 | (h1 << 26)) & MASK
  local f1 = ((h1 >> 6) | (h2 << 20)) & MASK
  local f2 = ((h2 >> 12) | (h3 << 14)) & MASK
  local f3 = ((h3 >> 18) | (h4 << 8)) & MASK
  local k0, k1, k2, k3 = sunpack("<I4I4I4I4", key, 17)
  f0 = f0 + k0
  f1 = f1 + k1 + (f0 >> 32)
  f2 = f2 + k2 + (f1 >> 32)
  f3 = f3 + k3 + (f2 >> 32)
  return spack("<I4I4I4I4", f0 & MASK, f1 & MASK, f2 & MASK, f3 & MASK)
end

local function pad16(n) return srep("\0", (16 - n % 16) % 16) end

local function mac_data(aad, ct)
  return aad .. pad16(#aad) .. ct .. pad16(#ct) .. spack("<I8I8", #aad, #ct)
end

-- Encrypt: returns ciphertext .. 16-byte tag.
function M.seal(key, nonce, plaintext, aad)
  aad = aad or ""
  local otk = M.block(key, 0, nonce):sub(1, 32)
  local ct = M.chacha20(key, 1, nonce, plaintext)
  return ct .. M.poly1305(otk, mac_data(aad, ct))
end

-- Decrypt: input is ciphertext .. tag. Returns plaintext or nil on a bad tag.
function M.open(key, nonce, data, aad)
  aad = aad or ""
  if #data < 16 then return nil end
  local ct, tag = data:sub(1, -17), data:sub(-16)
  local otk = M.block(key, 0, nonce):sub(1, 32)
  local expect = M.poly1305(otk, mac_data(aad, ct))
  local diff = 0
  for i = 1, 16 do diff = diff | (expect:byte(i) ~ tag:byte(i)) end
  if diff ~= 0 then return nil end
  return M.chacha20(key, 1, nonce, ct)
end

return M
