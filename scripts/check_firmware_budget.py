"""PlatformIO post-build/upload hook: fail closed on stale or oversized builds."""
import sys
from pathlib import Path

Import("env")
sys.path.insert(0, str(Path(env.subst("$PROJECT_DIR")) / "scripts"))
from firmware_budget import check_build


def check(source, target, env):
    # Also runs before upload and on an up-to-date build, not only after relinking.
    image = Path(env.subst("$BUILD_DIR/${PROGNAME}.bin"))
    size_tool = env.WhereIs(env.subst("$SIZETOOL"))
    if not size_tool:
        raise RuntimeError("ESP8266 size tool unavailable; firmware budget not verified")
    check_build(image, env.subst("$PIOENV"), size_tool)


env.AddPostAction("$BUILD_DIR/${PROGNAME}.bin", check)
env.AddPostAction("buildprog", check)
env.AlwaysBuild("buildprog")
env.AddPreAction("upload", check)
