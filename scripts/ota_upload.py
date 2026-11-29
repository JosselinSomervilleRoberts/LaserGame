"""Run the bundled ESP8266 updater; password arrives on stdin, never argv."""
import importlib.util
import json
import logging
from pathlib import Path
import random
import socket
import sys


def main():
    config = json.loads(sys.stdin.readline(2048))
    image = Path(config["image"])
    if image.name != "firmware.bin" or image.parent.name not in ("gun", "plastron") or image.with_suffix(".bin.signed").exists():
        raise ValueError("Only normal role firmware without sidecars is supported")
    tool = Path.home() / ".platformio/packages/framework-arduinoespressif8266/tools/espota.py"
    spec = importlib.util.spec_from_file_location("espota", tool)
    updater = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(updater)
    logging.disable(logging.CRITICAL)
    updater.PROGRESS = True
    updater.update_progress = lambda value: print(json.dumps({"progress": max(0, min(100, round(value * 100)))}), flush=True)
    remote = config.get("ip", "192.168.4.1")
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as route:
        route.connect((remote, 8266))
        local = route.getsockname()[0]
    if not local.startswith("192.168.4."):
        raise ValueError("Join the arena Wi-Fi before uploading")
    result = updater.serve(remote, local, 8266, random.randint(10000, 60000), config["password"], str(image))
    print(json.dumps({"done": result == 0}), flush=True)
    raise SystemExit(result)


if __name__ == "__main__": main()
