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

/** Bounded versioned decoder. Legacy team zero remains SOLO, independently of catalogue colours. */
final class MonitorWire {
  static final String MIME = "application/vnd.lasergame.monitor";
  static final int HEADER = 136, DEVICE = 56, DEVICE_V2 = 76, PROFILE = 212, EVENT = 21,
                   HEADER_V3 = 164, HEADER_V4 = 168, DEVICE_V3 = 96, PROFILE_V3 = 248,
                   MAX_DEVICES = 48, MAX_BYTES = 5910;
  static boolean validJsonPages(int pages) {
    return pages >= 1 && pages <= (MAX_DEVICES + 7) / 8;
  }

  // Only the live response from a ready serving Main can prove finalization.
  // The packed decoder and stored results remain independent of HTTP headers.
  static Map<String, Object> withResultPending(Map<String, Object> decoded, String header) {
    Map<String, Object> result = new LinkedHashMap<>(decoded);
    result.remove("resultPending");
    Object host = decoded.get("hostPlayer"), main = decoded.get("mainPlayer");
    if (("0".equals(header) || "1".equals(header)) && host instanceof Integer
        && main instanceof Integer && host.equals(main)
        && Boolean.TRUE.equals(decoded.get("mainReady")))
      result.put("resultPending", "1".equals(header));
    return result;
  }

  static Map<String, Object> decode(byte[] bytes) {
    if (bytes == null || bytes.length < HEADER || bytes.length > MAX_BYTES)
      throw invalid("length");
    Frame f = new Frame(bytes);
    if (f.u8(0) != 'L' || f.u8(1) != 'G' || f.u8(2) != 'M' || f.u8(3) < 1 || f.u8(3) > 5)
      throw invalid("magic/version");
    int version = f.u8(3);
    boolean modern = version >= 2, latest = version >= 3, current = version >= 4, expanded=version==5;
    int players=expanded?15:9;
    int headerSize = current ? HEADER_V4
        : latest             ? HEADER_V3
                             : HEADER,
        recordSize = latest ? DEVICE_V3
        : modern            ? DEVICE_V2
                            : DEVICE;
    int profileSize = expanded ? 392 : latest ? PROFILE_V3 : modern ? PROFILE : 0;
    if (bytes.length < headerSize
        || latest && f.u32(bytes.length - 4) != ControlWire.crc(bytes, bytes.length - 4))
      throw invalid("header/CRC");
    int homeLength = latest ? f.u8(149) : 0, apLength = latest ? f.u8(150) : 0;
    int devices = f.u8(6), events = f.u8(7), relayErrorLength = f.u8(124),
        cacheErrorLength = f.u8(125);
    if (devices > (expanded?MAX_DEVICES:40) || events > 20 || relayErrorLength > 127 || cacheErrorLength > 127
        || f.u16(4) != bytes.length || homeLength > 32 || apLength > 32
        || headerSize + devices * recordSize + events * EVENT + relayErrorLength + cacheErrorLength
                + homeLength + apLength + profileSize + (latest ? 4 : 0)
            != bytes.length)
      throw invalid("length/count");
    int host = f.u8(8), main = f.u8(9), channel = f.u8(10), flags = f.u16(12);
    if (host<1||host>players||main<1||main>players || channel < 1 || channel > 13
        || f.u8(11) != 5
        || f.u16(14) < (expanded ? 408 : current ? 403
                   : latest     ? 402
                   : modern     ? 401
                                : 400)
        || f.u32(16) == 0 || (flags & ~15) != 0 || f.u8(95) != 0 || f.u16(126) != profileSize
        || (modern ? f.u16(134) > 255 : f.u16(134) != 0) || (f.u8(116) & ~3) != 0 || f.u8(94) > 5
        || f.u8(23) > 3 || f.u32(100) > f.u32(104) || f.u32(108) > f.u32(112))
      throw invalid("header");
    long flashToken = f.u32(24), relayToken = f.u32(96), updateToken = f.u32(120);
    if (flashToken > 0xffffffL || relayToken > 0xffffffL || updateToken > 0xffffffL)
      throw invalid("token");
    int updateKind = f.u8(117), updateId = f.u8(118), updateState = f.u8(119);
    if (updateToken == 0 ? (updateKind != 0 || updateId != 0 || updateState != 0)
                         : (!identity(updateKind, updateId,players) || updateState < 1 || updateState > 5))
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
    result.put("setup",
        values("known", false, "busy", null, "failed", null, "errorCode", null, "mask", null,
            "requestId", null));
    if (!latest)
      result.put("meta", values("teamPolicy", "zero-is-solo"));
    if (modern) {
      result.put("controlVersion", expanded ? 4 : current ? 3 : latest ? 2 : 1);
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
    int stringsAt = headerSize + devices * recordSize + events * EVENT;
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
    int ssidAt = stringsAt + relayErrorLength + cacheErrorLength;
    Map<String, Object> arena = modern ? profile(f, ssidAt + homeLength + apLength, latest) : null;
    if (modern)
      result.put("arena", arena);
    if (latest)
      descriptor(f, result, arena, ssidAt, homeLength, apLength, current);
    for (int i = 0; i < devices; i++) {
      int at = headerSize + i * recordSize;
      Map<String, Object> report = device(f, at, modern, latest);
      if (modern)
        details(f, at, report, arena, latest);
      if (latest)
        latestDetails(f, at, report, result);
      if (!identities.add((String) report.get("mac")))
        throw invalid("duplicate device");
      reports.add(report);
    }
    result.put("devices", reports);
    if(reports.stream().anyMatch(value->{
      @SuppressWarnings("unchecked") Map<String,Object> device=(Map<String,Object>)value;
      return "gun".equals(device.get("kind"))&&device.get("id").equals(result.get("mainPlayer"))
          &&Boolean.TRUE.equals(device.get("online"))&&Boolean.TRUE.equals(device.get("statusFresh"))
          &&Boolean.TRUE.equals(device.get("kitControls49"));
    }))result.put("kitControls49",true);
    if(expanded&&f.u16(14)>=410){Object power=null;for(Object value:reports){
      @SuppressWarnings("unchecked") Map<String,Object> device=(Map<String,Object>)value;
      if("gun".equals(device.get("kind"))&&device.get("id").equals(result.get("mainPlayer"))){power=device.get("lowPower");break;}
    }result.put("lowPower",power);}
    if(expanded&&f.u16(14)>=411){Object testing=null;for(Object value:reports){
      @SuppressWarnings("unchecked") Map<String,Object> device=(Map<String,Object>)value;
      if("gun".equals(device.get("kind"))&&device.get("id").equals(result.get("mainPlayer"))){testing=device.get("testMode");break;}
    }result.put("testMode",testing);}
    if (latest)
      validateSiblings(reports);
    List<Object> trace = new ArrayList<>(events);
    for (int i = 0; i < events; i++) {
      int at = headerSize + devices * recordSize + i * EVENT;
      trace.add(values("from", f.mac(at), "id", f.u8(at + 6), "match", f.u16(at + 7), "at",
          f.u32(at + 9), "value", f.u32(at + 13), "term", f.u32(at + 17)));
    }
    result.put("events", trace);
    return result;
  }

  private static Map<String, Object> device(Frame f, int at, boolean modern, boolean latest) {
    boolean expanded=f.u8(3)==5,powerAware=expanded&&f.u16(14)>=410,toolsAware=expanded&&f.u16(14)>=411;int players=expanded?15:9;
    int kind = f.u8(at), id = f.u8(at + 1), flags = f.u16(at + 4);
    if (!identity(kind, id,players) || (expanded?f.u8(at+3)>(toolsAware?31:powerAware?7:1):f.u8(at + 3) != 0) || f.u8(at + 11) != 0
        || !latest && (flags & 0x8000) != 0 || (bit(flags, 1) && !bit(flags, 14))
        || (bit(flags, 6) && !bit(flags, 5)) || (bit(flags, 9) && !bit(flags, 8)))
      throw invalid("device flags/identity");
    long status = f.u32(at + 16), age = f.u32(at + 12);
    boolean gun = kind == 1, known = bit(flags, 14), fresh = bit(flags, 1);
    if (known
        && (gun ? ((status >>> (expanded?17:16)) & (expanded?127:255)) > (modern ? 99 : 50)
                : (toolsAware?(!bit(status,15)?(status>>>24)!=0:(status>>>24)%16!=0)||(bit(status,14)&&!bit(status,13)):(status & (powerAware?0xff00e000L:0xff00f000L)) != 0) || (status & 255) % (expanded?16:32) != 0
                    || ((status >>> 16) & 255) > players))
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
    if(expanded&&(f.u8(at+3)&1)!=0)result.put("kitControls49",true);
    if(powerAware)result.put("lowPower",f.u16(at+6)>=410&&bit(flags,0)&&fresh&&(f.u8(at+3)&4)!=0?(f.u8(at+3)&2)!=0:null);
    if(toolsAware)result.put("testMode",f.u16(at+6)>=411&&bit(flags,0)&&fresh&&(f.u8(at+3)&16)!=0?(f.u8(at+3)&8)!=0:null);
    if (gun) {
      result.put("team", latest && !known ? null : (status >>> 13) & (expanded?15:7));
      result.put("remainingMs", bit(flags, 7) ? f.u32(at + 40) : null);
      if (!latest && bit(flags, 8)) {
        long rules = f.u32(at + 52);
        result.put("usedBaseReturns", bit(flags, 9) ? f.u8(at + 10) : null);
        result.put("friendlyFire", bit(flags, 13));
        result.put("rules",
            values("respawns", rules & 255, "returns", (rules >>> 8) & 255, "respawn",
                (rules >>> 16) & 255, "minutes", rules >>> 24));
      }
      result.put("front", fresh && bit(status, 8) ? 1 : 0);
      result.put("back", fresh && bit(status, 9) ? 1 : 0);
      result.put("playing", latest && !fresh ? null : fresh && bit(status, 10) ? 1 : 0);
      result.put("alive", latest && !fresh ? null : fresh && bit(status, 11) ? 1 : 0);
      result.put("lights", bit(status, 12) ? 1 : 0);
      result.put("ammo", fresh ? (status >>> (expanded?17:16)) & (expanded?127:255) : null);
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
      if(toolsAware){result.put("idleHue",f.u16(at+6)>=411&&bit(flags,0)&&fresh&&bit(status,15)?status>>>24:null);result.put("testDark",Boolean.TRUE.equals(result.get("testMode"))&&fresh?bit(status,14):null);}
    }
    return result;
  }

  private static Map<String, Object> profile(Frame f, int at, boolean latest) {
    boolean expanded=f.u8(3)==5;int players=expanded?15:9,teamCount=expanded?16:8,rulesAt=players*8+teamCount*12;
    List<Object> names = new ArrayList<>(players), teams = new ArrayList<>(teamCount);
    for (int i = 0; i < players; i++) names.add(ControlWire.name(f.bytes, at + i * 8));
    for (int i = 0; i < teamCount; i++)
      teams.add(latest ? ControlWire.team(f.bytes, at + players*8 + i * 12, i)
                       : ControlWire.team41(f.bytes, at + 72 + i * 12, i));
    int revisionsAt = latest ? at + rulesAt+64 : at + 200;
    long namesRevision = f.u32(revisionsAt), teamsRevision = f.u32(revisionsAt + 4),
         rulesRevision = f.u32(revisionsAt + 8);
    if (namesRevision == 0 || teamsRevision == 0 || rulesRevision == 0
        || latest && f.u32(revisionsAt + 12) == 0)
      throw invalid("profile revisions");
    Map<String, Object> result =
        values("names", names, "teams", teams, "teamPolicy", "zero-is-solo", "rules",
            latest ? ControlWire.rules(f.bytes, at + rulesAt) : ControlWire.rules41(f.bytes, at + 168),
            "revisions",
            values("names", namesRevision, "teams", teamsRevision, "rules", rulesRevision));
    if (latest) {
      result.put("defaults", ControlWire.rules(f.bytes, at + rulesAt+32));
      @SuppressWarnings("unchecked")
      Map<String, Object> revisions = (Map<String, Object>) result.get("revisions");
      revisions.put("defaults", f.u32(revisionsAt + 12));
    }
    return result;
  }
  @SuppressWarnings("unchecked")
  private static void descriptor(Frame f, Map<String, Object> result, Map<String, Object> arena,
      int at, int homeLength, int apLength, boolean current) {
    boolean expanded=f.u8(3)==5;int players=expanded?15:9,maskLimit=expanded?32767:511;
    int flags = f.u16(140), descriptor = f.u8(143), mask = f.u16(160);
    long revision = f.u32(136), low = f.u32(152), high = f.u32(156);
    boolean known = (descriptor & 1) != 0, adminKnown = (flags & 2) != 0;
    if ((flags & ~3) != 0 || (descriptor & ~3) != 0 || (descriptor & 2) != 0 && !known
        || f.u8(142) > 1 || f.u8(148) != (expanded ? 4 : current ? 3 : 2)
        || !current && (f.u8(151) != 0 || f.u16(162) != 0)
        || mask > maskLimit || revision > 0xffffff || adminKnown && revision == 0
        || !known && (low != 0 || high != 0 || mask != 0)
        || known && (high >>> 24 < 1 || high >>> 24 > players || (low & 0xffffff) == 0
            || (((high & 0xffffff) << 8) | (low >>> 24)) == 0 || mask == 0)
        || !((Boolean)((Map<?,?>) result.get("home")).get("connected")) && homeLength != 0)
      throw invalid("descriptor/administration");
    Map<String, Object> revisions = (Map<String, Object>) arena.get("revisions");
    if (f.u32(144) == 0 || f.u32(144) != ((Number) revisions.get("rules")).longValue())
      throw invalid("rules revision");
    int policy = current ? f.u8(151) : 0;
    if (!known && (policy & 2) != 0)
      throw invalid("unknown descriptor policy");
    if (current) {
      boolean setupKnown = (policy & 4) != 0, busy = (policy & 8) != 0, failed = (policy & 16) != 0;
      int error = policy >>> 5, pending = f.u16(162);
      long requestId = f.u32(164);
      if (pending > maskLimit || error > 6 || busy && failed
          || !setupKnown && ((policy & 248) != 0 || pending != 0 || requestId != 0)
          || setupKnown
              && (busy         ? error != 0 || pending == 0 || requestId == 0
                      : failed ? error == 0 || pending == 0 || requestId == 0
                               : error != 0 || pending != 0))
        throw invalid("setup state");
      result.put("setup",
          values("known", setupKnown, "busy", setupKnown ? busy : null, "failed",
              setupKnown ? failed : null, "errorCode", setupKnown ? error : null, "mask",
              setupKnown ? pending : null, "requestId", setupKnown ? requestId : null));
    }
    arena.put("teamPolicy", (policy & 1) != 0 ? "all-teams" : "zero-is-solo");
    result.put("meta",
        values("descriptorKnown", known, "gameId",
            known ? String.format(Locale.ROOT, "%08x%08x", high, low) : null, "gameEnded",
            known ? (descriptor & 2) != 0 : null, "participantMask", known ? mask : null, "mode",
            known ? f.u8(142) == 0 ? "score" : "lives" : null, "rulesRevision", f.u32(144),
            "teamPolicy",
            current && !known       ? null
                : (policy & 2) != 0 ? "all-teams"
                                    : "zero-is-solo"));
    result.put("globalAdmin",
        values("known", adminKnown, "revision", adminKnown ? revision : null, "paused",
            adminKnown ? (flags & 1) != 0 : null));
    ((Map<String, Object>) result.get("home"))
        .put("ssid", homeLength == 0 ? null : f.text(at, homeLength));
    ((Map<String, Object>) result.get("ap"))
        .put("ssid", apLength == 0 ? null : f.text(at + homeLength, apLength));
  }
  @SuppressWarnings("unchecked")
  private static void details(
      Frame f, int at, Map<String, Object> report, Map<String, Object> arena, boolean latest) {
    int flags = f.u8(at + 58);
    boolean known = (flags & 8) != 0, fresh = (flags & 1) != 0;
    if (!latest && (flags & ~31) != 0 || fresh && !known || latest && f.u8(at + 56) != 0
        || known && (!latest && f.u8(at + 56) > 9 || f.u8(at + 57) < 1 || f.u8(at + 57) > 99))
      throw invalid("action details");
    report.put("actionKnown", known);
    report.put("actionFresh", fresh);
    if (!latest)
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
      int id = (Integer) report.get("id");
      Map<String, Object> entry = report.get("team") == null
          ? null
          : (Map<String, Object>) ((List<?>) arena.get("teams"))
                .get(((Number) report.get("team")).intValue());
      report.put("name", ((List<?>) arena.get("names")).get(id - 1));
      report.put("teamName", entry == null ? null : entry.get("name"));
      report.put("color", entry == null ? null : entry.get("color"));
    }
  }
  @SuppressWarnings("unchecked")
  private static void latestDetails(
      Frame f, int at, Map<String, Object> report, Map<String, Object> result) {
    int flags = f.u8(at + 58), metadata = f.u16(at + 4), id = (Integer) report.get("id");
    boolean known = (flags & 8) != 0, factoryKnown = (metadata & 0x8000) != 0,
            gun = "gun".equals(report.get("kind"));
    if ((f.u8(at + 10) & ~7) != 0 || f.u32(at + 80) > 0xffffff)
      throw invalid("local administration");
    report.put("cheats", known ? f.u8(at + 10) : null);
    report.put("disabled", known ? (flags & 32) != 0 : null);
    report.put("paused", known ? (flags & 64) != 0 : null);
    report.put("enabled", known ? (flags & 32) == 0 : null);
    report.put("adminRevision", known ? f.u32(at + 80) : null);
    report.put("shotsKnown", (flags & 128) != 0);
    report.put("shots", (flags & 128) != 0 ? f.u32(at + 84) : null);
    ((Map<String, Object>) report.get("setupRevs")).put("defaults", f.u32(at + 76));
    boolean zero = true;
    for (int i = 88; i < 96; i++)
      if (f.u8(at + i) != 0)
        zero = false;
    if (!factoryKnown && !zero
        || factoryKnown
            && ((f.u8(at + 88) & 1) != 0 || f.u32(at + 88) == 0 && f.u16(at + 92) == 0
                || gun && (f.u8(at + 94) != 0 || f.u8(at + 95) != 0)
                || !gun
                    && (f.u8(at + 94) < 1 || f.u8(at + 94) > 254 || f.u8(at + 94) == id
                        || f.u8(at + 95) < 1 || f.u8(at + 95) > 2)))
      throw invalid("factory/sibling metadata");
    report.put("factoryMac", factoryKnown ? f.mac(at + 88).toUpperCase(Locale.ROOT) : null);
    report.put("sibling", factoryKnown && !gun ? f.u8(at + 94) : null);
    if (!gun && factoryKnown)
      report.put("position", f.u8(at + 95) == 1 ? "Front" : "Back");
    if (gun) {
      Map<String, Object> meta = (Map<String, Object>) result.get("meta");
      boolean fresh = Boolean.TRUE.equals(report.get("statusFresh")),
              same = Boolean.TRUE.equals(meta.get("descriptorKnown"))
          && report.get("match").equals(result.get("match"));
      boolean livesMode = "lives".equals(meta.get("mode"));
      int budget = (int) (f.u32(at + 16) >>> 24);
      int lives = budget + ((f.u32(at + 16) & (1 << 11)) != 0 ? 1 : 0);
      if (same && fresh && livesMode && lives > 255)
        throw invalid("remaining lives");
      report.put("lives", same && fresh && livesMode ? lives : null);
      report.put("respawns", same && fresh && !livesMode ? budget : null);
      report.put("respawnsUnlimited", same && fresh ? !livesMode && budget == 255 : null);
    }
  }
  private static void validateSiblings(List<Object> reports) {
    for (Object value : reports) {
      Map<?,?> target = (Map<?,?>) value;
      if (!"target".equals(target.get("kind")) || target.get("sibling") == null)
        continue;
      for (Object other : reports) {
        Map<?,?> sibling = (Map<?,?>) other;
        if ("target".equals(sibling.get("kind"))
            && sibling.get("id").equals(target.get("sibling")) && sibling.get("sibling") != null
            && (!target.get("id").equals(sibling.get("sibling"))
                || target.get("position").equals(sibling.get("position"))))
          throw invalid("nonreciprocal siblings");
      }
    }
  }

  private static boolean identity(int kind, int id,int players) {
    return id >= 1 && id <= (kind == 1 ? players : kind == 2 ? 254 : 0);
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
