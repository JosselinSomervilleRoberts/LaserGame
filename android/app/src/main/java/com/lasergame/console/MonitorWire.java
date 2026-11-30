package com.lasergame.console;

import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** Bounded, hardware-independent decoder for compact monitor v1/v2 frames. */
final class MonitorWire {
  static final String MIME = "application/vnd.lasergame.monitor";
  static final int HEADER = 136, DEVICE = 56, DEVICE_V2 = 76, PROFILE = 212, EVENT = 21,
                   MAX_DEVICES = 40, MAX_BYTES = 4062;
  static boolean validJsonPages(int pages) {
    return pages >= 1 && pages <= (MAX_DEVICES + 7) / 8;
  }

  static Map<String, Object> decode(byte[] bytes) {
    if (bytes == null || bytes.length < HEADER || bytes.length > MAX_BYTES)
      throw invalid("length");
    Frame f = new Frame(bytes);
    if (f.u8(0) != 'L' || f.u8(1) != 'G' || f.u8(2) != 'M' || (f.u8(3) != 1 && f.u8(3) != 2))
      throw invalid("magic/version");
    boolean modern = f.u8(3) == 2;
    int recordSize = modern ? DEVICE_V2 : DEVICE, profileSize = modern ? PROFILE : 0;
    int devices = f.u8(6), events = f.u8(7), relayErrorLength = f.u8(124),
        cacheErrorLength = f.u8(125);
    if (devices > MAX_DEVICES || events > 20 || relayErrorLength > 127 || cacheErrorLength > 127
        || f.u16(4) != bytes.length
        || HEADER + devices * recordSize + events * EVENT + relayErrorLength + cacheErrorLength
                + profileSize
            != bytes.length)
      throw invalid("length/count");
    int host = f.u8(8), main = f.u8(9), channel = f.u8(10), flags = f.u16(12);
    if (!ApiPolicy.hostId(host) || !ApiPolicy.hostId(main) || channel < 1 || channel > 13
        || f.u8(11) != 5 || f.u16(14) < (modern ? 401 : 400) || f.u32(16) == 0 || (flags & ~15) != 0
        || f.u8(95) != 0 || f.u16(126) != profileSize
        || (modern ? f.u16(134) > 255 : f.u16(134) != 0) || (f.u8(116) & ~3) != 0 || f.u8(94) > 5
        || f.u8(23) > 3 || f.u32(100) > f.u32(104) || f.u32(108) > f.u32(112))
      throw invalid("header");
    long flashToken = f.u32(24), relayToken = f.u32(96), updateToken = f.u32(120);
    if (flashToken > 0xffffffL || relayToken > 0xffffffL || updateToken > 0xffffffL)
      throw invalid("token");
    int updateKind = f.u8(117), updateId = f.u8(118), updateState = f.u8(119);
    if (updateToken == 0 ? (updateKind != 0 || updateId != 0 || updateState != 0)
                         : (!identity(updateKind, updateId) || updateState < 1 || updateState > 5))
      throw invalid("maintenance");

    Map<String, Object> result = map();
    result.put("apiVersion", 1);
    result.put("firmware", f.u16(14) / 100 + "." + f.u16(14) % 100);
    result.put("compactMonitor", true);
    result.put("demo", false);
    result.put("protocol", 5);
    result.put("hostPlayer", host);
    result.put("mainPlayer", main);
    result.put("mainTerm", f.u32(16));
    result.put("mainReady", bit(flags, 0));
    result.put("httpEnabled", bit(flags, 2));
    result.put("channel", channel);
    result.put("authMode", "wifi");
    result.put("usbApiVersion", 1);
    result.put("page", 0);
    result.put("pages", 1);
    result.put("lastFlashToken", flashToken);
    result.put("match", f.u16(20));
    if (modern) {
      result.put("controlVersion", 1);
      result.put("clockEpoch", f.u16(134));
    }
    result.put("radioIdentity",
        values("transportRole", f.u8(23), "station", f.mac(128).toUpperCase(Locale.ROOT), "ap",
            f.mac(88).toUpperCase(Locale.ROOT)));
    result.put("home", values("connected", bit(flags, 1), "ip", f.ip(80)));
    result.put("ap", values("ip", f.ip(84), "dhcp", bit(flags, 3), "clients", f.u8(22)));
    String[] counters = {"uptime", "heap", "rx", "queued", "delivered", "sendErrors",
        "deliveryErrors", "malformed", "overflow", "serviceGap", "registryDrops", "httpRequests",
        "httpReplies"};
    for (int i = 0; i < counters.length; i++) result.put(counters[i], f.u32(28 + i * 4));
    int stringsAt = HEADER + devices * recordSize + events * EVENT;
    result.put("relay",
        values("token", relayToken, "state", f.u8(94), "sent", f.u32(100), "bytes", f.u32(104),
            "error", f.text(stringsAt, relayErrorLength)));
    result.put("cache",
        values("received", f.u32(108), "total", f.u32(112), "receiving", bit(f.u8(116), 0),
            "initializing", bit(f.u8(116), 1), "error",
            f.text(stringsAt + relayErrorLength, cacheErrorLength)));
    if (updateToken == 0)
      result.put("update", null);
    else {
      String kind = updateKind == 1 ? "gun" : "target";
      result.put("update",
          values("token", updateToken, "kind", kind, "id", updateId, "state",
              new String[] {"", "queued", "accepted", "busy", "disabled", "timeout"}[updateState],
              "ap", "lasergame-" + kind + "-" + updateId));
    }
    List<Object> reports = new ArrayList<>(devices);
    Set<String> identities = new HashSet<>();
    Map<String, Object> arena =
        modern ? profile(f, stringsAt + relayErrorLength + cacheErrorLength) : null;
    if (modern)
      result.put("arena", arena);
    for (int i = 0; i < devices; i++) {
      int at = HEADER + i * recordSize;
      Map<String, Object> report = device(f, at, modern);
      if (modern)
        details(f, at, report, arena);
      if (!identities.add((String) report.get("mac")))
        throw invalid("duplicate device");
      reports.add(report);
    }
    result.put("devices", reports);
    List<Object> trace = new ArrayList<>(events);
    for (int i = 0; i < events; i++) {
      int at = HEADER + devices * recordSize + i * EVENT;
      trace.add(values("from", f.mac(at), "id", f.u8(at + 6), "match", f.u16(at + 7), "at",
          f.u32(at + 9), "value", f.u32(at + 13), "term", f.u32(at + 17)));
    }
    result.put("events", trace);
    return result;
  }

  private static Map<String, Object> device(Frame f, int at, boolean modern) {
    int kind = f.u8(at), id = f.u8(at + 1), flags = f.u16(at + 4);
    if (!identity(kind, id) || f.u8(at + 3) != 0 || f.u8(at + 11) != 0 || (flags & 0x8000) != 0
        || (bit(flags, 1) && !bit(flags, 14)) || (bit(flags, 6) && !bit(flags, 5))
        || (bit(flags, 9) && !bit(flags, 8)))
      throw invalid("device flags/identity");
    long status = f.u32(at + 16), age = f.u32(at + 12);
    boolean gun = kind == 1, known = bit(flags, 14), fresh = bit(flags, 1);
    if (known
        && (gun ? ((status >>> 16) & 255) > (modern ? 99 : 50)
                : (status & 0xff00f000L) != 0 || (status & 255) % 32 != 0
                    || ((status >>> 16) & 255) > 9))
      throw invalid("telemetry");
    String type = gun ? "gun" : "target";
    Map<String, Object> result = values("mac", canonicalMac(kind, id), "kind", type, "id", id,
        "online", bit(flags, 0), "age", known ? age / 1000.0 : null, "hue", status & 255,
        "protocol", f.u8(at + 2), "match", f.u16(at + 8), "statusFresh", fresh, "updateReady",
        bit(flags, 11), "sharedUpdateReady", bit(flags, 12), "controlReady", bit(flags, 10),
        "firmwareCode", f.u16(at + 6), "uptime", bit(flags, 4) ? f.u32(at + 20) : null, "rx",
        bit(flags, 2) ? f.u32(at + 24) : null, "drops", bit(flags, 2) ? f.u32(at + 28) : null,
        "heap", bit(flags, 3) ? f.u32(at + 32) : null, "gap",
        bit(flags, 3) ? f.u32(at + 36) : null);
    if (gun) {
      result.put("team", (status >>> 13) & 7);
      result.put("remainingMs", bit(flags, 7) ? f.u32(at + 40) : null);
      if (bit(flags, 8)) {
        long rules = f.u32(at + 52);
        result.put("usedBaseReturns", bit(flags, 9) ? f.u8(at + 10) : null);
        result.put("friendlyFire", bit(flags, 13));
        result.put("rules",
            values("respawns", rules & 255, "returns", (rules >>> 8) & 255, "respawn",
                (rules >>> 16) & 255, "minutes", rules >>> 24));
      }
      result.put("front", fresh && bit(status, 8) ? 1 : 0);
      result.put("back", fresh && bit(status, 9) ? 1 : 0);
      result.put("playing", fresh && bit(status, 10) ? 1 : 0);
      result.put("alive", fresh && bit(status, 11) ? 1 : 0);
      result.put("lights", bit(status, 12) ? 1 : 0);
      result.put("ammo", fresh ? (status >>> 16) & 255 : null);
      result.put("respawns", fresh ? status >>> 24 : null);
      result.put("score", bit(flags, 5) ? f.i32(at + 44) : null);
      result.put("kills", bit(flags, 5) ? f.u16(at + 48) : null);
      result.put("deaths", bit(flags, 5) ? f.u16(at + 50) : null);
      result.put("scoreFresh", bit(flags, 6));
    } else {
      result.put("position", known ? (bit(status, 9) ? "Back" : "Front") : null);
      result.put("gun", known ? (status >>> 16) & 255 : null);
      result.put("paired", known ? (bit(status, 10) ? 1 : 0) : null);
      result.put("finalized", known ? bit(status, 11) : null);
      result.put("linked", fresh && bit(status, 8) ? 1 : 0);
    }
    return result;
  }

  private static Map<String, Object> profile(Frame f, int at) {
    List<Object> names = new ArrayList<>(9), teams = new ArrayList<>(8);
    for (int i = 0; i < 9; i++) names.add(ControlWire.name(f.bytes, at + i * 8));
    for (int i = 0; i < 8; i++) teams.add(ControlWire.team(f.bytes, at + 72 + i * 12, i));
    long namesRevision = f.u32(at + 200), teamsRevision = f.u32(at + 204),
         rulesRevision = f.u32(at + 208);
    if (namesRevision == 0 || teamsRevision == 0 || rulesRevision == 0)
      throw invalid("profile revisions");
    return values("names", names, "teams", teams, "rules", ControlWire.rules(f.bytes, at + 168),
        "revisions",
        values("names", namesRevision, "teams", teamsRevision, "rules", rulesRevision));
  }
  @SuppressWarnings("unchecked")
  private static void details(
      Frame f, int at, Map<String, Object> report, Map<String, Object> arena) {
    int flags = f.u8(at + 58);
    boolean known = (flags & 8) != 0, fresh = (flags & 1) != 0;
    if ((flags & ~31) != 0 || fresh && !known
        || known && (f.u8(at + 56) > 9 || f.u8(at + 57) < 1 || f.u8(at + 57) > 99))
      throw invalid("action details");
    report.put("actionKnown", known);
    report.put("actionFresh", fresh);
    report.put("health", fresh ? f.u8(at + 56) : null);
    report.put("ammoMax", fresh ? f.u8(at + 57) : null);
    report.put("actionMs", fresh ? f.u32(at + 60) : null);
    report.put("reloading", fresh && (flags & 2) != 0);
    report.put("teamConfirmed", known ? (flags & 4) != 0 : null);
    report.put("hasSavedKit", known ? (flags & 16) != 0 : null);
    report.put("clockEpoch", f.u8(at + 59));
    report.put("setupRevs",
        values("names", f.u32(at + 64), "teams", f.u32(at + 68), "rules", f.u32(at + 72)));
    if ("gun".equals(report.get("kind"))) {
      int id = (Integer) report.get("id"), team = ((Number) report.get("team")).intValue();
      Map<String, Object> entry = (Map<String, Object>) ((List<?>) arena.get("teams")).get(team);
      report.put("name", ((List<?>) arena.get("names")).get(id - 1));
      report.put("teamName", entry.get("name"));
      report.put("color", entry.get("color"));
    }
  }

  private static boolean identity(int kind, int id) {
    return id >= 1 && id <= (kind == 1 ? 9 : kind == 2 ? 254 : 0);
  }
  private static String canonicalMac(int kind, int id) {
    return String.format(Locale.ROOT, "32:32:32:32:%02x:%02x", kind == 1 ? 0x32 : 0x50, id);
  }
  private static boolean bit(long value, int index) {
    return (value & (1L << index)) != 0;
  }
  private static IllegalArgumentException invalid(String field) {
    return new IllegalArgumentException("Invalid compact monitor " + field);
  }
  private static Map<String, Object> map() {
    return new LinkedHashMap<>();
  }
  private static Map<String, Object> values(Object... entries) {
    Map<String, Object> result = map();
    for (int i = 0; i < entries.length; i += 2) result.put((String) entries[i], entries[i + 1]);
    return result;
  }
  private static final class Frame {
    final byte[] bytes;
    Frame(byte[] bytes) {
      this.bytes = bytes;
    }
    int u8(int at) {
      return bytes[at] & 255;
    }
    int u16(int at) {
      return u8(at) | u8(at + 1) << 8;
    }
    long u32(int at) {
      return u16(at) | ((long) u16(at + 2) << 16);
    }
    int i32(int at) {
      return (int) u32(at);
    }
    String mac(int at) {
      return String.format(Locale.ROOT, "%02x:%02x:%02x:%02x:%02x:%02x", u8(at), u8(at + 1),
          u8(at + 2), u8(at + 3), u8(at + 4), u8(at + 5));
    }
    String ip(int at) {
      return u8(at) + "." + u8(at + 1) + "." + u8(at + 2) + "." + u8(at + 3);
    }
    String text(int at, int count) {
      try {
        return StandardCharsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(bytes, at, count))
            .toString();
      } catch (CharacterCodingException error) {
        throw invalid("UTF-8");
      }
    }
  }
}
