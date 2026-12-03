-- Nikita Visual Arts – nikitavisual.art
local U = dofile((arg[0]:match("(.*/)") or "./") .. "util.lua")
local O = U.load("opack")
local d, b, a = O.dict, O.bytes, O.array
local tlv1 = O.tlv_pack({ { 0, "\0" }, { 6, "\1" } })
local k16 = {}
for i = 0, 15 do k16[#k16 + 1] = { "k" .. i, i } end
local cases = {
  d{ {"_i","_systemInfo"}, {"_t",2}, {"_c", d{ {"_bf",0},{"_cf",512},{"_clFl",128},{"_i","a1b2c3d4e5f6"},{"_idsID",b("0123456789abcdef0123456789abcdef0123")},{"_pubID","AA:BB:CC:DD:EE:FF"},{"_sf",256},{"_sv","170.18"},{"model","iPhone10,6"},{"name","Q-SYS Core"} }}, {"_x",12345} },
  d{ {"_i","_sessionStart"}, {"_t",2}, {"_c", d{ {"_srvT","com.apple.tvremoteservices"},{"_sid",4000000000} }}, {"_x",12346} },
  d{ {"_i","_touchStart"}, {"_t",2}, {"_c", d{ {"_height",1000.0},{"_tFl",0},{"_width",1000.0} }}, {"_x",40} },
  d{ {"_i","_hidC"}, {"_t",2}, {"_c", d{ {"_hBtS",1},{"_hidC",6} }}, {"_x",41} },
  d{ {"_i","_interest"}, {"_t",1}, {"_c", d{ {"_regEvents", a{"SystemStatus"}} }}, {"_x",42} },
  d{ {"_pd", b(tlv1)}, {"_pwTy",1}, {"_x",7} },
  d{ {"_i","_mcc"}, {"_t",2}, {"_c", d{ {"_mcc",7},{"_skpS",-10.0} }}, {"_x",70000} },
  d{ {"_i","_launchApp"}, {"_t",2}, {"_c", d{ {"_bundleID","com.netflix.Netflix"} }}, {"_x",1 << 33} },
  d(k16),
  a{ string.rep("a",40), string.rep("a",40), b(string.rep("x",300)), true, false, O.null, d{ {"_c", d{ {"_c","_c"} }} }, a{1,2,a{3}} },
  d{ {"long", string.rep("z", 70000)} },
}
local want = {}
for l in io.lines(os.getenv("OPACK_VEC")) do want[#want + 1] = l end
for i, c in ipairs(cases) do
  local packed = O.pack(c)
  U.eq("pack case " .. i, U.hex(packed), want[i])
end
-- unpack: decode python output and check fields
local s = O.unpack(U.unhex(want[1]))
U.eq("unpack _i", s._i, "_systemInfo")
U.eq("unpack _c._cf", s._c._cf, 512)
U.eq("unpack _c._idsID", s._c._idsID, "0123456789abcdef0123456789abcdef0123")
local t = O.unpack(U.unhex(want[3]))
U.eq("unpack float", t._c._height, 1000.0)
local arr = O.unpack(U.unhex(want[10]))
U.eq("unpack ref string", arr[2], string.rep("a", 40))
U.eq("unpack ref nested", arr[7]._c._c, "_c")
U.eq("unpack null", arr[6], O.null)
U.eq("unpack nested arr", arr[8][3][1], 3)
local k = O.unpack(U.unhex(want[9]))
U.eq("unpack endless dict", k.k15, 15)
U.eq("unpack long string", #O.unpack(U.unhex(want[11])).long, 70000)
local x = O.unpack(U.unhex(want[8]))
U.eq("unpack 8-byte int", x._x, 1 << 33)
-- TLV
local tl = want[#want]:match("TLV (%x+)")
local big = {}
for i = 0, 255 do big[#big + 1] = string.char(i) end
big = table.concat(big):rep(2)
U.eq("tlv pack", U.hex(O.tlv_pack({ { 6, "\5" }, { 5, big }, { 3, string.rep("\1", 32) } })), tl)
local r = O.tlv_unpack(U.unhex(tl))
U.eq("tlv unpack split", r[5], big)
U.eq("tlv unpack seq", r[6], "\5")
U.done()
