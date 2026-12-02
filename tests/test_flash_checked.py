import hashlib
import importlib.util
from pathlib import Path
import sys
import unittest
import struct
import zlib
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


def gun48():
    data = bytearray([255] * 4096)
    data[:1152] = bytes(1152)
    data[:6] = bytes([50, 50, 50, 50, 50, 15]); data[30] = 15; data[230] = 4; data[249] = 31
    data[18] = 0xc5; data[23] = uploader.checksum(data[18:23])
    identity = bytes([76, 71, 1, 1, 15, 50, 0]); check = 0xa7
    for value in identity: check ^= value
    data[240:248] = identity + bytes([check])
    for slot in range(9): data[260 + slot * 8:268 + slot * 8] = f"PLAYER{slot + 1}".encode().ljust(8, b"\0")
    for slot, name in enumerate(("PINK", "RED", "BLUE", "GREEN", "YELLOW", "PURPLE", "ORANGE", "CYAN")):
        data[332 + slot * 12:340 + slot * 12] = name.encode().ljust(8, b"\0")
    rules = bytearray(32); struct.pack_into("<IIH", rules, 0, 8000, 2000, 120)
    rules[10:15] = bytes([40, 0, 255, 67, 20]); struct.pack_into("<hhhh", rules, 16, 100, 100, -50, -50)
    data[428:460] = rules; data[704:736] = rules
    for at in (460, 464, 468, 736): struct.pack_into("<I", data, at, 1)
    data[256:260] = b"AP43"
    profile = data[260:460] + data[704:736] + data[460:472] + data[736:740]
    struct.pack_into("<I", data, 472, zlib.crc32(profile))
    data[768:772] = b"AP48"
    for slot in range(6): data[772 + slot * 8:780 + slot * 8] = f"GUN{10 + slot}".encode().ljust(8, b"\0")
    for slot, name in enumerate(("TEAL", "LIME", "NAVY", "MAROON", "OLIVE", "CORAL", "INDIGO", "WHITE")):
        data[820 + slot * 12:828 + slot * 12] = name.encode().ljust(8, b"\0")
    struct.pack_into("<I", data, 916, zlib.crc32(profile)); struct.pack_into("<I", data, 920, zlib.crc32(data[768:920]))
    data[480:484] = b"SLG1"; data[484] = 1; struct.pack_into("<I", data, 600, zlib.crc32(data[480:600]))
    for at, size, tag, old in ((924, 64, b"KD48", data[101:179]), (988, 88, b"SL48", data[480:608])):
        data[at:at + 4] = tag; data[at + 6] = 1
        struct.pack_into("<I", data, at + size - 8, zlib.crc32(old))
        struct.pack_into("<I", data, at + size - 4, zlib.crc32(data[at:at + size - 4]))
    return data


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
    def test_current_gun15_profile_and_score_suffixes_are_read_only_and_crc_bound(self):
        data = gun48(); before = bytes(data)
        self.assertEqual(uploader.inspect_config(data, "gun")["id"], 15); self.assertEqual(bytes(data), before)
        for offset in (900, 950, 1020):
            bad = bytearray(data); bad[offset] ^= 1
            with self.assertRaises(ValueError): uploader.inspect_config(bad, "gun")
        bad = bytearray(data); bad[924:928] = b"????"
        with self.assertRaises(ValueError): uploader.inspect_config(bad, "gun")
        bad = bytearray(data); bad[772:780] = bytes(8); struct.pack_into("<I", bad, 920, zlib.crc32(bad[768:920]))
        with self.assertRaisesRegex(ValueError, "name"): uploader.inspect_config(bad, "gun")
        bad = bytearray(data); bad[831] = 2; struct.pack_into("<I", bad, 920, zlib.crc32(bad[768:920]))
        with self.assertRaisesRegex(ValueError, "team flags"): uploader.inspect_config(bad, "gun")

    def test_target_pair_schema2_accepts_gun15_and_18bit_state_without_touching_checkpoint(self):
        data = bytearray(config()); identity = bytes([76, 71, 1, 3, 20, 80, 0]); check = 0xa7
        for value in identity: check ^= value
        data[240:248] = identity + bytes([check])
        pair = bytearray(24); pair[:4] = bytes([80, 2, 1, 15]); struct.pack_into("<I", pair, 6, 55)
        struct.pack_into("<I", pair, 14, 0x3f000); pair[22] = uploader.checksum(pair[:22]); pair[23] = pair[22] ^ 0xa7
        data[32:56] = pair; before = bytes(data)
        self.assertEqual(uploader.inspect_config(data, "target")["sibling"], 19); self.assertEqual(bytes(data), before)
        data[35] = 16; data[54] = uploader.checksum(data[32:54]); data[55] = data[54] ^ 0xa7
        with self.assertRaises(ValueError): uploader.inspect_config(data, "target")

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
