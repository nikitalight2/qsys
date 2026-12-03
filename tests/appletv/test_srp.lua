-- Nikita Visual Arts – nikitavisual.art
local U = dofile((arg[0]:match("(.*/)") or "./") .. "util.lua")
local SRP = U.load("srp").init(U.load("bigint"), U.load("sha512"))
local f = io.open(os.getenv("SRP_VEC"))
for line in f:lines() do
  local pin, a, salt, B, A, M1, K, M2 = line:match("(%d+) (%x+) (%x+) (%x+) (%x+) (%x+) (%x+) (%x+)")
  local t0 = os.clock()
  local ops = 0
  local r = SRP.client(pin, U.unhex(a), U.unhex(salt), U.unhex(B), nil, function(n) ops = ops + 1 end)
  print(string.format("timing: SRP client %.2f s, %d modular multiplications", os.clock() - t0, ops))
  U.eq("srp A", U.hex(r.A), A)
  U.eq("srp M1", U.hex(r.M1), M1)
  U.eq("srp K", U.hex(r.K), K)
  U.eq("srp M2", U.hex(r.M2), M2)
end
f:close()
U.done()
