import hashlib
import importlib.util
from pathlib import Path
import sys
import unittest
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))
spec = importlib.util.spec_from_file_location("flash_checked", Path(__file__).parents[1] / "scripts/flash_checked.py")
uploader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(uploader)


def config():
    data = bytearray([255] * 4096)
    data[:6] = bytes([50, 50, 50, 50, 80, 20])
    data[6:12] = bytes([50, 50, 50, 50, 80, 19])
    data[24:26] = bytes([2, 192])
    return bytes(data)


def image():
    data = bytearray(4096)
    data[:4] = bytes([233, 2, 2, 64])
    marker = b"LaserGame target 4.0 protocol5"
    data[64:64 + len(marker)] = marker
    return bytes(data)


class FakeTool:
    def __init__(self, memory=None):
        self.events = []
        self.memory = config() if memory is None else memory
        self.bad_hash = self.corrupt_config = False
        self.flash_size = 22
        self.link = SimpleNamespace(baudrate=115200)

    def ESP8266ROM(self, link, baud):
        assert link is self.link and baud == 115200
        self.events.append("same_handle")
        return self

    def connect(self): self.events.append("enter_bootloader")
    def run_stub(self): self.events.append("ram_stub"); return self
    def read_mac(self): return (1, 2, 3, 4, 5, 6)
    def flash_id(self): return self.flash_size << 16
    def flash_set_parameters(self, size): assert size == 0x400000
    def change_baud(self, baud): self.events.append(f"baud_{baud}")

    def read_flash(self, address, size):
        assert address == 0x3fb000 and size == 4096
        self.events.append("configuration_read")
        return self.memory

    def write_flash(self, device, args):
        assert device is self and not args.erase_all and not args.no_stub
        assert args.addr_filename[0][0] == 0
        self.written = args.addr_filename[0][1].read()
        self.events.append("program")
        if self.corrupt_config: self.memory = bytes([255]) * 4096

    def flash_md5sum(self, address, size):
        assert address == 0 and size == len(self.written)
        self.events.append("image_hash")
        return "wrong" if self.bad_hash else hashlib.md5(self.written).hexdigest()

    def hard_reset(self): self.events.append("normal_boot")


class FlashCheckedTests(unittest.TestCase):
    def run_session(self, tool, output=None, checkpoint=None):
        def save(data, factory, identity):
            self.assertEqual(data, config())
            tool.events.append("backup")
        def capture(link, factory, identity):
            self.assertIs(link, tool.link)
            tool.events.append("passive_capture")
            return output or b"LaserGame target 4.0 protocol5 ID=20 position=2 sibling=19 gun=4\n"
        def notify(identity, state, code): tool.events.append(state)
        return uploader.flash_session(tool, tool.link, "target", image(), checkpoint or save, capture, notify)

    def test_one_handle_and_all_checks_before_one_normal_boot(self):
        tool = FakeTool(); self.assertEqual(self.run_session(tool)["id"], 20)
        self.assertEqual(tool.events, ["same_handle", "enter_bootloader", "ram_stub", "configuration_read",
                                      "backup", "uploading", "baud_460800", "program", "image_hash",
                                      "baud_115200", "configuration_read", "normal_boot", "passive_capture", "complete"])

    def test_hash_or_configuration_failure_never_boots_or_repeats(self):
        for failure in ("bad_hash", "corrupt_config"):
            tool = FakeTool(); setattr(tool, failure, True)
            with self.assertRaises(ValueError): self.run_session(tool)
            self.assertEqual(tool.events.count("program"), 1)
            self.assertNotIn("normal_boot", tool.events); self.assertNotIn("complete", tool.events)

    def test_bad_identity_wrong_flash_size_or_backup_failure_never_programs(self):
        bad = bytearray(config()); bad[5] = 0
        for tool in (FakeTool(bytes(bad)), FakeTool()):
            if tool.memory == config(): tool.flash_size = 21
            with self.assertRaises(ValueError): self.run_session(tool)
            self.assertNotIn("program", tool.events)
        tool = FakeTool()
        def failed_backup(*args): raise OSError("Cannot save checkpoint")
        with self.assertRaises(OSError): self.run_session(tool, checkpoint=failed_backup)
        self.assertNotIn("program", tool.events)

    def test_startup_error_absence_or_repeated_boot_never_completes(self):
        line = b"LaserGame target 4.0 protocol5 ID=20 position=2 sibling=19 gun=4\n"
        for output in (b"no signature", line * 2, line + b"Storage guard: identity mismatch\n"):
            tool = FakeTool()
            with self.assertRaises(ValueError): self.run_session(tool, output)
            self.assertEqual(tool.events.count("normal_boot"), 1)
            self.assertNotIn("complete", tool.events)

    def test_wrong_role_initializer_or_oversized_image_is_rejected(self):
        for data in (b"x", image() + bytes(900000), image().replace(b"LaserGame target", b"LaserGame init__")):
            with self.assertRaises(ValueError): uploader.validate_image(data, "target")
        with self.assertRaises(ValueError): uploader.inspect_config(config(), "gun")

    def test_expected_identity_rejects_another_board_before_any_write(self):
        tool = FakeTool()
        with self.assertRaisesRegex(ValueError, "Expected target 17, found 20"):
            uploader.flash_session(tool, tool.link, "target", image(),
                                   lambda *_: self.fail("must not checkpoint another board"),
                                   lambda *_: self.fail("must not boot another board"), expected_id=17)
        self.assertNotIn("program", tool.events)
        self.assertNotIn("normal_boot", tool.events)


if __name__ == "__main__": unittest.main()
