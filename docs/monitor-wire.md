# Compact monitor

`GET /api/monitor`, MIME `application/vnd.lasergame.monitor`. Same network
access rules as `/api/devices`; no controls or EEPROM writes. JSON remains
available at `/api/devices`. Its `compactMonitor:true` capability enables the
compact route in laptop/Android adapters, which return the existing JSON shape
to the UI. Only a 404 permits read-only fallback to JSON.

## Firmware 4.1 · LGM2

The same MIME uses magic `LGM` plus numeric byte 2. Header stays 136 bytes;
device records grow to 76. Header 126 is settings length 212, header 134 is the
API gun's clock epoch (0..255). V1 device bytes 0..55 retain their meaning;
56 health, 57 capacity, 58 flags, 59 clock epoch, 60 action remaining ms,
64/68/72 names/teams/rules revisions. Flags: fresh 0, reload 1, team confirmed 2,
known 3, saved kit 4; remaining bits zero. Unknown/stale measurements decode null.

After devices, events and error strings, append the 212-byte arena block:
names 72, teams 96, rules 32 and three u32 revisions. Maximum frame is 4,062
bytes for 40 devices. Names, rules, clocks and control layouts are specified in
[the shared 4.1 contract](core-4.1-wire.md). LGM1 remains diagnostic-compatible.

## LGM1 compatibility format

All integers are little-endian. IPv4/MAC fields are raw octets. The frame is
136-byte header, up to 40 device records, up to 20 event records, then the relay
and cache error strings. Exact length is required; maximum 3,050 bytes. No
padding or trailing data. Errors are valid UTF-8, at most 127 bytes each.
The layout/version is unchanged; frames containing at most 32 devices remain
compatible. Update older clients before monitoring more than 32 devices.

## Header

| Offset | Type | Field |
| --- | --- | --- |
| 0 | 4 bytes | `LGM` followed by numeric byte 1 |
| 4 | u16 | Total frame bytes |
| 6 / 7 | u8 / u8 | Device / event count |
| 8 / 9 / 10 / 11 | u8 each | Host gun / Main gun / channel / radio protocol |
| 12 | u16 | Flags: bit 0 Main ready, 1 home connected, 2 HTTP enabled, 3 AP DHCP |
| 14 / 16 / 20 | u16 / u32 / u16 | Firmware code / Main generation / match |
| 22 / 23 / 24 | u8 / u8 / u32 | AP clients / ESP-NOW role / last flash token |
| 28 / 32 | u32 each | Uptime seconds / free heap |
| 36 / 40 / 44 | u32 each | RX / queued / delivered |
| 48 / 52 / 56 / 60 | u32 each | Send errors / delivery errors / malformed / overflow |
| 64 / 68 / 72 / 76 | u32 each | Loop gap / registry drops / HTTP requests / HTTP replies |
| 80 / 84 / 88 | 4 / 4 / 6 bytes | Home IPv4 / AP IPv4 / actual AP MAC |
| 94 / 95 | u8 / u8 | Relay state / reserved zero |
| 96 / 100 / 104 | u32 each | Relay token / sent bytes / image bytes |
| 108 / 112 / 116 | u32 / u32 / u8 | Cache received / total / flags: receiving bit 0, initializing bit 1 |
| 117 / 118 / 119 / 120 | u8 / u8 / u8 / u32 | Maintenance kind / ID / state / token |
| 124 / 125 / 126 | u8 / u8 / u16 | Relay error length / cache error length / reserved zero |
| 128 / 134 | 6 bytes / u16 | Actual station MAC / reserved zero |

Maintenance kind: 0 none, 1 gun, 2 target. State: 0 none, 1 queued,
2 accepted, 3 busy, 4 disabled, 5 timeout. A zero token requires kind/ID/state
zero. A nonzero token requires a valid kind/ID and state 1..5.
Other header flag bits are zero. Host/Main are 1..9, Main generation is nonzero,
channel 1..13, protocol 5. Relay state is 0..5; tokens fit 24 bits.

## Device record · 56 bytes

| Offset | Type | Field |
| --- | --- | --- |
| 0 / 1 / 2 / 3 | u8 each | Kind (1 gun, 2 target) / ID / protocol / reserved zero |
| 4 / 6 / 8 / 10 / 11 | u16 / u16 / u16 / u8 / u8 | Flags / firmware / match / used returns / reserved zero |
| 12 / 16 / 20 / 24 / 28 | u32 each | Presence age ms / raw telemetry / uptime / RX / drops |
| 32 / 36 / 40 | u32 each | Heap / loop gap / age-adjusted remaining ms |
| 44 / 48 / 50 / 52 | i32 / u16 / u16 / u32 | Score / kills / deaths / packed rules |

Flags: 0 online, 1 status fresh, 2 diagnostics fresh, 3 resources fresh,
4 uptime fresh, 5 score known, 6 score fresh, 7 clock fresh, 8 rules known,
9 rules fresh, 10 Main-control ready, 11 update ready, 12 shared-update ready,
13 friendly fire, 14 status known. Bit 15 is zero. Fresh score/rules/status
require their known flag. Missing measurements decode to null, never zero.
Online and Main-control readiness are independent of pairing readiness.

IDs: guns 1..9, targets 1..254; no duplicate kind/ID. Device MACs are derived
from these validated canonical radio identities, not guessed factory MACs.
An unknown target status has unknown position/owner/pairing; do not invent Front.
Raw telemetry and packed rules use [the radio contract](protocol.md). The
decoded snapshot has `page:0,pages:1` and includes all records in this frame.

## Event record · 21 bytes

| Offset | Type | Field |
| --- | --- | --- |
| 0 / 6 / 7 / 9 / 13 / 17 | 6 bytes / u8 / u16 / u32 / u32 / u32 | Actual sender MAC / message / match / timestamp ms / value / term |

Reject wrong magic/version/MIME, length, reserved bits, counts, IDs, duplicate
records, malformed UTF-8 or inconsistent known/fresh flags. HTTP/TCP provides
transport checks; this is not an encrypted or internet-facing protocol.
