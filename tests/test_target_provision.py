import hashlib
import importlib.util
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from types import SimpleNamespace
sys.path.insert(0, str(Path(__file__).parents[1] / 'scripts'))
import flash_checked as uploader

PLAN = dict(factory='e8:db:84:98:6e:40', id=21, sibling=22, position='Front', hue=224, main=7, term=13, channel=11)

class Flash:
    def __init__(self):
        self.blocks = {at: bytearray([255] * 4096) for at in (0x3f8000, 0x3f9000, 0x3fa000, 0x3fb000)}
        self.blocks[0x3fb000][:256] = bytes(256)
        self.blocks[0x3fb000][512:520] = b'KEEPTAIL'
        self.events = []; self.enabled = False; self.writes = 0; self.fail_at = None
    def chip_id(self): return 0x986e40
    def read_flash(self, address, size):
        base = address // 4096 * 4096
        self.events.append(('read', address, size))
        return bytes(self.blocks.get(base, bytes([255]) * 4096)[address-base:address-base+size])
    def flash_begin(self, size, offset):
        assert size == offset == 0
        self.events.append(('unlock',))
    def run_spiflash_command(self, command, data=b'', read_bits=0):
        if command == 5: return 2 if self.enabled else 0
        if command == 6: self.enabled = True; return 0
        assert self.enabled; self.enabled = False
        address = int.from_bytes(data[:3], 'big'); base = address // 4096 * 4096
        if command == 0x20:
            assert address == 0x3fb000
            assert self.blocks[0x3f8000][28:32] == b'WIT1'
            self.events.append(('erase', address)); self.blocks[base][:] = bytes([255]) * 4096; return 0
        assert command == 2 and len(data) <= 64
        payload = data[3:]; assert address % 256 + len(payload) <= 256
        assert base in (0x3f8000, 0x3fb000)
        self.writes += 1
        if self.writes == self.fail_at: raise OSError('Injected page write failure')
        self.events.append(('program', address, payload))
        for at, value in enumerate(payload): self.blocks[base][address-base+at] &= value
        return 0

class ProvisionTests(unittest.TestCase):
    def test_small_configuration_writes_verify_via_aligned_sector_reads(self):
        class SectorOnlyFlash(Flash):
            def read_flash(self, address, size):
                if address % 4096 or size != 4096:
                    raise OSError("Short unaligned readback frame")
                return super().read_flash(address, size)
        for address, payload in ((0x3f8000, b"LGCF"),
                                 (0x3f8020, uploader.target_provision_config(PLAN)),
                                 (0x3f801c, b"WIT1")):
            flash = SectorOnlyFlash()
            uploader.spi_program(flash, address, payload)
            at = address - 0x3f8000
            self.assertEqual(bytes(flash.blocks[0x3f8000][at:at+len(payload)]), payload)
            self.assertEqual(flash.events[-1], ('read', 0x3f8000, 4096))

    def test_write_verifier_rejects_cross_sector_ranges_before_programming(self):
        flash = Flash()
        with self.assertRaises(ValueError):
            uploader.spi_program(flash, 0x3f8ffc, b"12345678")
        self.assertEqual(flash.writes, 0)

    def test_short_sector_readback_stops_without_repeating_the_write(self):
        flash = Flash()
        read = flash.read_flash
        flash.read_flash = lambda address, size: read(address, size)[:-1]
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            uploader.spi_program(flash, 0x3f8000, b"LGCF")
        self.assertEqual(flash.writes, 1)
        self.assertFalse(any(event[0] == 'erase' for event in flash.events))

    def test_checkpoint_bound_unused_padding_is_preserved_without_weakening_blank_guards(self):
        flash = Flash(); flash.blocks[0x3fb000][167] = flash.blocks[0x3fb000][177] = 64
        before = flash.read_flash(0x3fb000, 4096)
        with self.assertRaises(ValueError): uploader.provision_blank_target(flash,before,PLAN['factory'],PLAN,lambda *_:None)
        self.assertEqual(flash.writes, 0)
        plan = {**PLAN, 'checkpointSha256': hashlib.sha256(before).hexdigest()}
        after, _ = uploader.provision_blank_target(flash,before,PLAN['factory'],plan,lambda *_:None)
        self.assertEqual(after[96:232], before[96:232]); self.assertEqual(after[256:], before[256:])
        self.assertEqual(bytes(flash.blocks[0x3f8000][32+96:32+232]), before[96:232])
        self.assertEqual(uploader.inspect_config(after,'target')['id'], 21)
        for offset in (0, 32, 76, 96, 115, 116, 135, 232, 250):
            rejected = Flash(); rejected.blocks[0x3fb000][offset] = 64
            data = rejected.read_flash(0x3fb000,4096); exact = {**PLAN,'checkpointSha256':hashlib.sha256(data).hexdigest()}
            with self.assertRaises(ValueError): uploader.provision_blank_target(rejected,data,PLAN['factory'],exact,lambda *_:None)
            self.assertEqual(rejected.writes,0)
        changed = Flash(); data = changed.read_flash(0x3fb000,4096)
        with self.assertRaises(ValueError): uploader.provision_blank_target(changed,data,PLAN['factory'],plan,lambda *_:None)
        self.assertEqual(changed.writes,0)

    def test_provision_and_normal_image_use_one_handle_and_keep_original_backup(self):
        flash=Flash(); link=SimpleNamespace(baudrate=115200); backups=[]; boot=[]
        flash.ESP8266ROM=lambda actual,baud: flash if actual is link and baud==115200 else None
        flash.connect=lambda:None; flash.run_stub=lambda:flash
        flash.read_mac=lambda:tuple(int(x,16) for x in PLAN['factory'].split(':'))
        flash.flash_id=lambda:22<<16; flash.flash_set_parameters=lambda size:None
        flash.change_baud=lambda baud:None
        def write(device,args):
            self.assertIs(device,flash); self.assertFalse(args.erase_all)
            self.assertEqual(args.addr_filename[0][0],0)
            self.assertEqual(flash.blocks[0x3f8000][28:32],b'WIT1')
            flash.image=args.addr_filename[0][1].read()
        flash.write_flash=write
        flash.flash_md5sum=lambda addr,size:hashlib.md5(flash.image).hexdigest()
        flash.hard_reset=lambda:boot.append('reset')
        image=bytearray(4096); image[:4]=bytes([233,2,2,64]); marker=b'LaserGame target 4.10 protocol5'; image[64:64+len(marker)]=marker
        def capture(actual,factory,identity):
            self.assertIs(actual,link); boot.append('capture')
            return b'LaserGame target 4.10 protocol5 kitControls49 ID=21 position=1 sibling=22 gun=0\n'
        identity=uploader.flash_session(flash,link,'target',bytes(image),lambda data,*_:backups.append(data),capture,expected_id=21,provision=PLAN)
        self.assertEqual(identity['id'],21); self.assertEqual(boot,['reset','capture'])
        self.assertEqual(len(backups),1); self.assertEqual(backups[0][:256],bytes(256))
    def test_mirror_failure_keeps_verified_canonical_bank(self):
        for cut in range(8,14):
            flash=Flash(); before=flash.read_flash(0x3fb000,4096); flash.fail_at=cut
            with self.assertRaises(OSError): uploader.provision_blank_target(flash,before,PLAN['factory'],PLAN,lambda *_:None)
            state=uploader.inspect_board(flash,flash.read_flash(0x3fb000,4096),'target',PLAN['factory'],lambda *_:None)
            self.assertEqual(state['canonical'],'A'); self.assertEqual(state['identity']['id'],21); self.assertTrue(state['configurationValid'])
    def test_busy_spi_timeout_is_bounded_before_any_write(self):
        flash=Flash(); flash.run_spiflash_command=lambda *args,**kwargs:1
        with patch.object(uploader.time,'monotonic',side_effect=[0,3]),patch.object(uploader.time,'sleep'):
            with self.assertRaises(ValueError): uploader.spi_program(flash,0x3f8000,b'LGCF')
        self.assertEqual(flash.writes,0)
    def test_legacy_configuration_and_existing_identity_are_not_reprovisioned(self):
        flash=Flash(); data=bytearray(4096); data[:6]=bytes([50,50,50,50,50,5]); data[30]=5
        flash.blocks[0x3f9000][:]=data; before=flash.read_flash(0x3fb000,4096)
        with self.assertRaises(ValueError): uploader.provision_blank_target(flash,before,PLAN['factory'],PLAN,lambda *_:None)
        self.assertEqual(flash.writes,0)
    def test_typed_configuration_and_channel_are_exact(self):
        data = uploader.target_provision_config(PLAN)
        self.assertEqual(data[:12].hex(), '323232325015323232325016')
        self.assertEqual(data[32:56].hex(), '5002000000000000000000000000000000000000000058ff')
        self.assertEqual(data[240:248].hex(), '4c470102155000ea')
        self.assertEqual(data[248], 11); self.assertEqual(data[26], 0)
        self.assertEqual(uploader.inspect_config(data + bytes([255])*3840, 'target'), dict(kind='target', id=21, position='Front', sibling=22))
    def test_completion_precedes_mirror_and_preserves_all_other_data(self):
        flash = Flash(); before = flash.read_flash(0x3fb000, 4096); bank_b = bytes(flash.blocks[0x3fa000]); legacy = bytes(flash.blocks[0x3f9000])
        after, preserved = uploader.provision_blank_target(flash, before, PLAN['factory'], PLAN, lambda *_: None)
        self.assertEqual(after[256:], before[256:]); self.assertEqual(preserved, legacy)
        self.assertEqual(bytes(flash.blocks[0x3fa000]), bank_b)
        self.assertEqual(bytes(flash.blocks[0x3f9000]), legacy)
        marker = next(i for i,e in enumerate(flash.events) if e[0]=='program' and e[1]==0x3f801c)
        erase = next(i for i,e in enumerate(flash.events) if e[0]=='erase')
        self.assertLess(marker, erase)
        self.assertTrue(any(e[0]=='read' and e[1]==0x3f8000 and e[2]==4096 for e in flash.events[:marker]))
        state = uploader.inspect_board(flash, after, 'target', PLAN['factory'], lambda *_: None)
        self.assertEqual(state['canonical'], 'A'); self.assertTrue(state['configurationValid'])
    def test_failures_before_completion_never_touch_mirror(self):
        for cut in range(1, 8):
            flash = Flash(); before = flash.read_flash(0x3fb000, 4096); flash.fail_at = cut
            with self.assertRaises(OSError): uploader.provision_blank_target(flash, before, PLAN['factory'], PLAN, lambda *_: None)
            self.assertEqual(bytes(flash.blocks[0x3fb000]), before)
            self.assertFalse(any(e[0]=='erase' for e in flash.events))
    def test_guard_failures_never_write_anything(self):
        for field,value in [('id',0),('id',255),('sibling',21),('position','Side'),('hue',17),('main',0),('term',0),('channel',14),('factory','ff')]:
            flash = Flash(); bad = {**PLAN,field:value}; before = flash.read_flash(0x3fb000,4096)
            with self.assertRaises(ValueError): uploader.provision_blank_target(flash,before,PLAN['factory'],bad,lambda *_:None)
            self.assertEqual(flash.writes,0)
        for wrong in ('factory','mirror','bank'):
            flash=Flash()
            if wrong=='mirror': flash.blocks[0x3fb000][0]=33
            if wrong=='bank': flash.blocks[0x3fa000][0]=33
            before=flash.read_flash(0x3fb000,4096)
            with self.assertRaises(ValueError): uploader.provision_blank_target(flash,before,'f4:cf:a2:00:00:01' if wrong=='factory' else PLAN['factory'],PLAN,lambda *_:None)
            self.assertEqual(flash.writes,0)

if __name__ == '__main__': unittest.main()
