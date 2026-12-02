from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import firmware_budget as gate


class FirmwareBudgetTests(unittest.TestCase):
    def test_sections_and_old_regression(self):
        sections = gate.measurements(".data 2848 1073643520\n.noinit 56 1073646368\n"
                                     ".rodata 15536 1073646432\n.bss 44600 1073661968\n.irom0.text 488064 1075843088")
        report = gate.report("gun", b"image", b"elf", sections, gate.policy("gun"))
        self.assertEqual(report["ramBytes"], 63040)
        self.assertFalse(report["passed"])
        with self.assertRaises(ValueError):
            gate.validate_report(report, "gun", b"image", b"elf", gate.policy("gun"))
        for text in (".data 3 0\n.bss 4 0", ".data 1 0\n.data 2 0\n.rodata 1 0\n.bss 1 0"):
            with self.assertRaises(ValueError): gate.measurements(text)

    def test_hash_policy_role_and_flash_limit(self):
        budget = {"ramBytes": 10, "flashBytes": 8}
        data = gate.report("gun", b"image", b"elf", {".data": 1, ".rodata": 2, ".bss": 3}, budget)
        self.assertTrue(data["passed"])
        gate.validate_report(data, "gun", b"image", b"elf", budget)
        for role, image, elf, limits in (("plastron", b"image", b"elf", budget),
                                         ("gun", b"changed", b"elf", budget),
                                         ("gun", b"image", b"other", budget),
                                         ("gun", b"image", b"elf", {"ramBytes": 11, "flashBytes": 8})):
            with self.assertRaises(ValueError): gate.validate_report(data, role, image, elf, limits)
        self.assertFalse(gate.report("gun", b"too large", b"elf", data["sections"], budget)["passed"])


if __name__ == "__main__": unittest.main()
