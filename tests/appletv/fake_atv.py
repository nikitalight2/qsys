# Nikita Visual Arts – nikitavisual.art
# Runs the fake Companion Apple TV from the pyatv test suite on a local port
# and writes its state to a JSON file, for end-to-end tests of the plugin.
#
# Stricter than the pyatv fake: like a real Apple TV it checks the client's
# Ed25519 signature in pair-setup M5 and in pair-verify M3, and it refuses a
# pair-verify from a client it did not pair with.
# Usage: python fake_atv.py <pyatv source dir> <port file> <state file> [PIN]
import asyncio, binascii, json, os, sys, logging
sys.path.insert(0, sys.argv[1])          # pyatv source tree (for tests.fake_device)
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PublicKey
from pyatv.auth.hap_srp import hkdf_expand
from pyatv.auth.hap_tlv8 import ErrorCode, TlvValue, read_tlv, write_tlv
from pyatv.protocols.companion import server_auth
from pyatv.protocols.companion.api import SystemStatus
from pyatv.protocols.companion.connection import FrameType
from pyatv.support import chacha20
from tests.fake_device import companion as fake
from tests.fake_device.companion import FakeCompanionState, FakeCompanionServiceFactory

PORT_FILE, STATE_FILE = sys.argv[2], sys.argv[3]
PIN = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4] != "-v" else "1111"
logging.basicConfig(level=logging.DEBUG if "-v" in sys.argv else logging.WARNING)

CHECKS = {"setup_sig_ok": 0, "setup_sig_bad": 0, "verify_sig_ok": 0, "verify_sig_bad": 0,
          "verify_unknown_client": 0, "pairings": 0}
PAIRED = {}          # client identifier -> Ed25519 public key


class StrictService(fake.FakeCompanionService):
    def __init__(self, state):
        super().__init__(state)
        # PIN as a string, so leading zeros are kept ("0042")
        self.session, self.salt = server_auth.new_server_session(self.keys, PIN)

    def _send_error(self, frame, seq):
        self.send_to_client(frame, {"_pd": write_tlv({TlvValue.Error: bytes([ErrorCode.Authentication]),
                                                      TlvValue.SeqNo: bytes([seq])})})

    def _m5_setup(self, pairing_data):
        K = binascii.unhexlify(self.session.key)
        key = hkdf_expand("Pair-Setup-Encrypt-Salt", "Pair-Setup-Encrypt-Info", K)
        tlv = read_tlv(chacha20.Chacha20Cipher(key, key).decrypt(
            pairing_data[TlvValue.EncryptedData], nonce="PS-Msg05".encode()))
        x = hkdf_expand("Pair-Setup-Controller-Sign-Salt", "Pair-Setup-Controller-Sign-Info", K)
        ident, pub = tlv[TlvValue.Identifier], tlv[TlvValue.PublicKey]
        try:
            Ed25519PublicKey.from_public_bytes(pub).verify(tlv[TlvValue.Signature], x + ident + pub)
        except InvalidSignature:
            CHECKS["setup_sig_bad"] += 1
            return self._send_error(FrameType.PS_Next, 6)
        CHECKS["setup_sig_ok"] += 1
        CHECKS["pairings"] += 1
        PAIRED[ident] = pub
        super()._m5_setup(pairing_data)

    def _m1_verify(self, pairing_data):
        self._client_eph = pairing_data[TlvValue.PublicKey]
        shared = self.keys.verify.exchange(X25519PublicKey.from_public_bytes(self._client_eph))
        self._pv_key = hkdf_expand("Pair-Verify-Encrypt-Salt", "Pair-Verify-Encrypt-Info", shared)
        super()._m1_verify(pairing_data)

    def _m3_verify(self, pairing_data):
        tlv = read_tlv(chacha20.Chacha20Cipher(self._pv_key, self._pv_key).decrypt(
            pairing_data[TlvValue.EncryptedData], nonce="PV-Msg03".encode()))
        ident = tlv[TlvValue.Identifier]
        if ident not in PAIRED:
            CHECKS["verify_unknown_client"] += 1
            return self._send_error(FrameType.PV_Next, 4)
        server_pub = self.keys.verify_pub.public_bytes(encoding=serialization.Encoding.Raw,
                                                       format=serialization.PublicFormat.Raw)
        try:
            Ed25519PublicKey.from_public_bytes(PAIRED[ident]).verify(
                tlv[TlvValue.Signature], self._client_eph + ident + server_pub)
        except InvalidSignature:
            CHECKS["verify_sig_bad"] += 1
            return self._send_error(FrameType.PV_Next, 4)
        CHECKS["verify_sig_ok"] += 1
        super()._m3_verify(pairing_data)


fake.FakeCompanionService = StrictService


async def main():
    loop = asyncio.get_event_loop()
    state = FakeCompanionState()
    state.installed_apps = {"com.netflix.Netflix": "Netflix", "com.apple.TVMusic": "Music",
                            "com.google.ios.youtube": "YouTube", "com.apple.TVSettings": "Settings"}
    fac = FakeCompanionServiceFactory(state, None, loop)
    await fac.start(False)
    open(PORT_FILE, "w").write(str(fac.port))
    toggled = False
    while True:
        await asyncio.sleep(0.2)
        try:
            ctl = open(STATE_FILE + ".cmd").read().strip()
        except FileNotFoundError:
            ctl = ""
        if ctl == "sleep" and not toggled:
            state.system_status = SystemStatus.Asleep
            toggled = True
        json.dump({"has_paired": state.has_paired, "latest_button": state.latest_button,
                   "active_app": state.active_app, "powered_on": state.powered_on,
                   "system_info": {k: (v.hex() if isinstance(v, bytes) else v) for k, v in (state.system_info or {}).items()},
                   "sid": state.sid, "service_type": state.service_type,
                   "tv_rc": state.tv_rc_protocol_version, "interests": sorted(state.interests),
                   "duration": state.duration, "touch": [state.touch_width, state.touch_height],
                   "clients": len(state.clients), "checks": CHECKS},
                  open(STATE_FILE + ".tmp", "w"))
        os.replace(STATE_FILE + ".tmp", STATE_FILE)

asyncio.run(main())
