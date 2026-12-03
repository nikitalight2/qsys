-- Nikita Visual Arts – nikitavisual.art
-- SRP-6a client for HomeKit-style pair-setup: 3072-bit group (RFC 5054),
-- SHA-512, username "Pair-Setup". Byte handling follows the reference
-- client used by the open-source Apple TV tools (srptools 1.0.1):
-- integers are hashed in their minimal big-endian form, u and k use the
-- padded form, the salt is used as raw bytes.

local M = {}
local BIG, SHA

local N_HEX = "FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B139B22514A08798E3404DDEF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7EDEE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3DC2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F83655D23DCA3AD961C62F356208552BB9ED529077096966D670C354E4ABC9804F1746C08CA18217C32905E462E36CE3BE39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9DE2BCBF6955817183995497CEA956AE515D2261898FA051015728E5A8AAAC42DAD33170D04507A33A85521ABDF1CBA64ECFB850458DBEF0A8AEA71575D060C7DB3970F85A6E1E4C7ABF5AE8CDB0933D71E8C94E04A25619DCEE3D2261AD2EE6BF12FFA06D98A0864D87602733EC86A64521F2B18177B200CBBE117577A615D6C770988C0BAD946E208E24FA074E5AB3143DB5BFCE0FD108E4B82D120A93AD2CAFFFFFFFFFFFFFFFF"
local USER = "Pair-Setup"

local function unhex(h) return (h:gsub("..", function(x) return string.char(tonumber(x, 16)) end)) end

-- strip leading zero bytes (Python int -> minimal bytes)
local function minimal(s)
  local i = 1
  while i < #s and s:byte(i) == 0 do i = i + 1 end
  return s:sub(i)
end

local function xor(a, b)
  local out = {}
  for i = 1, #a do out[i] = string.char(a:byte(i) ~ b:byte(i)) end
  return table.concat(out)
end

function M.init(bigint, sha)
  BIG, SHA = bigint, sha
  M.N_bytes = unhex(N_HEX)
  M.N = BIG.from_bytes(M.N_bytes)
  M.PADLEN = #M.N_bytes
  return M
end

-- Lazily built Montgomery context (costs a few thousand limb operations).
local ctx
local function context()
  if not ctx then ctx = BIG.mont(M.N) end
  return ctx
end
M.context = context

local function H(s) return SHA.sha512(s) end

-- Client public value A = g^a mod N (minimal bytes). a: raw private bytes.
function M.public(a_bytes, on_op)
  local c = context()
  c.on_op = on_op
  local A = c:from(c:pow(c:to(BIG.from_int(5)), BIG.from_bytes(a_bytes)))
  c.on_op = nil
  return BIG.to_bytes(A)
end

-- Full client computation. Returns a table:
--   A (minimal bytes), M1 (client proof), K (session key, 64 bytes),
--   M2 (the proof the device is expected to send back).
-- on_op(count) is called after every modular multiplication (used to yield).
function M.client(pin, a_bytes, salt, B_bytes, A_bytes, on_op)
  local c = context()
  c.on_op = on_op
  local N_bytes, pad = M.N_bytes, M.PADLEN
  local B = BIG.from_bytes(B_bytes)
  if BIG.is_zero(B) or BIG.cmp(B, M.N) >= 0 then
    -- B mod N == 0 is rejected; B >= N is reduced like Python would
    local r = c:from(c:to(B)) -- reduce mod N is not needed for valid devices
    if BIG.is_zero(r) then return nil, "invalid device public key" end
  end
  local a = BIG.from_bytes(a_bytes)
  A_bytes = A_bytes or M.public(a_bytes, on_op)
  c.on_op = on_op
  local A = BIG.from_bytes(A_bytes)

  local k = BIG.from_bytes(H(N_bytes .. BIG.to_bytes(BIG.from_int(5), pad)))
  local x = BIG.from_bytes(H(salt .. H(USER .. ":" .. pin)))
  local u = BIG.from_bytes(H(BIG.to_bytes(A, pad) .. BIG.to_bytes(B, pad)))

  local gM = c:to(BIG.from_int(5))
  local vM = c:pow(gM, x)                    -- g^x
  local kvM = c:mul(c:to(k), vM)             -- k*g^x
  local baseM = c:subm(c:to(B), kvM)         -- B - k*g^x
  local e = BIG.add(a, BIG.mul(u, x))        -- a + u*x
  local S = c:from(c:pow(baseM, e))
  c.on_op = nil

  local K = H(BIG.to_bytes(S))
  local hNg = minimal(xor(H(N_bytes), H("\5")))
  local hI = minimal(H(USER))
  local M1 = H(hNg .. hI .. salt .. A_bytes .. BIG.to_bytes(B) .. K)
  local M2 = H(A_bytes .. M1 .. K)
  return { A = A_bytes, M1 = M1, K = K, M2 = M2 }
end

return M
