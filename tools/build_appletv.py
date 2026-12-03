#!/usr/bin/env python3
# Nikita Visual Arts – nikitavisual.art
# Builds plugins/NikitaAppleTV.qplug from src/appletv/*.lua:
# design-time part first, then the runtime modules (each wrapped in its own
# function scope) and the runtime glue inside `if Controls then ... end`.
import base64, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "src" / "appletv"
OUT = ROOT / "plugins" / "NikitaAppleTV.qplug"

MODULES = [  # (variable, file, init expression or None)
    ("SHA", "sha512.lua", None),
    ("CP", "chachapoly.lua", None),
    ("CURVE", "curve25519.lua", "CURVE.init(SHA)"),
    ("BIG", "bigint.lua", None),
    ("SRP", "srp.lua", "SRP.init(BIG, SHA)"),
    ("OPACK", "opack.lua", None),
    ("RNG", "rng.lua", None),
    ("Companion", "companion.lua", None),
]

def b64(name):
    return base64.b64encode((ROOT / "assets" / "brand" / name).read_bytes()).decode()

def main():
    design = (SRC / "plugin_design.lua").read_text(encoding="utf-8")
    design = design.replace("@@LOGO_HORIZONTAL@@", b64("logo-horizontal.png"))
    design = design.replace("@@LOGO_ICON@@", b64("logo-icon.png"))
    parts = [design.rstrip() + "\n\n",
             "-- ============================================================\n",
             "-- Runtime\n",
             "-- ============================================================\n",
             "if Controls then\n"]
    for var, fname, init in MODULES:
        body = (SRC / fname).read_text(encoding="utf-8").rstrip()
        parts.append(f"\n-- ---------- module: {fname} ----------\n")
        parts.append(f"local {var} = (function()\n{body}\nend)()\n")
        if init:
            parts.append(f"{init}\n")
    parts.append("\n-- ---------- plugin runtime ----------\n")
    parts.append((SRC / "runtime.lua").read_text(encoding="utf-8").rstrip() + "\n")
    parts.append("end\n")
    OUT.write_text("".join(parts), encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size} bytes)")

if __name__ == "__main__":
    main()
