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

## Initial USB install on assembled equipment

For an unrecognized board, first use the checked read-only inspection:

```sh
uv run python scripts/flash_checked.py --port YOUR_PORT --role target --inspect-only
```

It saves private mirror/journal checkpoints, validates the highest complete
factory-bound record and checks older layout locations if no record is known.
It writes no firmware/configuration and deliberately leaves the board in its
bootloader. A blank/unknown identity requires an explicit provisioning choice,
not guessed IDs or an ordinary firmware upload. Normal checked uploads also
validate the configuration journals before programming. Boot verification
accepts bounded feature tokens while still requiring exact role/version/ID,
target position/sibling and one normal boot.

A genuinely blank target can be provisioned only with an explicit factory-bound
JSON plan and `--provision-target PLAN --confirm-provision --expected-id ID`.
The plan records factory MAC, ID, sibling, Front/Back, factory hue and current
Main/generation/channel. Preflight requires real 4-MB flash, blank identity,
erased A/B and no recoverable legacy identity. Bank A header/payload is verified
before its final WIT1 marker; only then is the mirror replaced, preserving its
bytes 256..4095. Bank B, 0x3f9000 and SDK sectors remain untouched. Programming,
configuration checks and one normal boot reuse the same handle. This is not a
recovery shortcut for a configured/unknown board and never uploads an initializer.

An inspected blank target with nonblank unused bytes136..231 additionally needs
`checkpointSha256`, the exact SHA256 of its complete4096-byte mirror, in that
factory-bound plan. Those unused bytes are preserved in both the new bank and
mirror; current target fields0..135 and232..255 must still be uniformly zero or
erased. This does not relax erased-bank or legacy-recovery checks. Inconsistent
repeated reads, including on the same serial handle, stop provisioning before
any write: stabilize power/flash access and inspect again rather than force it.

Stop games; connect exactly one board's NodeMCU **data USB**, not just its
charger. Close USB debug and serial monitors. Keep power stable; avoid shooting
or changing settings while equipment is being flashed.

```sh
uv sync --locked
make test
uv run pio run
uv run pio device list
uv run python scripts/flash_checked.py --port YOUR_PORT --role gun
# Target instead:
uv run python scripts/flash_checked.py --port YOUR_PORT --role target
```

Build/test once after source changes, not for every board. Both front and back
use the target image. This works with Main off and needs no Wi-Fi connection.
Guns and targets have separate ID spaces; target siblings need not be consecutive.

The uploader uses one serial handle throughout:

Small configuration writes are verified through aligned full-sector reads,
then an exact range comparison. This avoids short unaligned stub readbacks;
whole journal/mirror verification and no-replay guards remain unchanged.

1. Enter the bootloader; verify the role, stored ID/sibling and real 4-MB flash.
2. Save the full 4-KB configuration sector at 0x3fb000 to an ignored,
   factory-MAC/timestamp-named `.build/usb-…-before.bin` checkpoint.
3. Upload the normal image at 460800 baud and verify its hash.
4. Return to 115200 baud and compare the full configuration sector **before**
   starting the application.
5. Reset once, then passively observe startup on the same handle. Require exit
   code 0 and `stage: complete`; startup logs are saved beside the checkpoint.

Do not run a separate post-flash `read_flash`, reopen a serial monitor, or
reset the application as a check. EEPROM saving erases a sector before rewriting
it; an external reset can interrupt that window. `--before no_reset` does not
prevent every serial-open pin change. These checkpoints are configuration
backups, not full firmware backups; keep them private and do not commit binaries.

On any identity/record/hash/boot error, stop and inspect the reported stage.
Do not retry a write blindly, assign guessed IDs or run an initializer. Recover
only with a validated checkpoint for the same physical factory MAC, keeping
verification in the bootloader until the configuration is sound. Unplug only
after completion; keep the device on its battery if it must remain online.

Journal-enabled firmware also retains board-bound A/B configuration records.
Do not repair only the EEPROM mirror: the newer journal can restore its previous
contents on boot. Recovery must inspect those records as well; never blindly
erase their sectors or the preserved legacy sector at 0x3f9000.

Never upload gun_init/plastron_init to configured equipment. Normal migration
preserves self/sibling/kit MACs, rules, score schema and sound tracks.
It initializes pairing transition records once, using the gun's unused
secondary-MAC storage at 18..23 and target bytes 32..55. Retain the backup;
subsequent record corruption is an error, not permission to reinitialize.
Firmware 4.4 / radio v5 must be installed on Main, the gun and both targets
before starting a new game. Existing 3.x equipment needs
this one USB migration. The old ArduinoOTA tools remain available for recovery
on their original maintenance networks; the new relay does not pretend old
firmware understands receiver pull.
For 4.3 to 4.4, use the normal Wi-Fi relay with games stopped: targets first,
then guns, Main last. New targets temporarily receive both 4.3 and 4.4 IR;
old targets cannot decode the shorter frame. Pairing identities are unchanged.
A first gun migration ends an incompatible legacy round; ordinary updates of
current firmware do not erase its running-round flag. A truly blank/replacement
board requires separate, explicitly authorized identity provisioning.

## Subsequent fleet updates

### Direct home Wi-Fi OTA

Current gun release is415, target413. Keep devices in confirmed scoped standby
during a rollout; Main's API remains available while it is in standby.
Gun415 prevents sleeping followers from self-electing and releases obsolete
home routes. Its idle home repair does not weaken active-round/update fences.
The target413 image is byte-identical across this gun-only change.
Dispatch fields release their heap snapshot before admission without weakening
the12422-byte guard. A rejected untouched receiver may wait within30 seconds;
an uncertain dispatch is never repeated.

Gun and target 4.13 add maintenance-only downloads from the laptop. Use the
Home Wi-Fi route in the update dialog after one explicit Main-relay or checked
USB migration of the selected boards. Direct mode never silently falls back.
Main and the laptop must share a reachable home subnet; each updating board
joins the configured 2.4-GHz SSID with DHCP after stopping IR/ESP-NOW. Routers
with client isolation, a blocked laptop firewall or missing home credentials
fail without an automatic second programming request.

The laptop serves password-protected, token/role/ID/Main-generation-bound
immutable images. Main journals at most three concurrent jobs before any send;
the laptop journals its intent before dispatch. Both journals retain interruption
as unknown/failed, never replay it at boot. Exact size/full MD5 protect staging.
Each wave needs fresh reboot/token/version and nonce-bound build proof before
the next wave. Main goes last and additionally needs exact running MD5/size,
fresh full monitoring and the unchanged memory reserve. Stop prevents new
dispatches; already dispatched jobs settle without cutting an active flash.

Gun/target release labels and compatibility floors are separate in `version.h`.
This OTA-only release keeps both gameplay floors at412, so unchanged412 targets
remain playable with415 guns. Raise a floor only for an actual incompatible
radio/IR/control/behaviour change; never infer compatibility from a common label.

Removal gate: record fresh home-OTA capability/build and verified reboot proof
for the complete physical inventory, including boards currently offline. Then
remove the Main cache/relay transport and its UI option, parent `FleetUpdater`,
legacy `RelayReceiver::begin/service` branch and migration-only checks/tests in
a separate cleanup. Preserve checked USB recovery, configuration journals and
direct-job authentication/proofs. Do not delete migration based on one successful
kit, a version label or a partial fleet. Away-from-home updates will then need
checked USB or a deliberately configured maintenance router/hotspot.

Current4.12 images also require `otaLifecycleV1` on an explicitly selected Main.
This hotfix keeps socket expiry enabled for ordinary/deferred replies, retains
partial writes and releases completed image files promptly. The12422-byte dispatch
guard and6000-byte network reserve remain unchanged. Before/after/rejection memory
observations are retained in each laptop OTA row; a passing build is not live batch
acceptance. Install Main first when the marker is missing, with exact build/reboot
and fresh full-feed verification. Never add an unselected Main or bypass low RAM.

4.11 requires an explicitly selected older Main to install `deviceTools411`
before receivers. Multi-device batches stop testing and use low power on supported
online targets only, then restore target normal power after all flash work settles.
Guns, including Main, retain their explicit power setting. Old boards
cannot enter standby until upgraded. Lost replies stop without command replay;
incomplete restoration is visible. Blue fast OTA blinking overrides low-power blue.
Target standby blanks the strip, holds red/green and keeps blue on. Sleeping
targets report directly so a normal-power owner cannot hide their presence.

1. Build the normal gun/target images.
2. Connect the laptop console to Main through USB, its AP, or home LAN.
3. Stop games. Open Device debug → Wi-Fi updates; select devices and confirm power.
4. The laptop sends each role image once to Main's flash cache.
5. Each receiver joins Main's AP, pulls its authenticated job image into OTA
   staging, verifies its digest and reboots. Main goes last after bootstrap.
6. Fresh firmware/job reports confirm success; Main also needs a fresh full feed.
   A failure stops remaining jobs;
   click the failed row for details. Do not retry an ambiguous upload blindly.

No buttons, exposed GPIO or per-target laptop Wi-Fi switching are needed.
For a pre-4.3 Main, include Main in the selection. The batch upgrades Main first,
verifies its exact token/firmware and full-feed recovery, then continues the
original receivers. It never adds an unselected Main. Future compatible batches
keep Main last. A passing SHA-bound memory-budget report is required before
Wi-Fi or checked USB uploads; rebuilding cannot bypass the static DRAM limit.
The phone app handles games; builds/image uploads run on the laptop.
During a Wi-Fi transfer, the receiver's blue connection LED blinks. Main shows
`Receive`, `Send T<ID>` or `Reboot T<ID>` with progress on its LCD. USB bootloader
uploads show progress on the laptop, not through application-controlled LEDs.
Keep batteries charged and USB recovery available. Never remove power during
flash programming. ESP8266 OTA is staging plus bootloader copy, not A/B rollback.

Flash layout: application/staging below 0x200000; cache 0x200000..0x3f8000;
EEPROM mirror remains 0x3fb000; SDK/RF sectors above. Configuration banks A/B
use 0x3f8000 and 0x3fa000; cache ends exclusively before A. Cache mounts without autoformat.
The legacy 0x3f9000 sector is preserved, not included in the cache.
Only verified completely erased storage may be initialized. Unknown non-empty
storage is rejected. Images are limited to 900,000 bytes per role, with cache
and SDK staging checks. Job phase boundaries are journaled, not byte ticks.

Configuration commits validate factory binding, immutable identity, generation
and CRCs, write/verify the inactive bank with a final commit marker, then replace
the mirror. The active copy is never erased. Boot restores an interrupted mirror
before reading identity. Guns store 1152 bytes; targets remain 256, and old
256/768-byte gun records migrate without moving legacy audio/identity/score bytes.
Unknown non-empty banks are not formatted. If the very first ownership write
is interrupted, the original mirror remains intact but writes are blocked until
inspection. A valid owned bank permits recovery of an interrupted inactive bank.
This protects configuration, not firmware rollback. Host fault-injection tests
do not substitute for power/RF acceptance on the actual equipment.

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
