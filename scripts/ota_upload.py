"""Run the bundled ESP8266 updater; password arrives on stdin, never argv."""
import importlib.util
import json
import logging
from pathlib import Path
import random
import socket
import sys
import ipaddress


def private_ipv4(value):
    try:
        address = ipaddress.IPv4Address(value)
        return any(address in ipaddress.IPv4Network(network) for network in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))
    except ipaddress.AddressValueError:
        return False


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
    if not private_ipv4(remote):
        raise ValueError("Use a private arena/home IPv4 address")
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as route:
        route.connect((remote, 8266))
        local = route.getsockname()[0]
    if not private_ipv4(local):
        raise ValueError("Connect to the arena or home network before uploading")
    result = updater.serve(remote, local, 8266, random.randint(10000, 60000), config["password"], str(image))
    print(json.dumps({"done": result == 0}), flush=True)
    raise SystemExit(result)


if __name__ == "__main__": main()
