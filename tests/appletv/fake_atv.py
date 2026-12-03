# Nikita Visual Arts – nikitavisual.art
# Runs the fake Companion Apple TV from the pyatv test suite on a local port
# and writes its state to a JSON file, for end-to-end tests of the plugin.
import asyncio, json, sys, logging
sys.path.insert(0, sys.argv[1])          # pyatv source tree (for tests.fake_device)
from tests.fake_device.companion import FakeCompanionState, FakeCompanionServiceFactory
from pyatv.protocols.companion.api import SystemStatus

PORT_FILE, STATE_FILE = sys.argv[2], sys.argv[3]
logging.basicConfig(level=logging.DEBUG if "-v" in sys.argv else logging.WARNING)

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
                   "duration": state.duration, "touch": [state.touch_width, state.touch_height]},
                  open(STATE_FILE + ".tmp", "w"))
        import os; os.replace(STATE_FILE + ".tmp", STATE_FILE)

asyncio.run(main())
