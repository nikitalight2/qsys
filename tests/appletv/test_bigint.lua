-- Nikita Visual Arts – nikitavisual.art
local U = dofile((arg[0]:match("(.*/)") or "./") .. "util.lua")
local B = U.load("bigint")
local f = io.open(os.getenv("BIG_VEC"))
local lines = {}
for l in f:lines() do lines[#lines + 1] = l end
f:close()
local N = B.from_bytes(U.unhex(lines[1]))
U.eq("roundtrip N", U.hex(B.to_bytes(N)), lines[1])
local ctx = B.mont(N)
for i = 2, #lines do
  local kind, a, b, want = lines[i]:match("(%S+) (%x+) (%x+) (%x+)")
  local A, Bv = B.from_bytes(U.unhex(a)), B.from_bytes(U.unhex(b))
  local got
  if kind == "mul" then got = B.to_bytes(B.mul(A, Bv))
  elseif kind == "add" then got = B.to_bytes(B.add(A, Bv))
  elseif kind == "sub" then got = B.to_bytes(B.sub(A, Bv))
  elseif kind == "mulmod" then got = B.to_bytes(ctx:from(ctx:mul(ctx:to(A), ctx:to(Bv))))
  elseif kind == "pow" then
    local t0 = os.clock()
    got = B.to_bytes(ctx:modexp(A, Bv))
    print(string.format("timing: modexp %d-bit exponent %.2f s (%d montmuls)", B.bitlen(Bv), os.clock() - t0, ctx.ops))
    ctx.ops = 0
  elseif kind == "subm" then got = B.to_bytes(ctx:from(ctx:subm(ctx:to(A), ctx:to(Bv))))
  end
  U.eq(kind .. " " .. i, U.hex(got), want)
end
U.done()
