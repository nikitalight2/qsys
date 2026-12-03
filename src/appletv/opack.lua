-- Nikita Visual Arts – nikitavisual.art
-- OPACK (Apple binary serialization) and TLV8 codecs.
--
-- Lua mapping when packing:
--   Lua string        -> OPACK string (UTF-8)
--   O.bytes(s)        -> OPACK data
--   integer / float   -> OPACK integer / double
--   true / false      -> booleans,  O.null -> null
--   O.dict{ {k,v}, ...} ordered dictionary,  O.array{...} array
--   plain Lua table with string keys -> dictionary (keys sorted)
-- Unpacking returns Lua values: strings and data both become Lua strings,
-- dictionaries become plain tables, arrays become sequences, null -> O.null.

local O = {}
local spack, sunpack, schar = string.pack, string.unpack, string.char

O.null = setmetatable({}, { __tostring = function() return "null" end })
local BYTES, DICT, ARRAY = {}, {}, {}

function O.bytes(s) return { [BYTES] = s } end
function O.dict(pairs_list) return { [DICT] = pairs_list } end
function O.array(list) return { [ARRAY] = list } end
function O.is_bytes(v) return type(v) == "table" and v[BYTES] ~= nil end

local function le(n, size) return spack("<I" .. size, n) end

local function pack_value(v, objects, index)
  local out
  local tv = type(v)
  if v == nil or v == O.null then
    out = "\4"
  elseif tv == "boolean" then
    out = v and "\1" or "\2"
  elseif tv == "number" then
    if math.type(v) == "float" then
      out = "\54" .. spack("<d", v)
    elseif v < 0 then
      error("opack: negative integers are not supported")
    elseif v < 0x28 then
      out = schar(v + 8)
    elseif v <= 0xff then
      out = "\48" .. le(v, 1)
    elseif v <= 0xffff then
      out = "\49" .. le(v, 2)
    elseif v <= 0xffffffff then
      out = "\50" .. le(v, 4)
    else
      out = "\51" .. spack("<i8", v)
    end
  elseif tv == "string" then
    local n = #v
    if n <= 0x20 then out = schar(0x40 + n) .. v
    elseif n <= 0xff then out = "\97" .. le(n, 1) .. v
    elseif n <= 0xffff then out = "\98" .. le(n, 2) .. v
    elseif n <= 0xffffff then out = "\99" .. le(n, 3) .. v
    else out = "\100" .. le(n, 4) .. v end
  elseif tv == "table" and v[BYTES] then
    local d = v[BYTES]
    local n = #d
    if n <= 0x20 then out = schar(0x70 + n) .. d
    elseif n <= 0xff then out = "\145" .. le(n, 1) .. d
    elseif n <= 0xffff then out = "\146" .. le(n, 2) .. d
    else out = "\147" .. le(n, 4) .. d end
  elseif tv == "table" then
    local parts = {}
    local count
    if v[ARRAY] then
      local list = v[ARRAY]
      count = #list
      for i = 1, count do parts[#parts + 1] = pack_value(list[i], objects, index) end
      out = schar(0xD0 + math.min(count, 15))
    else
      local plist = v[DICT]
      if not plist then
        plist = {}
        local keys = {}
        for k in pairs(v) do keys[#keys + 1] = k end
        table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
        for _, k in ipairs(keys) do plist[#plist + 1] = { k, v[k] } end
      end
      count = #plist
      for i = 1, count do
        parts[#parts + 1] = pack_value(plist[i][1], objects, index)
        parts[#parts + 1] = pack_value(plist[i][2], objects, index)
      end
      out = schar(0xE0 + math.min(count, 15))
    end
    out = out .. table.concat(parts)
    if count >= 15 then out = out .. "\3" end
  else
    error("opack: cannot pack " .. tv)
  end

  -- Same reference rule as the reference implementation: a repeated
  -- encoding (longer than one byte) is replaced by its index.
  local idx = index[out]
  if idx then
    if idx < 0x21 then out = schar(0xA0 + idx)
    elseif idx <= 0xff then out = "\193" .. le(idx, 1)
    elseif idx <= 0xffff then out = "\194" .. le(idx, 2)
    else out = "\195" .. le(idx, 4) end
  elseif #out > 1 then
    index[out] = #objects
    objects[#objects + 1] = out
  end
  return out
end

function O.pack(v) return pack_value(v, {}, {}) end

-- ---------- unpack ----------
local function add_obj(objects, seen, tag, value)
  local key = tag .. "\0" .. tostring(value)
  if not seen[key] then
    seen[key] = true
    objects[#objects + 1] = value
  end
end

local function unpack_value(d, pos, objects, seen)
  local t = d:byte(pos)
  if not t then error("opack: truncated") end
  pos = pos + 1
  if t == 0x01 then return true, pos
  elseif t == 0x02 then return false, pos
  elseif t == 0x04 then return O.null, pos
  elseif t == 0x05 then
    local v = d:sub(pos, pos + 15)
    add_obj(objects, seen, "u", v)
    return v, pos + 16
  elseif t == 0x06 then
    local v = sunpack("<i8", d, pos)
    add_obj(objects, seen, "i", v)
    return v, pos + 8
  elseif t >= 0x08 and t <= 0x2F then
    return t - 8, pos
  elseif t == 0x35 then
    local v = sunpack("<f", d, pos)
    add_obj(objects, seen, "f", v)
    return v, pos + 4
  elseif t == 0x36 then
    local v = sunpack("<d", d, pos)
    add_obj(objects, seen, "f", v)
    return v, pos + 8
  elseif t & 0xF0 == 0x30 then
    local nb = 1 << (t & 0xF)
    local v
    if nb == 8 then v = sunpack("<i8", d, pos) else v = sunpack("<I" .. nb, d, pos) end
    add_obj(objects, seen, "i", v)
    return v, pos + nb
  elseif t >= 0x40 and t <= 0x60 then
    local n = t - 0x40
    local v = d:sub(pos, pos + n - 1)
    add_obj(objects, seen, "s", v)
    return v, pos + n
  elseif t > 0x60 and t <= 0x64 then
    local nb = t & 0xF
    local n = sunpack("<I" .. nb, d, pos)
    local v = d:sub(pos + nb, pos + nb + n - 1)
    add_obj(objects, seen, "s", v)
    return v, pos + nb + n
  elseif t >= 0x70 and t <= 0x90 then
    local n = t - 0x70
    local v = d:sub(pos, pos + n - 1)
    add_obj(objects, seen, "b", v)
    return v, pos + n
  elseif t >= 0x91 and t <= 0x94 then
    local nb = 1 << ((t & 0xF) - 1)
    local n = sunpack("<I" .. nb, d, pos)
    local v = d:sub(pos + nb, pos + nb + n - 1)
    add_obj(objects, seen, "b", v)
    return v, pos + nb + n
  elseif t & 0xF0 == 0xD0 then
    local count = t & 0xF
    local out = {}
    if count == 0xF then
      while d:byte(pos) ~= 0x03 do
        local v
        v, pos = unpack_value(d, pos, objects, seen)
        out[#out + 1] = v
      end
      pos = pos + 1
    else
      for i = 1, count do
        out[i], pos = unpack_value(d, pos, objects, seen)
      end
    end
    return out, pos
  elseif t & 0xE0 == 0xE0 then
    local count = t & 0xF
    local out = {}
    local function one()
      local k, v
      k, pos = unpack_value(d, pos, objects, seen)
      v, pos = unpack_value(d, pos, objects, seen)
      if k == nil then error("opack: bad dictionary key") end
      if type(k) == "table" then k = tostring(k) end
      out[k] = v
    end
    if count == 0xF then
      while d:byte(pos) ~= 0x03 do one() end
      pos = pos + 1
    else
      for _ = 1, count do one() end
    end
    return out, pos
  elseif t >= 0xA0 and t <= 0xC0 then
    local v = objects[t - 0xA0 + 1]
    if v == nil then error("opack: bad reference") end
    return v, pos
  elseif t >= 0xC1 and t <= 0xC4 then
    local nb = t - 0xC0
    local idx = sunpack("<I" .. nb, d, pos)
    local v = objects[idx + 1]
    if v == nil then error("opack: bad reference") end
    return v, pos + nb
  end
  error(string.format("opack: unknown type 0x%02X", t))
end

function O.unpack(d)
  local v, pos = unpack_value(d, 1, {}, {})
  return v, pos
end

-- ---------- TLV8 ----------
-- items: list of { tag, value } in order. Values over 255 bytes are split.
function O.tlv_pack(items)
  local out = {}
  for _, it in ipairs(items) do
    local tag, v = it[1], it[2]
    local pos = 1
    while pos <= #v do
      local chunk = v:sub(pos, pos + 254)
      out[#out + 1] = schar(tag, #chunk) .. chunk
      pos = pos + 255
    end
  end
  return table.concat(out)
end

function O.tlv_unpack(d)
  local r, pos = {}, 1
  while pos + 1 <= #d do
    local tag, n = d:byte(pos), d:byte(pos + 1)
    local v = d:sub(pos + 2, pos + 1 + n)
    r[tag] = (r[tag] or "") .. v
    pos = pos + 2 + n
  end
  return r
end

O.TLV = { Method = 0, Identifier = 1, Salt = 2, PublicKey = 3, Proof = 4, EncryptedData = 5,
  SeqNo = 6, Error = 7, BackOff = 8, Signature = 10, Name = 17 }

return O
