-- Nikita Visual Arts – nikitavisual.art
local U = dofile((arg[0]:match("(.*/)") or "./") .. "util.lua")
local S = U.load("sha512")
U.eq("sha512 empty", U.hex(S.sha512("")), "cf83e1357eefb8bdf1542850d66d8007d620e4050b5715dc83f4a921d36ce9ce47d0d13c5d85f2b0ff8318d2877eec2f63b931bd47417a81a538327af927da3e")
U.eq("sha512 abc", U.hex(S.sha512("abc")), "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f")
U.eq("sha512 896bit", U.hex(S.sha512("abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu")), "8e959b75dae313da8cf4f72814fc143f8f7779c6eb9f7fa17299aeadb6889018501d289e4900f7e4331b99dec4b5433ac7d329eeb6dd26545e96e55b874be909")
-- RFC 4231 test case 2
U.eq("hmac-sha512 tc2", U.hex(S.hmac("Jefe", "what do ya want for nothing?")), "164b7a7bfcf819e2e395fbe73b56e0a387bd64222e831fd610270cd7ea2505549758bf75c05a994a6d034f65f8f0e6fdcaeab1a34d4a6b4b636e070a38bce737")
-- RFC 4231 test case 6 (key longer than block)
U.eq("hmac-sha512 tc6", U.hex(S.hmac(string.rep("\170", 131), "Test Using Larger Than Block-Size Key - Hash Key First")), "80b24263c7c1a3ebb71493c1dd7be8b49b46d1f41b4aeec1121b013783f8f3526b56d037e05f2598bd0fd2215d6a1e5295e64f73f63f0aec8b915a985d786598")
-- HKDF-SHA512 cross-checked with python cryptography (computed below by run script)
local f = io.open(os.getenv("HKDF_VEC") or "/dev/null")
if f then for line in f:lines() do
  local ikm, salt, info, len, out = line:match("(%x*) (%x*) (%x*) (%d+) (%x+)")
  if ikm then U.eq("hkdf " .. len, U.hex(S.hkdf(U.unhex(ikm), U.unhex(salt), U.unhex(info), tonumber(len))), out) end
end f:close() end
U.done()
