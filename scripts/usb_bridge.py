"""Private stdio-to-USB bridge. No credentials, flash writes or automatic games."""
import argparse
import json
import sys
import time

import serial
from serial.tools import list_ports

MAX_REPLY = 65536


class BridgeError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def ports():
    return [{"port": p.device, "description": p.description}
            for p in list_ports.comports() if p.vid is not None]


def frame(request):
    request_id = request.get("id")
    password = request.get("password", "")
    method, path, body = request.get("method"), request.get("path"), request.get("body", "")
    allowed = (method == "GET" and path == "/api/devices" and not body) or (
        method == "POST" and path in ("/api/control", "/api/match", "/api/maintenance"))
    if (type(request_id) is not int or not 0 < request_id <= 0xffffffff or not allowed
            or not isinstance(password, str) or not 1 <= len(password.encode()) <= 63
            or "\x00" in password or not isinstance(body, str) or len(body) > 256
            or (request.get("connect") and method != "GET")
            or any(ord(c) <= 32 or ord(c) >= 127 for c in body)):
        raise BridgeError("INVALID_REQUEST", "Invalid USB API request")
    return f"LG1 request {request_id} {password.encode().hex()} {method} {path} {body or '-'}\n".encode()


class Bridge:
    def __init__(self, port):
        # Set lines before opening. Some CH340 drivers still reset on open;
        # the UI warns and asks for confirmation before this action.
        self.serial = serial.Serial(port=None, baudrate=115200, timeout=0.05, write_timeout=1)
        self.serial.dtr = False
        self.serial.rts = False
        self.serial.port = port
        self.serial.open()
        self.buffer = bytearray()
        self.discarding = False

    def close(self):
        self.serial.close()

    def request(self, request, timeout=4):
        outgoing = frame(request)
        self.serial.write(outgoing)
        deadline = time.monotonic() + timeout
        retry_at = time.monotonic() + 0.5
        while time.monotonic() < deadline:
            # Only read-only discovery is retried across a possible boot.
            # Never repeat a command after an ambiguous timeout.
            if timeout > 4 and time.monotonic() >= retry_at:
                self.serial.write(outgoing)
                retry_at = time.monotonic() + 0.5
            chunk = self.serial.read(max(1, min(self.serial.in_waiting, 4096)))
            for byte in chunk:
                if byte == 10:
                    line = bytes(self.buffer)
                    self.buffer.clear()
                    dropped, self.discarding = self.discarding, False
                    if dropped or not line.startswith(b"LG1 response "):
                        continue
                    try:
                        _, _, request_id, status, body = line.split(b" ", 4)
                        if int(request_id) != request["id"]:
                            continue
                        status = int(status)
                        if not 100 <= status <= 599:
                            raise ValueError()
                        text = body.decode("utf-8")
                        json.loads(text)
                        return {"id": request["id"], "status": status, "text": text}
                    except (ValueError, UnicodeError):
                        raise BridgeError("INVALID_RESPONSE", "Malformed USB API response") from None
                elif not self.discarding:
                    self.buffer.append(byte)
                    if len(self.buffer) > MAX_REPLY:
                        self.buffer.clear()
                        self.discarding = True
            if not chunk and not self.serial.is_open:
                raise BridgeError("USB_DISCONNECTED", "USB gun disconnected")
        raise BridgeError("USB_API_TIMEOUT", "No USB API reply. Check the host gun and install firmware 3.3 or later; close other serial monitors.")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--list", action="store_true")
    parser.add_argument("--port")
    args = parser.parse_args()
    if args.list:
        print(json.dumps(ports()))
        return
    if args.port not in {p["port"] for p in ports()}:
        print(json.dumps({"error": {"code": "USB_PORT_MISSING", "message": "USB port not found. Refresh ports and check the data cable."}}), flush=True)
        return
    bridge = None
    try:
        bridge = Bridge(args.port)
        for raw in sys.stdin:
            request = {}
            try:
                if len(raw) > 2048:
                    raise BridgeError("INVALID_REQUEST", "USB request too large")
                request = json.loads(raw)
                result = bridge.request(request, timeout=12 if request.get("connect") else 4)
            except BridgeError as error:
                result = {"id": request.get("id"), "error": {"code": error.code, "message": str(error)}}
            except (serial.SerialException, OSError):
                result = {"id": request.get("id"), "error": {"code": "USB_DISCONNECTED", "message": "USB serial connection lost or busy. Check the cable and close other monitors."}}
            except (ValueError, TypeError, AttributeError):
                result = {"id": request.get("id") if isinstance(request, dict) else None,
                          "error": {"code": "INVALID_REQUEST", "message": "Invalid USB request"}}
            print(json.dumps(result), flush=True)
    except (serial.SerialException, OSError):
        print(json.dumps({"error": {"code": "USB_PORT_BUSY", "message": "Cannot open the USB port. Close other serial monitors and check permissions."}}), flush=True)
    finally:
        if bridge:
            bridge.close()


if __name__ == "__main__":
    main()
