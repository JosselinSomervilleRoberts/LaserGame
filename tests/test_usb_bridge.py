import importlib.util
import unittest
from unittest.mock import patch
from pathlib import Path

spec = importlib.util.spec_from_file_location("usb_bridge", Path(__file__).resolve().parents[1] / "scripts/usb_bridge.py")
usb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(usb)


class FakeSerial:
    is_open = True
    def __init__(self, response):
        self.data = bytearray(response)
        self.writes = []
    @property
    def in_waiting(self):
        return len(self.data)
    def read(self, count):
        result = bytes(self.data[:count]); del self.data[:count]
        return result
    def write(self, data):
        self.writes.append(data)


class UsbTest(unittest.TestCase):
    def request(self, **kwargs):
        return dict(id=1, password="test-password", method="GET", path="/api/devices", **kwargs)
    def bridge(self, response):
        bridge = object.__new__(usb.Bridge)
        bridge.serial = FakeSerial(response)
        bridge.buffer = bytearray(); bridge.discarding = False
        return bridge
    def test_framing_and_password_not_plaintext(self):
        frame = usb.frame(self.request())
        self.assertTrue(frame.startswith(b"LG1 request 1 "))
        self.assertNotIn(b"test-password", frame)
        self.assertTrue(frame.endswith(b"GET /api/devices -\n"))
    def test_reject_injection_and_unsafe_discovery_retry(self):
        for update in ({"id": 0}, {"password": "bad\0value"}, {"path": "/restart"},
                       {"body": "action=stop\n"}, {"method": "POST", "path": "/api/match", "body": "action=start", "connect": True}):
            with self.assertRaises(usb.BridgeError): usb.frame({**self.request(), **update})
    def test_ignores_logs_and_stale_responses(self):
        bridge = self.bridge(b'boot\nLG1 response 9 200 {}\nLG1 response 1 200 {"demo":false}\n')
        self.assertEqual(bridge.request(self.request())["text"], '{"demo":false}')
    def test_corrupt_reply_is_explicit(self):
        bridge = self.bridge(b'LG1 response 1 200 not-json\n')
        with self.assertRaisesRegex(usb.BridgeError, "Malformed"): bridge.request(self.request())
    def test_command_timeout_does_not_repeat(self):
        bridge = self.bridge(b'')
        request = {**self.request(), "method": "POST", "path": "/api/match", "body": "action=start"}
        with patch.object(usb.time, "monotonic", side_effect=[0, 0, 0, 1, 1, 5]):
            with self.assertRaises(usb.BridgeError): bridge.request(request)
        self.assertEqual(len(bridge.serial.writes), 1)
    def test_long_cache_begin_timeout_does_not_repeat(self):
        bridge = self.bridge(b'')
        request = {**self.request(), "method": "POST", "path": "/api/image",
                   "body": "kind=gun&size=4096&md5=" + "a" * 32}
        with patch.object(usb.time, "monotonic", side_effect=[0, 0, 0, 31]):
            with self.assertRaises(usb.BridgeError): bridge.request(request, timeout=30)
        self.assertEqual(len(bridge.serial.writes), 1)
    def test_only_explicit_discovery_retries(self):
        bridge = self.bridge(b'')
        with patch.object(usb.time, "monotonic", side_effect=[0, 0, 0, 1, 1, 5, 6, 6, 13]):
            with self.assertRaises(usb.BridgeError): bridge.request({**self.request(), "connect": True}, timeout=12)
        self.assertEqual(len(bridge.serial.writes), 3)
    def test_oversized_noise_is_dropped_until_newline(self):
        bridge = self.bridge(b'x' * (usb.MAX_REPLY + 1) + b'\nLG1 response 1 200 {}\n')
        self.assertEqual(bridge.request(self.request())["status"], 200)


if __name__ == "__main__": unittest.main()
