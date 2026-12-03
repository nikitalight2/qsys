-- Nikita Visual Arts – nikitavisual.art
-- Test helpers.
local U = {}
U.HERE = debug.getinfo(1, "S").source:match("^@(.*/)") or "./"
U.ROOT = U.HERE .. "../../"
local SRC = (os.getenv("ATV_SRC") or (U.ROOT .. "src/appletv")) .. "/"
function U.load(name) return dofile(SRC .. name .. ".lua") end
function U.hex(s) return (s:gsub(".", function(c) return string.format("%02x", c:byte()) end)) end
function U.unhex(h) h = h:gsub("%s", "") return (h:gsub("..", function(x) return string.char(tonumber(x, 16)) end)) end
U.fails = 0
function U.eq(name, got, want)
  if got == want then print("PASS " .. name) else
    U.fails = U.fails + 1
    print("FAIL " .. name .. "\n  got  " .. tostring(got) .. "\n  want " .. tostring(want))
  end
end
function U.done() if U.fails > 0 then print(U.fails .. " FAILED") os.exit(1) else print("ALL OK") end end
return U
