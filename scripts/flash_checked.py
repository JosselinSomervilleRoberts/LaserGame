"""Checked USB upload on one serial handle; never resets an app to read EEPROM."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sys
import time
from types import SimpleNamespace
import urllib.request
import zlib
from firmware_budget import verify_build

EEPROM_ADDRESS = 0x3fb000
EEPROM_BYTES = 4096
ROOT = Path(__file__).resolve().parents[1]


def checksum(data):
    crc = 0
    for value in data:
        crc ^= value
        for _ in range(8):
            crc = ((crc << 1) ^ (7 if crc & 128 else 0)) & 255
    return crc


def inspect_config(data, role):
    if len(data) != EEPROM_BYTES:
        raise ValueError("Incomplete configuration checkpoint")
    prefix = bytes([50, 50, 50, 50, 50 if role == "gun" else 80])
    device_id = data[5]
    if data[:5] != prefix or not 1 <= device_id <= (15 if role == "gun" else 254):
        raise ValueError("Invalid or wrong-role identity; no firmware written")
    result = {"kind": role, "id": device_id}
    if role == "gun":
        if data[30] != device_id:
            raise ValueError("Gun ID does not match its stored MAC")
        kind = 1
        inspect_extensions48(data)
    else:
        if (data[6:11] != prefix or not 1 <= data[11] <= 254
                or data[11] == device_id or data[24] not in (1, 2) or data[25] % 16):
            raise ValueError("Invalid sibling, position or base hue")
        kind = data[24] + 1
        result.update(position="Front" if data[24] == 1 else "Back", sibling=data[11])
    record = data[240:248]
    legacy = all(value in (0, 255) for value in record)
    if not legacy:
        expected = bytes([76, 71, 1, kind, device_id, prefix[4], 0])
        crc = 0xa7
        for value in expected:
            crc ^= value
        if record != expected + bytes([crc]):
            raise ValueError("Corrupt device-kind metadata; recovery is required")
        if role == "gun":
            pair = data[18:24]
            if pair[0] != 0xc5 or pair[5] != checksum(pair[:5]):
                raise ValueError("Corrupt gun pairing record; recovery is required")
        else:
            pair = data[32:56]
            legacy_pair = pair[1] == 1
            if (pair[0] != 80 or pair[1] not in (1, 2) or pair[2] > 3 or pair[3] > (9 if legacy_pair else 15)
                    or pair[4] > (9 if legacy_pair else 15) or pair[5] > 1 or any(pair[18:22])
                    or pair[22] != checksum(pair[:22]) or pair[23] != (pair[22] ^ 0xa7)):
                raise ValueError("Corrupt target pairing record; recovery is required")
            token = int.from_bytes(pair[6:10], "little")
            if pair[2] and (not pair[3] or not token):
                raise ValueError("Incomplete target pairing transaction")
            if any(int.from_bytes(pair[start:start + 4], "little") > (0x1ffff if legacy_pair else 0x1fffff) for start in (10, 14)):
                raise ValueError("Invalid saved target state")
            if not pair[2] and any(pair[3:18]):
                raise ValueError("Invalid empty target transaction")
            if pair[2] == 3 and (pair[4] or pair[5] or any(pair[10:18])):
                raise ValueError("Invalid finalized target transaction")
    return result


def inspect_extensions48(data):
    """Validate typed suffixes without changing the preserved 4096-byte sector."""
    def u32(at): return int.from_bytes(data[at:at + 4], "little")
    def absent(block): return all(value == 0 for value in block) or all(value == 255 for value in block)
    def check(at, size, tag, legacy):
        block = data[at:at + size]
        if absent(block): return False
        if (block[:4] != tag or zlib.crc32(block[:-4]) != u32(at + size - 4)
                or u32(at + size - 8) != zlib.crc32(legacy)):
            raise ValueError("Corrupt or unknown 4.8 configuration extension; inspect before upload")
        return True
    profile = data[260:460] + data[704:736] + data[460:472] + data[736:740]
    profile48 = check(768, 156, b"AP48", profile)
    if profile48:
        if data[256:260] != b"AP43" or zlib.crc32(profile) != u32(472):
            raise ValueError("4.8 profile does not match its legacy mirror")
        if data[249] != 255 and data[249] & ~31:
            raise ValueError("Invalid 4.8 saved team/friendly-fire field")
        allowed = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 _-"
        for at in list(range(772, 820, 8)) + list(range(820, 916, 12)):
            name = data[at:at + 8]
            end = name.find(b"\0")
            if not 1 <= end <= 7 or any(value not in allowed for value in name[:end]) or any(name[end:]):
                raise ValueError("Invalid 4.8 name field")
        if any(data[at + 11] & ~1 for at in range(820, 916, 12)):
            raise ValueError("Invalid 4.8 team flags")
    elif data[256:260] == b"AP43" and data[249] != 255 and data[249] & ~15:
        raise ValueError("Unknown legacy saved team bits")
    for at, size, tag, old, match_at in ((924, 64, b"KD48", data[101:179], 101),
                                        (988, 88, b"SL48", data[480:608], 486)):
        if check(at, size, tag, old):
            if data[at + 6] != 1 or data[at + 7] or data[at + 4:at + 6] != data[match_at:match_at + 2]:
                raise ValueError("4.8 score extension has a wrong match/schema")


def validate_image(image, role):
    if not 4096 <= len(image) <= 900000 or len(image) % 4 or image[0] != 0xe9 or image[3] & 0xf0 != 0x40:
        raise ValueError("Invalid, oversized or non-4-MB normal firmware image")
    match = re.search(rb"LaserGame " + role.encode() + rb" (\d+\.\d+) protocol5", image)
    if not match:
        raise ValueError("Wrong-role image; initializers cannot be uploaded here")
    return match.group(1).decode()


def boot_check(output, identity, version):
    label = rf"LaserGame {identity['kind']} {re.escape(version)} protocol5(?: [A-Za-z][A-Za-z0-9_-]{{0,31}}){{0,16}} ID={identity['id']}"
    if identity["kind"] == "target":
        label += f" position={1 if identity['position'] == 'Front' else 2} sibling={identity['sibling']}"
    text = output.decode("utf-8", "replace")
    boots = re.findall(r"^LaserGame (?:gun|target) \d+\.\d+ protocol5\b", text, re.M)
    if len(boots) != 1 or not re.search(r"^" + label + r"(?= |\r?$)", text, re.M):
        raise ValueError("Expected one normal boot; absent/repeated boot needs inspection")
    if re.search(r"Storage guard:|Storage error|integrity error|Invalid .*identity|initialization failed|Config/RF error|Pair data error", text, re.I):
        raise ValueError("Firmware reported a startup/storage error")


def immutable_identity(data):
    if len(data) < 256:
        return None
    device_id = data[5]
    if data[:5] == bytes([50] * 5) and 1 <= device_id <= 15 and data[30] == device_id:
        return {"kind": "gun", "id": device_id}
    prefix = bytes([50, 50, 50, 50, 80])
    if (data[:5] == prefix and 1 <= device_id <= 254 and data[6:11] == prefix
            and 1 <= data[11] <= 254 and data[11] != device_id and data[24] in (1, 2) and not data[25] % 16):
        return {"kind": "target", "id": device_id, "position": "Front" if data[24] == 1 else "Back", "sibling": data[11]}
    return None


def inspect_board(device, before, role, factory, bank_checkpoint):
    immutable = immutable_identity
    def identity(data):
        for kind in (role, "gun" if role == "target" else "target"):
            try:
                return inspect_config(data, kind)
            except ValueError:
                pass
        return None
    mirror_identity = identity(before)
    chip = device.chip_id(); banks = {}; records = {}
    for name, address in (("A", 0x3f8000), ("B", 0x3fa000)):
        block = bytes(device.read_flash(address, EEPROM_BYTES))
        if len(block) != EEPROM_BYTES:
            raise ValueError("Incomplete journal inspection")
        bank_checkpoint(block, factory, name)
        u32 = lambda at: int.from_bytes(block[at:at + 4], "little")
        owned = (block[:4] == b"LGCF" and u32(12) > 0 and zlib.crc32(block[:20]) == u32(20)
                 and u32(24) == 0x314e574f and u32(28) == 0x31544957)
        size = 256 if block[4] == 1 else int.from_bytes(block[6:8], "little")
        if owned and block[4] not in (1, 2):
            raise ValueError("Unsupported owned configuration schema; no firmware written")
        if owned and ((block[4] == 1 and any(block[6:8]))
                      or not (block[5] == 1 and size in (256, 768, 1152) or block[5] in (2, 3) and size == 256)):
            raise ValueError("Unsupported owned configuration layout; no firmware written")
        candidate = immutable(block[32:32 + size]) if size in (256, 768, 1152) else None
        valid = (owned and candidate is not None
                 and zlib.crc32(block[32:32 + size]) == u32(16)
                 and block[5] == (1 if candidate["kind"] == "gun" else (2 if candidate["position"] == "Front" else 3)))
        if valid and u32(8) != chip:
            raise ValueError("Configuration bank belongs to another board; no firmware written")
        if valid:
            records[name] = (candidate, block[32:32 + size])
        banks[name] = {"erased": all(value == 255 for value in block), "valid": valid,
                       "generation": u32(12) if valid else None,
                       "matchesMirror": block[32:32 + size] == before[:size] if valid else None}
    if len(records) == 2:
        a, b = records["A"], records["B"]
        if (a[0] != b[0] or a[0]["kind"] == "target" and a[1][25] != b[1][25]
                or banks["A"]["generation"] == banks["B"]["generation"] and a[1] != b[1]):
            raise ValueError("Conflicting configuration journals; no firmware written")
    selected = max(records, key=lambda name: banks[name]["generation"]) if records else None
    canonical = records[selected][1] if selected else before if mirror_identity and all(bank["erased"] for bank in banks.values()) else None
    detected = records[selected][0] if selected else mirror_identity
    mirror_guard = immutable(before)
    if selected and mirror_guard is not None and (mirror_guard != detected or detected["kind"] == "target" and before[25] != canonical[25]):
        raise ValueError("Immutable mirror identity conflicts with its journal; no firmware written")
    configuration_valid = canonical is not None and identity(canonical + bytes([255]) * (4096 - len(canonical))) is not None
    actual_role = detected["kind"] if detected else role
    role_record = canonical[232:240] if canonical is not None else bytes(8)
    role_check = 0x5a
    for value in role_record[:7]: role_check ^= value
    role_valid = (role_record[:2] == bytes([76, 1]) and 1 <= role_record[2] <= 15
                  and role_record[7] == role_check and any(role_record[3:7]))
    legacy = []
    if canonical is None:
        for address in (0xfb000, 0x1fb000, 0x7b000, 0x3b000):
            block = bytes(device.read_flash(address, EEPROM_BYTES)); candidate = immutable(block)
            bank_checkpoint(block, factory, f"legacy-{address:x}")
            if candidate:
                legacy.append({"address": hex(address), **candidate, "factoryHue": block[25] if candidate["kind"] == "target" else None})
    return {"stage": "inspected", "firmwareWritten": False, "leftInBootloader": True,
            "factory": factory, "identity": detected, "mirrorValid": mirror_identity is not None, "configurationValid": configuration_valid,
            "banks": banks, "canonical": selected or ("mirror" if canonical is not None else None),
            "legacyCandidates": legacy,
            "reservedForRound": (canonical[26] == 1 if actual_role == "target" else canonical[100] == 1) if canonical is not None else None,
            "factoryHue": canonical[25] if canonical is not None and actual_role == "target" else None,
            "radioChannel": canonical[248] if canonical is not None and 1 <= canonical[248] <= 13 else None,
            "main": role_record[2] if role_valid else None,
            "mainTerm": int.from_bytes(role_record[3:7], "little") if role_valid else None,
            "savedGun": canonical[17] if canonical is not None and actual_role == "target" and canonical[12:17] == bytes([50] * 5) and 1 <= canonical[17] <= 15 else None}


def target_provision_config(plan):
    keys = {"factory", "id", "sibling", "position", "hue", "main", "term", "channel"}
    if not isinstance(plan, dict) or set(plan) not in (keys, keys | {"checkpointSha256"}):
        raise ValueError("Explicit target provisioning plan is incomplete")
    if "checkpointSha256" in plan and (not isinstance(plan["checkpointSha256"], str)
            or not re.fullmatch(r"[0-9a-f]{64}", plan["checkpointSha256"])):
        raise ValueError("Invalid explicit provisioning checkpoint hash")
    limits = {"id": (1, 254), "sibling": (1, 254), "hue": (0, 240), "main": (1, 15), "term": (1, 0xffffffff), "channel": (1, 13)}
    if any(type(plan[key]) is not int or not low <= plan[key] <= high for key, (low, high) in limits.items()):
        raise ValueError("Invalid provisioning field range")
    if plan["id"] == plan["sibling"] or plan["hue"] % 16 or plan["position"] not in ("Front", "Back") or not isinstance(plan["factory"], str) or not re.fullmatch(r"(?:[0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}", plan["factory"]):
        raise ValueError("Invalid target provisioning identity")
    data = bytearray(256); prefix = bytes([50, 50, 50, 50, 80])
    data[:6] = prefix + bytes([plan["id"]]); data[6:12] = prefix + bytes([plan["sibling"]])
    data[24] = 1 if plan["position"] == "Front" else 2; data[25] = plan["hue"]
    data[32:34] = bytes([80, 2]); data[54] = checksum(data[32:54]); data[55] = data[54] ^ 0xa7
    data[232:239] = bytes([76, 1, plan["main"]]) + plan["term"].to_bytes(4, "little")
    check = 0x5a
    for value in data[232:239]: check ^= value
    data[239] = check
    data[240:247] = bytes([76, 71, 1, data[24] + 1, plan["id"], 80, 0])
    check = 0xa7
    for value in data[240:247]: check ^= value
    data[247] = check; data[248] = plan["channel"]
    inspect_config(bytes(data) + bytes([255]) * (4096 - len(data)), "target")
    return bytes(data)


def spi_wait(device, timeout=2):
    deadline = time.monotonic() + timeout
    while device.run_spiflash_command(0x05, read_bits=8) & 1:
        if time.monotonic() >= deadline:
            raise ValueError("SPI flash operation timed out; no automatic retry")
        time.sleep(.002)


def spi_write_enable(device):
    spi_wait(device); device.run_spiflash_command(0x06)
    if not device.run_spiflash_command(0x05, read_bits=8) & 2:
        raise ValueError("SPI flash write enable failed")


def spi_program(device, address, data):
    sector = address // EEPROM_BYTES * EEPROM_BYTES
    if not data or address < 0 or address + len(data) > sector + EEPROM_BYTES:
        raise ValueError("Configuration write must fit one flash sector")
    offset = 0
    while offset < len(data):
        count = min(60, 256 - ((address + offset) % 256), len(data) - offset)
        chunk = data[offset:offset + count]
        if any(value != 255 for value in chunk):
            spi_write_enable(device)
            device.run_spiflash_command(0x02, (address + offset).to_bytes(3, "big") + chunk)
            spi_wait(device)
        offset += count
    # Verify small headers/payloads from an aligned full-sector read. Avoid
    # depending on short, unaligned stub readback; whole checkpoint checks stay.
    readback = bytes(device.read_flash(sector, EEPROM_BYTES))
    if len(readback) != EEPROM_BYTES:
        raise ValueError("Incomplete configuration write readback; no automatic retry")
    start = address - sector
    if readback[start:start + len(data)] != data:
        raise ValueError("Provisioning write did not verify; no automatic retry")


def provision_blank_target(device, before, factory, plan, bank_checkpoint):
    payload = target_provision_config(plan)
    if len(before) != EEPROM_BYTES:
        raise ValueError("Incomplete blank-board checkpoint")
    if factory.lower() != plan["factory"].lower():
        raise ValueError("Provisioning factory MAC mismatch; no configuration written")
    if "checkpointSha256" in plan:
        if hashlib.sha256(before).hexdigest() != plan["checkpointSha256"]:
            raise ValueError("Provisioning checkpoint changed; no configuration written")
        # 4.11 test/colour receipts extend target fields through byte 135.
        # Preserve opaque
        # padding only for an explicitly factory/checkpoint-bound blank board.
        meaningful = before[:136] + before[232:256]
        if not (all(value == 0 for value in meaningful) or all(value == 255 for value in meaningful)):
            raise ValueError("Provisioning checkpoint contains nonblank target fields")
        payload = payload[:136] + before[136:232] + payload[232:]
    elif not (all(value == 0 for value in before[:256]) or all(value == 255 for value in before[:256])):
        raise ValueError("Provisioning requires a blank identity, not an existing configuration")
    state = inspect_board(device, before, "target", factory, bank_checkpoint)
    if not all(bank["erased"] for bank in state["banks"].values()) or state["legacyCandidates"] or state["identity"]:
        raise ValueError("Existing or unknown configuration must be recovered, not provisioned")
    legacy = bytes(device.read_flash(0x3f9000, 4096)); bank_checkpoint(legacy, factory, "preserved-legacy")
    if immutable_identity(legacy):
        raise ValueError("Preserved legacy sector contains an existing identity requiring recovery")
    if legacy[:4] == b"LGCF":
        raise ValueError("Preserved legacy journal requires inspection before provisioning")
    chip = device.chip_id()
    header = bytearray([255] * 32); header[:8] = b"LGCF" + bytes([1, payload[24] + 1, 0, 0])
    header[8:12] = chip.to_bytes(4, "little"); header[12:16] = (1).to_bytes(4, "little")
    header[16:20] = zlib.crc32(payload).to_bytes(4, "little")
    header[20:24] = zlib.crc32(header[:20]).to_bytes(4, "little")
    header[24:28] = (0x314e574f).to_bytes(4, "little")
    device.flash_begin(0, 0)  # Stub SPI unlock with erase size zero, never sector erase.
    spi_program(device, 0x3f8000, bytes(header[:28])); spi_program(device, 0x3f8020, payload)
    expected_bank = bytes(header) + payload + bytes([255]) * (4096 - 32 - len(payload))
    if bytes(device.read_flash(0x3f8000, 4096)) != expected_bank:
        raise ValueError("Inactive journal did not verify before completion")
    spi_program(device, 0x3f801c, (0x31544957).to_bytes(4, "little"))
    expected_bank = expected_bank[:28] + (0x31544957).to_bytes(4, "little") + expected_bank[32:]
    if bytes(device.read_flash(0x3f8000, 4096)) != expected_bank:
        raise ValueError("Completed journal did not verify; mirror unchanged")
    bank_checkpoint(expected_bank, factory, "provisioned-A")
    spi_write_enable(device)
    device.run_spiflash_command(0x20, EEPROM_ADDRESS.to_bytes(3, "big")); spi_wait(device, 5)
    if bytes(device.read_flash(EEPROM_ADDRESS, 4096)) != bytes([255]) * 4096:
        raise ValueError("Mirror erase did not verify; verified journal retained")
    after = payload + before[256:]; spi_program(device, EEPROM_ADDRESS, after)
    if bytes(device.read_flash(0x3f8000, 4096)) != expected_bank or bytes(device.read_flash(0x3fa000, 4096)) != bytes([255]) * 4096 or bytes(device.read_flash(0x3f9000, 4096)) != legacy:
        raise ValueError("Preserved configuration sector changed")
    bank_checkpoint(after, factory, "provisioned-mirror")
    return after, legacy


def flash_session(tool, connection, role, image, checkpoint, capture, notify=lambda *_: None, baud=460800, expected_id=None, inspect_only=False, bank_checkpoint=lambda *_: None, provision=None):
    version = validate_image(image, role)
    device = tool.ESP8266ROM(connection, 115200)
    device.connect()
    device = device.run_stub()
    factory = ":".join(f"{value:02x}" for value in device.read_mac())
    flash_id = device.flash_id()
    if (flash_id >> 16) & 255 != 22:
        raise ValueError("This layout requires a verified 4-MB ESP8266")
    device.flash_set_parameters(0x400000)
    before = bytes(device.read_flash(EEPROM_ADDRESS, EEPROM_BYTES))
    preserved_legacy = provisioned_bank = None
    if provision is not None:
        if role != "target" or inspect_only:
            raise ValueError("Provisioning is target-only and cannot be read-only inspection")
        if expected_id is not None and expected_id != provision["id"]:
            raise ValueError("Provisioning and expected identity disagree; no configuration written")
        checkpoint(before, factory, None)
        if baud != 115200: device.change_baud(baud)
        before, preserved_legacy = provision_blank_target(device, before, factory, provision, bank_checkpoint)
        provisioned_bank = bytes(device.read_flash(0x3f8000, 4096))
    if inspect_only:
        checkpoint(before, factory, None)
        for _ in range(2):
            if bytes(device.read_flash(EEPROM_ADDRESS, EEPROM_BYTES)) != before:
                raise ValueError("Flash configuration reads are inconsistent; no firmware/configuration written. Check board power or flash hardware before recovery")
        report = inspect_board(device, before, role, factory, bank_checkpoint)
        detected = report["identity"]
        if detected is not None and detected["kind"] == role:
            notify(detected, "connected", None)
        print(json.dumps(report), flush=True)
        return detected or {}
    identity = inspect_config(before, role)
    if expected_id is not None and identity["id"] != expected_id:
        raise ValueError(f"Expected {role} {expected_id}, found {identity['id']}; no firmware written")
    if provision is None:
        checkpoint(before, factory, identity)
    state = inspect_board(device, before, role, factory, bank_checkpoint if provision is None else lambda *_: None)
    if not state["configurationValid"] or state["identity"] != identity:
        raise ValueError("Unknown or inconsistent configuration journals; no firmware written")
    print(json.dumps({"stage": "identified", "factory": factory, **identity}), flush=True)
    notify(identity, "uploading", None)
    if baud != 115200:
        device.change_baud(baud)
    source = io.BytesIO(image)
    args = SimpleNamespace(compress=True, no_compress=False, no_stub=False, encrypt=False,
                           flash_size="4MB", flash_mode="keep", flash_freq="keep",
                           erase_all=False, verify=False, addr_filename=[(0, source)])
    tool.write_flash(device, args)
    if device.flash_md5sum(0, len(image)) != hashlib.md5(image).hexdigest():
        raise ValueError("Firmware hash failed; no normal boot attempted")
    if baud != 115200:
        device.change_baud(115200)
    after = bytes(device.read_flash(EEPROM_ADDRESS, EEPROM_BYTES))
    if before != after:
        raise ValueError("Configuration changed in bootloader; no normal boot attempted")
    if preserved_legacy is not None and (bytes(device.read_flash(0x3f8000, 4096)) != provisioned_bank or bytes(device.read_flash(0x3f9000, 4096)) != preserved_legacy or bytes(device.read_flash(0x3fa000, 4096)) != bytes([255]) * 4096):
        raise ValueError("Preserved sectors changed before boot")
    print(json.dumps({"stage": "configuration_verified_before_boot", **identity}), flush=True)
    device.hard_reset()  # The only transition from bootloader to normal firmware.
    connection.baudrate = 115200
    output = capture(connection, factory, identity)
    boot_check(output, identity, version)
    major, minor = map(int, version.split("."))
    notify(identity, "complete", major * 100 + minor)
    print(json.dumps({"stage": "complete", "factory": factory, "firmware": version, **identity}), flush=True)
    return identity


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", required=True)
    parser.add_argument("--role", choices=("gun", "target"), required=True)
    parser.add_argument("--expected-id", type=int, help="Refuse to program a different stored device ID")
    parser.add_argument("--inspect-only", action="store_true", help="Read identity/configuration journals without writing flash; leave the board in the bootloader")
    parser.add_argument("--provision-target", type=Path, help="Explicit JSON identity plan for a verified blank target")
    parser.add_argument("--confirm-provision", action="store_true", help="Confirm first-time target identity creation")
    args = parser.parse_args()
    provision = None
    if args.provision_target:
        if not args.confirm_provision or args.role != "target" or args.inspect_only:
            raise ValueError("Target provisioning requires explicit confirmation")
        provision = json.loads(args.provision_target.read_text()); target_provision_config(provision)
        if args.expected_id is not None and args.expected_id != provision["id"]:
            raise ValueError("Provisioning and expected identity disagree")
    if args.expected_id is not None and not 1 <= args.expected_id <= (15 if args.role == "gun" else 254):
        raise ValueError("Invalid expected device ID")
    import serial
    from serial.tools import list_ports
    if args.port not in {p.device for p in list_ports.comports() if p.vid is not None}:
        raise ValueError("USB port is not present")
    core = Path(os.environ.get("PLATFORMIO_CORE_DIR", str(Path.home() / ".platformio")))
    sys.path.insert(0, str(core / "packages/tool-esptoolpy"))
    import esptool
    environment = "gun" if args.role == "gun" else "plastron"
    path = ROOT / ".pio/build" / environment / "firmware.bin"
    if Path(str(path) + ".signed").exists():
        raise ValueError("Signed images are not supported by this uploader")
    image = verify_build(path, environment)
    validate_image(image, args.role)
    connection = serial.Serial(port=None, baudrate=115200, timeout=.1, write_timeout=3)
    connection.dtr = connection.rts = False
    connection.port = args.port
    connection.open()
    # Suppress hangup pin changes on close; subsequent baud changes preserve this.
    import termios
    attrs = termios.tcgetattr(connection.fileno())
    attrs[2] &= ~termios.HUPCL
    termios.tcsetattr(connection.fileno(), termios.TCSANOW, attrs)
    stamp = str(time.time_ns())
    root = ROOT / ".build"
    root.mkdir(exist_ok=True)

    def checkpoint(data, factory, identity):
        (root / f"usb-{factory.replace(':', '')}-{stamp}-before.bin").write_bytes(data)

    def bank_checkpoint(data, factory, bank):
        (root / f"usb-{factory.replace(':', '')}-{stamp}-bank-{bank}.bin").write_bytes(data)

    def capture(link, factory, identity):
        link.timeout = .1
        output = bytearray()
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            chunk = link.read(max(1, min(link.in_waiting, 4096)))
            if len(output) + len(chunk) > 32768:
                raise ValueError("Excessive startup output; inspect the board")
            output.extend(chunk)
        (root / f"usb-{factory.replace(':', '')}-{stamp}-boot.log").write_bytes(output)
        for line in output.decode("utf-8", "replace").splitlines():
            if re.search("LaserGame|Storage|error|failed", line, re.I):
                print(line.encode("ascii", "backslashreplace").decode(), flush=True)
        return output

    def notify(identity, state, code):
        info = os.fstat(connection.fileno())
        record = {**identity, "port": args.port, "connectionKey": f"{info.st_dev}:{info.st_ino}:{info.st_rdev}", "state": state}
        if code is not None:
            record["firmwareCode"] = code
        request = urllib.request.Request("http://127.0.0.1:8766/api/usb/record", data=json.dumps(record).encode(),
                                         headers={"Content-Type": "application/json", "X-LaserGame-Control": "1"}, method="POST")
        try:
            with urllib.request.urlopen(request, timeout=1) as response:
                response.read()
        except OSError:
            pass  # UI observation failure is not permission to repeat a flash.

    try:
        flash_session(esptool, connection, args.role, image, checkpoint, capture, notify,
                      expected_id=args.expected_id, inspect_only=args.inspect_only, bank_checkpoint=bank_checkpoint, provision=provision)
    finally:
        connection.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"stage": "failed", "error": str(error)}), flush=True)
        sys.exit(1)
