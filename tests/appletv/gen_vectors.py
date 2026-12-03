# Nikita Visual Arts – nikitavisual.art
# Writes test vectors from the Python reference libraries:
#   gen_vectors.py big   <pyatv dir>  -> 3072-bit arithmetic (plain Python ints)
#   gen_vectors.py srp   <pyatv dir>  -> SRP client values (srptools 1.0.1, as pyatv uses it)
#   gen_vectors.py opack <pyatv dir>  -> OPACK and TLV8 bytes (pyatv's own encoder)
import binascii, hashlib, os, sys

kind = sys.argv[1]
sys.path.insert(0, sys.argv[2])
from srptools import constants

N = int(constants.PRIME_3072, 16)


def h(x):
    return x.to_bytes(max(1, (x.bit_length() + 7) // 8), "big").hex()


def rnd(bits):
    return int.from_bytes(os.urandom(bits // 8), "big")


if kind == "big":
    print(h(N))
    for _ in range(3):
        a, b = rnd(3072), rnd(3072)
        print("add", h(a), h(b), h(a + b))
        a, b = max(a, b), min(a, b)
        print("sub", h(a), h(b), h(a - b))
        print("mul", h(a), h(b), h(a * b))
        x, y = rnd(512), rnd(512)
        print("mul", h(x), h(y), h(x * y))
    for a, b in [(rnd(3072) % N, rnd(3072) % N), (N - 1, N - 1), (1, rnd(3072) % N), (rnd(1000), rnd(3072) % N)]:
        print("mulmod", h(a), h(b), h(a * b % N))
    for a, b in [(rnd(3072) % N, rnd(3072) % N), (5, N - 1), (N - 1, 0)]:
        print("subm", h(a), h(b), h((a - b) % N))
    for a, e in [(5, rnd(256)), (rnd(3072) % N, rnd(3072))]:
        print("pow", h(a), h(e), h(pow(a, e, N)))

elif kind == "srp":
    from pyatv.protocols.companion.server_auth import generate_keys, new_server_session
    from srptools import SRPClientSession, SRPContext
    for pin in ["1111", "0042", "9870"]:
        server_keys = generate_keys(os.urandom(32))
        server, salt_hex = new_server_session(server_keys, pin)
        a = os.urandom(32)
        ctx = SRPContext("Pair-Setup", pin, prime=constants.PRIME_3072,
                         generator=constants.PRIME_3072_GEN, hash_func=hashlib.sha512)
        client = SRPClientSession(ctx, binascii.hexlify(a).decode())
        client.process(server.public, salt_hex)
        print(pin, a.hex(), salt_hex, server.public, client.public, client.key_proof.decode() if isinstance(client.key_proof, bytes) else client.key_proof,
              client.key.decode() if isinstance(client.key, bytes) else client.key,
              client.key_proof_hash.decode() if isinstance(client.key_proof_hash, bytes) else client.key_proof_hash)

elif kind == "opack":
    from pyatv.support import opack
    from pyatv.auth.hap_tlv8 import write_tlv
    cases = [
        {"_i": "_systemInfo", "_t": 2, "_c": {"_bf": 0, "_cf": 512, "_clFl": 128, "_i": "a1b2c3d4e5f6",
                                             "_idsID": b"0123456789abcdef0123456789abcdef0123", "_pubID": "AA:BB:CC:DD:EE:FF",
                                             "_sf": 256, "_sv": "170.18", "model": "iPhone10,6", "name": "Q-SYS Core"}, "_x": 12345},
        {"_i": "_sessionStart", "_t": 2, "_c": {"_srvT": "com.apple.tvremoteservices", "_sid": 4000000000}, "_x": 12346},
        {"_i": "_touchStart", "_t": 2, "_c": {"_height": 1000.0, "_tFl": 0, "_width": 1000.0}, "_x": 40},
        {"_i": "_hidC", "_t": 2, "_c": {"_hBtS": 1, "_hidC": 6}, "_x": 41},
        {"_i": "_interest", "_t": 1, "_c": {"_regEvents": ["SystemStatus"]}, "_x": 42},
        {"_pd": write_tlv({0: b"\x00", 6: b"\x01"}), "_pwTy": 1, "_x": 7},
        {"_i": "_mcc", "_t": 2, "_c": {"_mcc": 7, "_skpS": -10.0}, "_x": 70000},
        {"_i": "_launchApp", "_t": 2, "_c": {"_bundleID": "com.netflix.Netflix"}, "_x": 2 ** 33},
        {"k%d" % i: i for i in range(16)},
        ["a" * 40, "a" * 40, b"x" * 300, True, False, None, {"_c": {"_c": "_c"}}, [1, 2, [3]]],
        {"long": "z" * 70000},
    ]
    for c in cases:
        print(opack.pack(c).hex())
    print("TLV", write_tlv({6: b"\x05", 5: bytes(range(256)) * 2, 3: b"\x01" * 32}).hex())
