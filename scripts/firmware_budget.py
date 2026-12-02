"""Static ESP8266 DRAM/flash gate; reports bind measurements to exact build bytes."""
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
DRAM_SECTIONS = (".data", ".rodata", ".bss", ".noinit")


def policy(environment, root=ROOT):
    document = json.loads((root / "config/firmware-budgets.json").read_text())
    budget = document["environments"][environment]
    if document["version"] != 1 or any(type(budget[key]) is not int or budget[key] <= 0
                                       for key in ("ramBytes", "flashBytes")):
        raise ValueError("Invalid firmware budget")
    return budget


def measurements(output):
    sections = {}
    for line in output.splitlines():
        match = re.match(r"^\s*(\.[\w.]+)\s+(\d+)\s+\d+\s*$", line)
        if match and match[1] in DRAM_SECTIONS:
            if match[1] in sections:
                raise ValueError("Duplicate ELF DRAM section")
            sections[match[1]] = int(match[2])
    if not all(key in sections for key in (".data", ".rodata", ".bss")):
        raise ValueError("Missing ELF DRAM measurements")
    return sections


def report(environment, image, elf, sections, budget):
    ram = sum(sections.values())
    return {"version": 1, "environment": environment,
            "sha256": hashlib.sha256(image).hexdigest(),
            "elfSha256": hashlib.sha256(elf).hexdigest(),
            "ramBytes": ram, "flashBytes": len(image), "sections": sections,
            "budget": budget, "passed": ram <= budget["ramBytes"] and len(image) <= budget["flashBytes"]}


def validate_report(data, environment, image, elf, budget):
    # Do not trust a stale 'passed' flag, old limit, or another role's report.
    expected = report(environment, image, elf, data["sections"], budget)
    if (data != expected or not expected["passed"] or
            not all(key in data["sections"] for key in (".data", ".rodata", ".bss")) or
            any(key not in DRAM_SECTIONS or type(value) is not int or value < 0
                for key, value in data["sections"].items())):
        raise ValueError("Missing, stale or failed firmware budget report; rebuild before upload")
    return data


def verify_build(path, environment):
    try:
        image = path.read_bytes()
        data = json.loads((path.parent / "firmware-budget.json").read_text())
        validate_report(data, environment, image, path.with_suffix(".elf").read_bytes(), policy(environment))
        return image
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise ValueError("Missing, stale or failed firmware budget report; rebuild before upload") from error


def check_build(path, environment, size_tool):
    elf = path.with_suffix(".elf")
    sections = measurements(subprocess.check_output([size_tool, "-A", str(elf)], text=True))
    data = report(environment, path.read_bytes(), elf.read_bytes(), sections, policy(environment))
    (path.parent / "firmware-budget.json").write_text(json.dumps(data, indent=2) + "\n")
    print(f"Firmware budget {environment}: DRAM {data['ramBytes']}/{data['budget']['ramBytes']}; "
          f"image {data['flashBytes']}/{data['budget']['flashBytes']} bytes; "
          f"SHA256 {data['sha256']}")
    if not data["passed"]:
        raise ValueError("Firmware exceeds its runtime-headroom budget; no upload permitted")
