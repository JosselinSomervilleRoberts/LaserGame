"""PlatformIO pre-build hook; generation cannot contact or reset equipment."""
import os
from pathlib import Path
import shlex
import subprocess

Import("env")

project = Path(env.subst("$PROJECT_DIR"))
arguments = [os.environ.get("NODE", "node"), str(project / "scripts" / "sync-equipment.mjs")]
command = subprocess.list2cmdline(arguments) if os.name == "nt" else shlex.join(arguments)
if env.Execute(command) != 0:
    raise RuntimeError("Equipment defaults generation failed; firmware build stopped")
arguments = [os.environ.get("NODE", "node"), str(project / "scripts" / "sync-lcd-icons.mjs")]
command = subprocess.list2cmdline(arguments) if os.name == "nt" else shlex.join(arguments)
if env.Execute(command) != 0:
    raise RuntimeError("LCD icon generation failed; firmware build stopped")
