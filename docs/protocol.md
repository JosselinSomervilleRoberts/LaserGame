# Radio and IR contract (v3)

Update the gun **and both targets together**. The eight-byte radio layout is
unchanged, but pairing, snapshots and hit acknowledgement are new. v2 and v3
are not supported in one game. Saved identity/pairing offsets are preserved.

## Identity and transport

- ESP8266 station MAC: guns `32:32:32:32:32:01..09`, targets
  `32:32:32:32:50:01..fe`, gateway `32:32:32:32:40:01`.
- Targets have reciprocal sibling IDs, opposite positions and equal base hues.
- ESP-NOW, station interface, fixed channel 1, no access point needed for play.
- Packet: ID byte, three reserved bytes, little-endian `uint32_t value` at byte 4.
  Reject any length other than eight. Reserved bytes are not interpreted.
- Callbacks enqueue a copy; the main loop handles state, flash and responses.
  Queues are bounded. API enqueue errors are counted, not called delivery success.

## Pairing and recovery

1. An unpaired gun sends a 32-bit NEC-format pairing shot. A front target
   extracts the gun ID and sends `JoinFront` (1).
2. Gun accepts only an empty front slot. The request includes the configured
   sibling ID, so an unrelated target cannot become the rear by arriving second.
3. Gun sends `Accept` (2), then `Ping` (5). Target accepts only its requested gun,
   then echoes `Pong` (6). The gun marks that target online only on a fresh echo.
4. Front target repeatedly sends its gun ID to its configured sibling (3).
   Rear sends `JoinBack` (15); the gun verifies sibling ID and base hue.
5. Heartbeat/state every 300 ms, offline after 3 s. Disconnected paired devices
   retry every second, including when **both** targets are offline. Unknown
   targets reconnecting to a gun that forgot/unpaired them receive `Unpair` (50).

Pairing candidates expire after 10 s; confirmed identities do not. A rear target
joining later still works. Targets become paired after a valid accepted ping;
the gun persists a target only after its pong. If one side's flash write/reply
is lost, retries either restore the match or clear the orphan safely. Flash is
not written for heartbeats. A timeout never clears saved health or identity.

| IDs | Direction | Value |
| --- | --- | --- |
| 1 / 15 | front / back → gun | low byte: base hue; next byte: sibling ID |
| 2 | gun → target | 1 accept, 2 reject |
| 3 | front → sibling | gun ID 1..9 |
| 4 / 8 | target → gun | base hue + sibling ID (restore request / probe reply) |
| 5 / 6 | gun ↔ target | nonzero challenge and exact echo; expires after 3 s |
| 7 | gun → target | probe saved pairing |
| 16 | gun → target | complete target state, below |
| 10 / 18 | target ↔ gun | hit event and exact acknowledgement |
| 30 | controller → guns | 1 start, 2 stop |
| 35 | victim → shooter | victim ID bits 0..3, friendly bit 4, target position starting bit 5 |
| 40 / 41 | controller → guns | respawns / base returns, 0..255 |
| 42 / 43 | controller → guns | respawn seconds / game minutes, 0..255 |
| 44 | controller → guns | target lights, 0 off / 1 on |
| 50 | gun → target | explicit unpair |
| 60 | controller → guns | eliminate opponents with a different hue |
| 70 | devices → gateway | telemetry, below |

Target state (16): hue bits 0..7; team chosen bit 8; alive bit 9; playing bit 10;
lights bit 11. Periodic snapshots replace reliance on the old one-shot commands
9, 11, 12, 20, 31 and 45. A lost/out-of-order snapshot heals on the next update.
IDs 13/14 from the old sibling-state protocol are no longer used.

## IR and hits

32-bit NEC-format raw value `0x0PWRH866`: player 1..9, weapon 0..3, role 1..2,
team 0..7, fixed marker `0x866`. Weapon zero is pairing, not damage. The enabled
game weapon is pistol (1). Use shifts/masks, never floating-point `pow()`.

These are custom NEC values, so the receiver accepts `NEC` and `NEC_LIKE` from
IRremoteESP8266, but requires 32 bits, no NEC repeat flag, a valid marker and
valid fields. Unknown protocols/64-bit values/remotes are ignored.

Hits use player/weapon/role/team at their IR positions, sequence bits 4..11,
target position 1/2 at bits 0..3. Target retries up to four times at 80 ms
intervals; pending delivery expires at 500 ms. Gun acknowledges valid hits from
online paired targets, suppresses duplicate/reordered sequences, and has shared
200 ms immunity so front/back reception does not inflict double damage. Target
also suppresses hits for 200 ms. An isolated lost transmission can recover;
sustained packet loss can still lose a hit. This is not a guaranteed-delivery
transport or protection against intentional radio replay/spoofing.

## Gateway

Telemetry every second. Gateway declares presence stale at 4 s, independently
of gun/target link status. Maximum 32 distinct devices per gateway boot.

- Gun: hue bits 0..7; front/back online bits 8/9; playing/alive/lights bits
  10/11/12; ammo bits 16..23; remaining respawns bits 24..31.
- Target: base hue bits 0..7; link online bit 8; rear position bit 9; paired
  bit 10; gun ID bits 16..23 (zero when unpaired).

Gun controls are accepted only from the configured controller MAC (EEPROM
24..29, fallback gun 1) or the gateway MAC. Gateway controls are password-
protected POSTs, with a non-simple header to reject cross-origin forms.
Commands are retried three times; the UI says **queued**, not **confirmed**.
Confirmation is the next reported device state. ESP-NOW is unencrypted and MACs
can be spoofed; use a trusted local arena, not an exposed/public network.
