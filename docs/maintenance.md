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
Current gameplay requires Main/guns and both targets to meet their independent
compatibility floors (currently412). Every board below4.13, including3.x and
4.3–4.12 equipment, needs the normal checked USB image once before direct home OTA.
For known boards add `--expected-id ID` to the gun/target command above; this
checks the existing identity, never assigns a new one. Complete one board with
exit0 and `stage: complete` before connecting the next, reusing the checked role
image for the batch. Main can remain off; neither home nor gun Wi-Fi is needed.
ArduinoOTA, its maintenance AP/server and the temporary relay are removed from
current firmware. No intermediate4.13 image is needed: flash the current normal
gun/target image directly. Afterwards use direct home OTA; checked USB remains
the recovery route even if Wi-Fi is unavailable.
Discovery identifies them without claiming that they understand the new pull.
Pairing identities are preserved; complete each kit before playing.
A first gun migration ends an incompatible legacy round; ordinary updates of
current firmware do not erase its running-round flag. A truly blank/replacement
board requires separate, explicitly authorized identity provisioning.

## Direct home Wi-Fi OTA

Current releases are gun421 and target417; gameplay floors are independently412.
The temporary Main cache/relay transport and its UI option are removed after the
complete physical inventory's413 migration. Older boards need checked USB first.
No initializer, pairing reset, storage format or unselected Main is added.

Keep equipment in confirmed standby with stable power. Main/API remains awake;
sleeping followers do not elect themselves. Standby fixes the arena channel and
permits only Main's known same-channel home reconnect. Wake Main explicitly for
new discovery if its router moved. Low power is not deep sleep or a battery sensor.

Select equipment in Device debug → Wi-Fi updates. Main and laptop must share the
configured2.4-GHz home subnet. Receivers stop IR/ESP-NOW, join home with DHCP and
pull password/token/role/ID/Main-generation-bound immutable images from the laptop,
at most three at once. No laptop Wi-Fi switching or internet is required.
After staging exact size/full MD5, each board journals its flash token and reboots.
Fresh reboot/token/version and nonce-bound build identity precede the next wave.
Main updates last and also needs exact running MD5/size plus fresh full monitoring
with12422 free bytes and a6166-byte block. The6000-byte reserve is unchanged.

Stop bars future dispatches; already dispatched flashes settle. Lost replies and
uncertain outcomes are never automatically repeated. Only an explicit untouched
RAM rejection may wait within30 seconds after scope verification. Main's post-boot
RAM/full-feed acceptance also waits read-only within30 seconds, without reflashing.
Blue fast OTA blink overrides standby blue, then restores it. Power settings,
owner/sibling/full pairing tokens, factory identities, scores and history survive.

Gun and target release numbers do not need to match. Only incompatible behaviour
raises their separate gameplay floors. For a gun-only change, select Guns and leave
unchanged targets alone. The Android app handles games; firmware uploads run on
the laptop. Initial installs/recovery use the checked single-handle USB procedure.

LittleFS remains at0x200000..0x3f8000 for journals/results; old verified image files
may remain unused and are not erased. Mounts never autoformat. Unknown/unmounted
storage blocks dispatch and requires inspection. Gun EEPROM remains1152 bytes,
targets256; mirror0x3fb000, factory-bound A/B0x3f8000/0x3fa000 and legacy0x3f9000
are preserved. Boot recovery uses the highest complete verified journal, not an
EEPROM-only restore. OTA staging is not an A/B firmware rollback guarantee.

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
