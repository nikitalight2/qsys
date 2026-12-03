#!/bin/sh
# Nikita Visual Arts – nikitavisual.art
# Runs every Apple TV plugin test. Needs: lua5.3, lua-socket, and a Python
# virtualenv with pyatv's dependencies (cryptography, srptools 1.0.1,
# chacha20poly1305-reuseable) plus a pyatv source checkout for the fake device.
#   PY=/path/to/venv/bin/python PYATV=/path/to/pyatv sh tests/appletv/run_all.sh
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
WORK=$(mktemp -d)
PY=${PY:-python3}
cd "$HERE"
echo "== crypto and codecs (vectors from RFCs and from the Python reference libraries)"
"$PY" - > "$WORK/hkdf.txt" <<'PYEOF'
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives import hashes
import os
for salt,info,ikm,l in [(b"",b"ClientEncrypt-main",os.urandom(32),32),(b"Pair-Verify-Encrypt-Salt",b"Pair-Verify-Encrypt-Info",os.urandom(32),32),(os.urandom(200),os.urandom(10),os.urandom(5),150)]:
    print(ikm.hex(),salt.hex(),info.hex(),l,HKDF(algorithm=hashes.SHA512(),length=l,salt=salt or None,info=info).derive(ikm).hex())
PYEOF
HKDF_VEC="$WORK/hkdf.txt" lua5.3 test_sha512.lua | tail -1
lua5.3 test_chachapoly.lua | tail -1
lua5.3 test_curve25519.lua | tail -1
echo "== end to end against the fake Apple TV"
"$PY" fake_atv.py "$PYATV" "$WORK/port" "$WORK/state" > "$WORK/fake.log" 2>&1 &
FAKE=$!
sleep 2
ATV_PORT_FILE="$WORK/port" ATV_STATE_FILE="$WORK/state" lua5.3 test_e2e.lua | tail -1
kill $FAKE; sleep 0.5
"$PY" fake_atv.py "$PYATV" "$WORK/port" "$WORK/state" > "$WORK/fake.log" 2>&1 &
FAKE=$!
sleep 2
ATV_MEDIA="$WORK/media" ATV_PORT_FILE="$WORK/port" ATV_STATE_FILE="$WORK/state" lua5.3 test_plugin.lua | tail -1
kill $FAKE
rm -rf "$WORK"
