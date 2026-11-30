package com.lasergame.console;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.zip.CRC32;

/** Validation for 4.2 LGC2 controls and their request-bound LGA2 acknowledgements. */
final class ControlWire {
  static final String MIME = "application/vnd.lasergame.control",
                      ACK_MIME = "application/vnd.lasergame.ack";
  static final int MAX_BYTES = 148, ACK_BYTES = 20;
  static final String[] ACK_MESSAGES = {"Accepted", "Invalid request",
      "Settings changed; reload before editing", "Use the current Main", "Equipment busy",
      "Configuration could not be saved", "Not confirmed before timeout", "Equipment unavailable",
      "Firmware 4.2 required"};
  static final class Proof {
    final long generation;
    final boolean enabled;
    Proof(long generation, boolean enabled) {
      this.generation = generation;
      this.enabled = enabled;
    }
    boolean allows(long currentGeneration) {
      return enabled && generation == currentGeneration;
    }
  }
  static final class Command {
    final long requestId, expectedRevision;
    final int operation, target;
    final byte[] bytes;
    Command(byte[] value) {
      // Own validated bytes while a control waits in its worker queue.
      bytes = value.clone();
      requestId = u32(bytes, 4);
      expectedRevision = u32(bytes, 12);
      operation = u8(bytes, 8);
      target = u8(bytes, 9);
    }
  }
  static Command base64(String text) {
    if (text == null || text.length() > 200 || text.length() % 4 != 0
        || !text.matches("[A-Za-z0-9+/]*={0,2}"))
      throw invalid("base64");
    return decode(Base64.getDecoder().decode(text));
  }
  static Command decode(byte[] bytes) {
    if (bytes == null || bytes.length < 20 || bytes.length > MAX_BYTES || !magic(bytes, 'C'))
      throw invalid("frame");
    int operation = u8(bytes, 8), target = u8(bytes, 9), length = u16(bytes, 10);
    if (length > 128 || bytes.length != 20 + length || u32(bytes, 4) == 0
        || !shape(operation, target, length)
        || u32(bytes, bytes.length - 4) != crc(bytes, bytes.length - 4))
      throw invalid("length/opcode/CRC");
    switch (operation) {
      case 1:
        name(bytes, 16);
        break;
      case 2:
        if (u8(bytes, 16) > 7)
          throw invalid("team ID");
        break;
      case 3:
        team(bytes, 16, target);
        break;
      case 4:
      case 11:
        rules(bytes, 16);
        break;
      case 6:
        if (u8(bytes, 16) < 1 || u8(bytes, 16) > 11)
          throw invalid("player action");
        break;
      case 7:
        if ((u8(bytes, 16) & ~7) != 0)
          throw invalid("cheat flags");
        break;
      case 8:
        if (u8(bytes, 16) < 1 || u8(bytes, 16) > 6)
          throw invalid("match action");
        break;
      case 9:
        if (u8(bytes, 16) < 1 || u8(bytes, 16) > 28)
          throw invalid("sound event");
        break;
      case 10:
        if (u8(bytes, 16) > 1)
          throw invalid("sound mode");
        boolean[] seen = new boolean[29];
        for (int i = 17; i < 45; i++) {
          int track = u8(bytes, i);
          if (track < 1 || track > 28 || seen[track])
            throw invalid("sound mapping");
          seen[track] = true;
        }
        break;
      default:
        break;
    }
    return new Command(bytes);
  }
  static Map<String, Object> ack(byte[] bytes, int httpStatus, long requestId) {
    if (bytes == null || bytes.length != ACK_BYTES || !magic(bytes, 'A') || u32(bytes, 4) == 0
        || u32(bytes, 4) != requestId || u16(bytes, 8) != httpStatus || httpStatus < 100
        || httpStatus > 599 || u16(bytes, 10) > 8 || u32(bytes, 16) != crc(bytes, 16))
      throw invalid("acknowledgement");
    int code = u16(bytes, 10);
    Map<String, Object> result = values("version", 2, "queued", httpStatus == 202 && code == 0,
        "requestId", requestId, "revision", u32(bytes, 12), "status", httpStatus, "code", code);
    if (code != 0)
      result.put("error", values("code", "ACK_" + code, "message", ACK_MESSAGES[code]));
    return result;
  }
  static boolean shape(int operation, int target, int size) {
    boolean player = target >= 1 && target <= 9;
    switch (operation) {
      case 1:
        return player && size == 8;
      case 2:
        return player && size == 1;
      case 3:
        return target >= 0 && target <= 7 && size == 12;
      case 4:
        return target == 0 && size == 32;
      case 5:
        return target == 0 && size == 4;
      case 6:
        return player && size == 3;
      case 7:
        return player && size == 1;
      case 8:
        return target == 0 && size == 3;
      case 9:
        return player && size == 1;
      case 10:
        return player && size == 29;
      case 11:
        return target == 0 && size == 32;
      case 12:
        return target == 0 && size == 0;
      default:
        return false;
    }
  }
  static String name(byte[] bytes, int at) {
    int end = -1;
    for (int i = 0; i < 8; i++) {
      int c = u8(bytes, at + i);
      if (c == 0) {
        if (i == 0)
          throw invalid("name");
        if (end < 0)
          end = i;
      } else if (end >= 0
          || !(c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == ' ' || c == '-' || c == '_'))
        throw invalid("name");
    }
    if (end < 0)
      throw invalid("name length");
    return new String(bytes, at, end, StandardCharsets.US_ASCII);
  }
  static Map<String, Object> team41(byte[] bytes, int at, int id) {
    if (u8(bytes, at + 11) != 0)
      throw invalid("team reserved byte");
    return values("id", id, "name", name(bytes, at), "color",
        String.format(Locale.ROOT, "#%02x%02x%02x", u8(bytes, at + 8), u8(bytes, at + 9),
            u8(bytes, at + 10)));
  }
  static Map<String, Object> rules41(byte[] bytes, int at) {
    if (u32(bytes, at) > 600000 || u32(bytes, at + 4) < 100 || u32(bytes, at + 4) > 60000
        || u16(bytes, at + 8) < 80 || u16(bytes, at + 8) > 5000 || u8(bytes, at + 10) < 1
        || u8(bytes, at + 10) > 99 || u8(bytes, at + 11) < 1 || u8(bytes, at + 11) > 9
        || (u8(bytes, at + 15) & ~3) != 0)
      throw invalid("rules");
    for (int i = 24; i < 32; i++)
      if (u8(bytes, at + i) != 0)
        throw invalid("rules reserved bytes");
    return values("respawnMs", u32(bytes, at), "reloadMs", u32(bytes, at + 4), "fireIntervalMs",
        u16(bytes, at + 8), "ammoMax", u8(bytes, at + 10), "healthMax", u8(bytes, at + 11),
        "respawns", u8(bytes, at + 12), "returns", u8(bytes, at + 13), "minutes",
        u8(bytes, at + 14), "lights", (u8(bytes, at + 15) & 1) != 0, "friendlyFire",
        (u8(bytes, at + 15) & 2) != 0, "hitFront", (int) (short) u16(bytes, at + 16), "hitBack",
        (int) (short) u16(bytes, at + 18), "killFront", (int) (short) u16(bytes, at + 20),
        "killBack", (int) (short) u16(bytes, at + 22));
  }
  static Map<String, Object> team(byte[] bytes, int at, int id) {
    if ((u8(bytes, at + 11) & ~1) != 0)
      throw invalid("team flags");
    return values("id", id, "name", name(bytes, at), "color",
        String.format(
            Locale.ROOT, "#%02x%02x%02x", u8(bytes, at + 8), u8(bytes, at + 9), u8(bytes, at + 10)),
        "lightsOff", (u8(bytes, at + 11) & 1) != 0);
  }
  static Map<String, Object> rules(byte[] bytes, int at) {
    int mode = u8(bytes, at + 11), lives = u8(bytes, at + 12), minutes = u8(bytes, at + 14);
    if (u32(bytes, at) > 600000 || u32(bytes, at + 4) < 100 || u32(bytes, at + 4) > 60000
        || u16(bytes, at + 8) < 120 || u16(bytes, at + 8) > 5000 || u8(bytes, at + 10) < 1
        || u8(bytes, at + 10) > 99 || mode > 1 || (mode == 0 && minutes == 0)
        || (mode == 1 && lives == 0) || (u8(bytes, at + 13) & ~63) != 0 || u8(bytes, at + 15) != 0)
      throw invalid("rules");
    for (int i = 24; i < 32; i++)
      if (u8(bytes, at + i) != 0)
        throw invalid("rules reserved bytes");
    return values("mode", mode == 0 ? "score" : "lives", "respawnMs", u32(bytes, at), "reloadMs",
        u32(bytes, at + 4), "fireIntervalMs", u16(bytes, at + 8), "ammoMax", u8(bytes, at + 10),
        "lives", lives, "minutes", minutes, "lights", (u8(bytes, at + 13) & 1) != 0, "friendlyFire",
        (u8(bytes, at + 13) & 2) != 0, "ammoUnlimited", (u8(bytes, at + 13) & 4) != 0, "holdToFire",
        (u8(bytes, at + 13) & 8) != 0, "disableShootingSound", (u8(bytes, at + 13) & 16) != 0,
        "disableKillConfirmationSound", (u8(bytes, at + 13) & 32) != 0, "killFront",
        (int) (short) u16(bytes, at + 16), "killBack", (int) (short) u16(bytes, at + 18),
        "deathFront", (int) (short) u16(bytes, at + 20), "deathBack",
        (int) (short) u16(bytes, at + 22));
  }
  static long crc(byte[] bytes, int size) {
    CRC32 crc = new CRC32();
    crc.update(bytes, 0, size);
    return crc.getValue();
  }
  static int u8(byte[] bytes, int at) {
    return bytes[at] & 255;
  }
  static int u16(byte[] bytes, int at) {
    return u8(bytes, at) | u8(bytes, at + 1) << 8;
  }
  static long u32(byte[] bytes, int at) {
    return u16(bytes, at) | ((long) u16(bytes, at + 2) << 16);
  }
  private static boolean magic(byte[] bytes, char kind) {
    return bytes[0] == 'L' && bytes[1] == 'G' && bytes[2] == kind && bytes[3] == 2;
  }
  private static IllegalArgumentException invalid(String field) {
    return new IllegalArgumentException("Invalid 4.2 " + field);
  }
  private static Map<String, Object> values(Object... entries) {
    Map<String, Object> result = new LinkedHashMap<>();
    for (int i = 0; i < entries.length; i += 2) result.put((String) entries[i], entries[i + 1]);
    return result;
  }
}
