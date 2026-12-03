-- Nikita Visual Arts – nikitavisual.art
local U = dofile((arg[0]:match("(.*/)") or "./") .. "util.lua")
local C = U.load("chachapoly")
-- RFC 8439 2.3.2 block
U.eq("chacha block", U.hex(C.block(U.unhex("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"), 1, U.unhex("000000090000004a00000000"))),
 "10f1e7e4d13b5915500fdd1fa32071c4c7d1f4c733c068030422aa9ac3d46c4ed2826446079faa0914c2d705d98b02a2b5129cd1de164eb9cbd083e8a2503c4e")
-- RFC 8439 2.5.2 poly1305
U.eq("poly1305", U.hex(C.poly1305(U.unhex("85d6be7857556d337f4452fe42d506a80103808afb0db2fd4abff6af4149f51b"), "Cryptographic Forum Research Group")), "a8061dc1305136c6c22b8baf0c0127a9")
-- RFC 8439 2.8.2 AEAD
local pt = "Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it."
local key = U.unhex("808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f")
local nonce = U.unhex("070000004041424344454647")
local aad = U.unhex("50515253c0c1c2c3c4c5c6c7")
local sealed = C.seal(key, nonce, pt, aad)
U.eq("aead ct+tag", U.hex(sealed), "d31a8d34648e60db7b86afbc53ef7ec2a4aded51296e08fea9e2b5a736ee62d63dbea45e8ca9671282fafb69da92728b1a71de0a9e060b2905d6a5b67ecd3b3692ddbd7f2d778b8c9803aee328091b58fab324e4fad675945585808b4831d7bc3ff4def08e4b7a9de576d26586cec64b6116" .. "1ae10b594f09e26a7e902ecbd0600691")
U.eq("aead open", C.open(key, nonce, sealed, aad), pt)
U.eq("aead tamper", C.open(key, nonce, sealed:sub(1, -2) .. "x", aad), nil)
-- RFC 8439 A.3 poly1305 edge vectors
U.eq("poly edge 2^130-5", U.hex(C.poly1305(U.unhex("0200000000000000000000000000000000000000000000000000000000000000"), U.unhex("ffffffffffffffffffffffffffffffff"))), "03000000000000000000000000000000")
U.eq("poly edge s wrap", U.hex(C.poly1305(U.unhex("02000000000000000000000000000000ffffffffffffffffffffffffffffffff"), U.unhex("02000000000000000000000000000000"))), "03000000000000000000000000000000")
U.eq("poly edge 3", U.hex(C.poly1305(U.unhex("0100000000000000000000000000000000000000000000000000000000000000"), U.unhex("fffffffffffffffffffffffffffffffff0ffffffffffffffffffffffffffffff11000000000000000000000000000000"))), "05000000000000000000000000000000")
U.eq("poly edge 4", U.hex(C.poly1305(U.unhex("0100000000000000000000000000000000000000000000000000000000000000"), U.unhex("fffffffffffffffffffffffffffffffffbfefefefefefefefefefefefefefefe01010101010101010101010101010101"))), "00000000000000000000000000000000")
-- random cross-check vs python
local f = io.open(os.getenv("AEAD_VEC") or "/dev/null")
if f then for line in f:lines() do
  local k, n, a, p, o = line:match("(%x*) (%x*) (%x*) (%x*) (%x*)")
  if k then U.eq("aead py len " .. #p // 2, U.hex(C.seal(U.unhex(k), U.unhex(n), U.unhex(p), U.unhex(a))), o) end
end f:close() end
U.done()
