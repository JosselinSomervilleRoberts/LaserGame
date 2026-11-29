# Connect, upload and recover

## Private configuration

Copy `config/secrets.example.h` to ignored `config/secrets.h`.
Set a shared WPA2 key (8–63 characters), private USB/update password,
initial Main ID, and optional home SSID/password. Home Wi-Fi must be 2.4 GHz.
Never commit the file or firmware/backups containing those credentials.

Each gun has `LaserGame-<ID>`. Main can join home Wi-Fi while keeping its AP.
Idle devices discover the channel. Active games do not scan/retune to chase
a changed home channel. Home loss leaves gameplay intact.
A home subnet overlapping 192.168.4.0/24 is rejected to avoid ambiguous routing.

## First USB install

Stop games; connect one board's NodeMCU **data USB**, not just its charger.
Close USB debug and serial monitors before flashing.

```sh
uv sync --locked
make test
uv run pio run
uv run pio device list
uv run python ~/.platformio/packages/tool-esptoolpy/esptool.py --port YOUR_PORT flash_id
```

For a verified 4 MB board, save a private recovery copy:
```sh
mkdir -p backups
uv run python ~/.platformio/packages/tool-esptoolpy/esptool.py --port YOUR_PORT \
  --baud 115200 read_flash 0x0 0x400000 backups/BOARD-before.bin
```

Then upload **one matching normal role**:
```sh
uv run pio run -e gun -t upload --upload-port YOUR_PORT
# Target instead:
uv run pio run -e plastron -t upload --upload-port YOUR_PORT
```

Never upload gun_init/plastron_init to configured equipment. Normal migration
preserves self/sibling/kit MACs, rules, score schema and sound tracks.
It initializes pairing transition records once, using the gun's unused
secondary-MAC storage at 18..23 and target bytes 32..55. Retain the backup;
subsequent record corruption is an error, not permission to reinitialize.
Firmware 4.0 / radio v5 must be installed on all participants before playing;
v4 equipment cannot participate in a v5 round. Existing 3.x equipment needs
this one USB migration. The old ArduinoOTA tools remain available for recovery
on their original maintenance networks; the new relay does not pretend old
firmware understands receiver pull.

## Subsequent fleet updates

1. Build the normal gun/target images.
2. Connect the laptop console to Main through USB, its AP, or home LAN.
3. Stop games. Open Device debug → Wi-Fi updates; select devices and confirm power.
4. The laptop sends each role image once to Main's flash cache.
5. Each receiver joins Main's AP, pulls its authenticated job image into OTA
   staging, verifies its digest and reboots. Main goes last.
6. Fresh firmware/job reports confirm success. A failure stops remaining jobs;
   click the failed row for details. Do not retry an ambiguous upload blindly.

No buttons, exposed GPIO or per-target laptop Wi-Fi switching are needed.
The phone app handles games; builds/image uploads run on the laptop.
Keep batteries charged and USB recovery available. Never remove power during
flash programming. ESP8266 OTA is staging plus bootloader copy, not A/B rollback.

Flash layout: application/staging below 0x200000; cache 0x200000..0x3f8000;
EEPROM remains 0x3fb000; SDK/RF sectors above. Cache mounts without autoformat.
The legacy 0x3f9000 sector is preserved, not included in the cache.
Only verified completely erased storage may be initialized. Unknown non-empty
storage is rejected. Images are limited to 900,000 bytes per role, with cache
and SDK staging checks. Job phase boundaries are journaled, not byte ticks.

## Diagnostics

The monitor shows radio RX/drops, heap, loop gap, uptime, link state and errors.
Radio TX success is not proof of an application link. Both targets need fresh
matching challenges and finalized commits. Export saves a bounded JSON snapshot.
Loop gap is the maximum interval between network-service passes in each report,
not ping time. Flash work or a blocking menu can cause a one-off spike.
The gun's A0 button is sampled no faster than every 20 ms; repeated ADC reads
previously stalled Wi-Fi despite working association and TCP handshakes.

Transient busy/timeouts preserve only still-fresh equipment reports for at most
four seconds, pause controls and mark scores stale. Persistent loss turns lamps
off. Source changes, invalid data and programming immediately invalidate reports.

If Wi-Fi stays on “Obtaining IP address”, try forgetting/rejoining the AP.
The earlier phone test required static 192.168.4.210/24, gateway 192.168.4.1;
a laptop workaround is .211. Never assign the same address to two clients.
The DHCP-server flag does not prove a client received a lease.
This remains a physical acceptance test, not a claimed software-only fix.

USB debug may restart a CH340 board on open. Monitoring explicitly promotes
the connected gun; ordinary charging/flashing does not. Disconnect debug before
uploading. Do not open/reset USB during a Main self-update.
