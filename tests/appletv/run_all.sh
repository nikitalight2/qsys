#!/bin/sh
# Nikita Visual Arts – nikitavisual.art
# Runs every Apple TV plugin test. Needs: lua5.3, lua-socket, and a Python
# virtualenv with pyatv's dependencies (cryptography, srptools 1.0.1,
# chacha20poly1305-reuseable) plus a pyatv source checkout (for the fake
# Apple TV and the reference encoders).
#   PY=/path/to/venv/bin/python PYATV=/path/to/pyatv sh tests/appletv/run_all.sh
# Build the plugin first: python3 tools/build_appletv.py
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
WORK=$(mktemp -d)
PY=${PY:-python3}
: "${PYATV:?set PYATV to a pyatv source checkout}"
FAILED=0
cd "$HERE"

run() {   # run <label> <command...>: print the summary line, remember failures
  label=$1; shift
  if "$@" > "$WORK/out.txt" 2>&1; then
    printf '%-52s %s\n' "$label" "$(tail -1 "$WORK/out.txt")"
  else
    printf '%-52s FAILED\n' "$label"
    grep -E "FAIL|rror" "$WORK/out.txt" | head -20
    FAILED=1
  fi
  grep -E "^timing|longest callback|PIN used" "$WORK/out.txt" | sed 's/^/    /' || true
}

FAKE=""
start_fake() {   # start_fake <PIN>
  stop_fake
  rm -f "$WORK/port" "$WORK/state"
  "$PY" fake_atv.py "$PYATV" "$WORK/port" "$WORK/state" "$1" > "$WORK/fake.log" 2>&1 &
  FAKE=$!
  i=0
  while [ ! -s "$WORK/port" ] && [ $i -lt 50 ]; do sleep 0.2; i=$((i + 1)); done
}
stop_fake() { if [ -n "$FAKE" ]; then kill "$FAKE" 2>/dev/null || true; wait "$FAKE" 2>/dev/null || true; FAKE=""; fi; }
trap 'stop_fake; rm -rf "$WORK"' EXIT

echo "== crypto and codecs (vectors from RFCs and from the Python reference libraries)"
"$PY" - > "$WORK/hkdf.txt" <<'PYEOF'
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives import hashes
import os
for salt,info,ikm,l in [(b"",b"ClientEncrypt-main",os.urandom(32),32),(b"Pair-Verify-Encrypt-Salt",b"Pair-Verify-Encrypt-Info",os.urandom(32),32),(os.urandom(200),os.urandom(10),os.urandom(5),150)]:
    print(ikm.hex(),salt.hex(),info.hex(),l,HKDF(algorithm=hashes.SHA512(),length=l,salt=salt or None,info=info).derive(ikm).hex())
PYEOF
for k in big srp opack; do "$PY" gen_vectors.py $k "$PYATV" > "$WORK/$k.txt"; done
run "SHA-512 / HMAC / HKDF"          env HKDF_VEC="$WORK/hkdf.txt" lua5.3 test_sha512.lua
run "ChaCha20-Poly1305"              lua5.3 test_chachapoly.lua
run "X25519 / Ed25519"               lua5.3 test_curve25519.lua
run "3072-bit arithmetic"            env BIG_VEC="$WORK/big.txt" lua5.3 test_bigint.lua
run "SRP client (srptools 1.0.1)"    env SRP_VEC="$WORK/srp.txt" lua5.3 test_srp.lua
run "OPACK / TLV8 (pyatv)"           env OPACK_VEC="$WORK/opack.txt" lua5.3 test_opack.lua

echo "== end to end against the fake Apple TV (checks our signatures)"
start_fake 0042
run "client, PIN 0042"               env ATV_PIN=0042 ATV_PORT_FILE="$WORK/port" ATV_STATE_FILE="$WORK/state" lua5.3 test_e2e.lua

echo "== built .qplug in the Q-SYS mock"
for mode in normal split batch; do
  pin=1111; [ "$mode" = split ] && pin=0042   # one run types a PIN that starts with zeros
  start_fake $pin
  rm -rf "$WORK/media"
  rx=$mode; [ "$mode" = normal ] && rx=""
  run "plugin, network data $mode, PIN $pin"   env ATV_PIN=$pin ATV_RX="$rx" ATV_MEDIA="$WORK/media" ATV_PORT_FILE="$WORK/port" ATV_STATE_FILE="$WORK/state" lua5.3 test_plugin.lua
done
stop_fake

if [ $FAILED -ne 0 ]; then echo "SOME TESTS FAILED"; exit 1; fi
echo "ALL TESTS PASSED"
