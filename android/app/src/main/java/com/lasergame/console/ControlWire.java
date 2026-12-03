package com.lasergame.console;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.zip.CRC32;
import org.json.JSONArray;
import org.json.JSONObject;

/** Current LGC4/LGA4 controls; legacy scoped frames remain readable. */
final class ControlWire {
  static final String MIME = "application/vnd.lasergame.control",
                      ACK_MIME = "application/vnd.lasergame.ack";
  static final int MAX_BYTES = 148, ACK_BYTES = 20, HEADER_BYTES = 21;
  static final String[] ACK_MESSAGES = {"Accepted", "Invalid request",
      "Settings changed; reload before editing", "Use the current Main", "Equipment busy",
      "Configuration could not be saved", "Not confirmed before timeout", "Equipment unavailable",
      "Firmware 4.3 required"};
  static final class Proof {
    final long generation;
    final int mainId;
    final long mainTerm;
    final boolean enabled;
    Proof(long generation, boolean enabled) {
      this(generation, enabled, 0, 0);
    }
    Proof(long generation, boolean enabled, int mainId, long mainTerm) {
      this.generation = generation;
      this.mainId = mainId;
      this.mainTerm = mainTerm;
      this.enabled = enabled && ApiPolicy.hostId(mainId) && mainTerm > 0 && mainTerm <= 0xffffffffL;
    }
    static Proof snapshot(long generation, boolean enabled, Object main, Object term) {
      if (!(main instanceof Number) || !(term instanceof Number))
        return new Proof(generation, false);
      double id = ((Number) main).doubleValue(), value = ((Number) term).doubleValue();
      long integer = ((Number) term).longValue();
      if (!Double.isFinite(id) || !Double.isFinite(value) || id != Math.rint(id) || id < 1 || id > 15
          || value != integer || integer < 1 || integer > 0xffffffffL)
        return new Proof(generation, false);
      return new Proof(generation, enabled, (int) id, integer);
    }
    static Proof report(long generation, JSONObject data) {
      JSONObject arena = data.optJSONObject("arena");
      Object firmware = data.opt("firmware"), host = data.opt("hostPlayer");
      boolean ready = firmware instanceof String && Boolean.TRUE.equals(data.opt("mainReady"))
          && ApiPolicy.controlCapability(data.opt("controlVersion"), (String) firmware)
          && arena != null && "all-teams".equals(arena.opt("teamPolicy")) && integer(host, 1, 15)
          && arena.optJSONArray("names") != null && arena.optJSONArray("names").length() == 15
          && arena.optJSONArray("teams") != null && arena.optJSONArray("teams").length() == 16;
      Proof candidate = snapshot(generation, ready, data.opt("mainPlayer"), data.opt("mainTerm"));
      if (!candidate.enabled || ((Number) host).intValue() == candidate.mainId)
        return candidate;
      JSONArray devices = data.optJSONArray("devices");
      if (devices != null)
        for (int i = 0; i < devices.length(); i++) {
          JSONObject device = devices.optJSONObject(i);
          if (device != null && "gun".equals(device.opt("kind"))
              && integer(device.opt("id"), candidate.mainId, candidate.mainId)
              && Boolean.TRUE.equals(device.opt("online"))
              && Boolean.TRUE.equals(device.opt("statusFresh"))
              && integer(device.opt("protocol"), 5, 5)
              && integer(device.opt("firmwareCode"), 408, 65535))
            return candidate;
        }
      return new Proof(generation, false, candidate.mainId, candidate.mainTerm);
    }
    private static boolean integer(Object value, long minimum, long maximum) {
      if (!(value instanceof Number))
        return false;
      double real = ((Number) value).doubleValue();
      long integer = ((Number) value).longValue();
      return Double.isFinite(real) && real == integer && integer >= minimum && integer <= maximum;
    }
    boolean allows(long currentGeneration) {
      return enabled && generation == currentGeneration;
    }
    boolean matches(long currentGeneration, int main, long term) {
      return allows(currentGeneration) && mainId == main && mainTerm == term;
    }
    boolean sameAuthority(Proof other) {
      return other != null && other.enabled
          && matches(other.generation, other.mainId, other.mainTerm);
    }
  }
  static final class Command {
    final long requestId, expectedRevision, expectedMainTerm;
    final int operation, target, expectedMainId, version;
    final byte[] bytes;
    Command(byte[] value) {
      // Own validated bytes while a control waits in its worker queue.
      bytes = value.clone();
      requestId = u32(bytes, 4);
      expectedRevision = u32(bytes, 12);
      operation = u8(bytes, 8);
      target = u8(bytes, 9);
      version = u8(bytes, 3);
      expectedMainId = version>=3?u8(bytes, 16):0;
      expectedMainTerm = version>=3?u32(bytes, 17):0;
    }
  }
  static Command base64(String text) {
    if (text == null || text.length() > 200 || text.length() % 4 != 0
        || !text.matches("[A-Za-z0-9+/]*={0,2}"))
      throw invalid("base64");
    return decode(Base64.getDecoder().decode(text));
  }
  static Command decode(byte[] bytes) {
    if (bytes == null || bytes.length < 20 || bytes.length > MAX_BYTES
        || !magic(bytes, 'C'))
      throw invalid("frame");
    int operation = u8(bytes, 8), target = u8(bytes, 9), length = u16(bytes, 10);
    int version=u8(bytes,3), players=version>=4?15:9, teamCount=version>=4?16:8,maskLimit=version>=4?32767:511;
    int header=version>=3?HEADER_BYTES:16;
    if (length > (version>=3?123:128) || bytes.length != header + 4 + length || u32(bytes, 4) == 0
        || version>=3&&(u8(bytes,16)<1 || u8(bytes,16)>players || u32(bytes, 17) == 0)
        || !shape(operation, target, length,version)
        || u32(bytes, bytes.length - 4) != crc(bytes, bytes.length - 4))
      throw invalid("length/opcode/CRC");
    switch (operation) {
      case 1:
        name(bytes, header);
        break;
      case 2:
        if (u8(bytes, header) >= teamCount)
          throw invalid("team ID");
        break;
      case 3:
        if(version==1)team41(bytes,header,target);else team(bytes, header, target);
        break;
      case 4:
      case 11:
        if(version==1)rules41(bytes,header);else rules(bytes, header);
        break;
      case 6:
        if (u8(bytes, header) < 1 || u8(bytes, header) > 11 || version==1&&u8(bytes,header)==4)
          throw invalid("player action");
        break;
      case 7:
        if ((u8(bytes, header) & ~7) != 0)
          throw invalid("cheat flags");
        break;
      case 8:
        if (u8(bytes, header) < 1 || u8(bytes, header) > 6)
          throw invalid("match action");
        if (length == 5 && (u8(bytes, header) != 1 || u16(bytes, header + 1) != 0
            || u16(bytes, header + 3) < 1 || u16(bytes, header + 3) > maskLimit))
          throw invalid("start selection");
        break;
      case 9:
        if (u8(bytes, header) < 1 || u8(bytes, header) > 28)
          throw invalid("sound event");
        break;
      case 10:
        if (u8(bytes, header) > 1)
          throw invalid("sound mode");
        boolean[] seen = new boolean[29];
        for (int i = header + 1; i < header + 29; i++) {
          int track = u8(bytes, i);
          if (track < 1 || track > 28 || seen[track])
            throw invalid("sound mapping");
          seen[track] = true;
        }
        break;
      case 13:
        int mask = u16(bytes, header);
        if (mask == 0 || (mask & ~maskLimit) != 0 || Integer.bitCount(mask) > Math.min(players,teamCount))
          throw invalid("FFA selection");
        boolean[] teams = new boolean[teamCount];
        for (int i = 0; i < players; i++) {
          int team = u8(bytes, header + 2 + i);
          if ((mask & (1 << i)) == 0) {
            if (team != 255)
              throw invalid("unselected FFA team");
          } else {
            if (team >= teamCount || teams[team])
              throw invalid("duplicate/invalid FFA team");
            teams[team] = true;
          }
        }
        break;
      case 14:
        if (u8(bytes, header) > 30 || u32(bytes, 12) != 0)
          throw invalid("volume");
        break;
      case 15:
        int kind=u8(bytes,header),id=u8(bytes,header+1);
        if((kind!=1&&kind!=2)||id<1||id>(kind==1?15:254)||u8(bytes,header+2)%16!=0||u32(bytes,12)!=0)
          throw invalid("kit reset");
        break;
      case 16:
        if(u32(bytes,12)!=0)throw invalid("Main selection");
        break;
      case 17:
        if(u32(bytes,12)!=0||(length==1?u8(bytes,header)>1:
            (u8(bytes,header)!=1&&u8(bytes,header)!=2&&u8(bytes,header)!=3)||u8(bytes,header+1)<1||u8(bytes,header+1)>(u8(bytes,header)==2?254:15)||u8(bytes,header+2)>1))throw invalid("low power");
        break;
      case 18:
        if(u32(bytes,12)!=0||u8(bytes,header)<1||u8(bytes,header)>254||u8(bytes,header+1)%16!=0)throw invalid("target setup");
        break;
      case 19:
        if(u32(bytes,12)!=0||u8(bytes,header)>1)throw invalid("testing mode");
        break;
      default:
        break;
    }
    return new Command(bytes);
  }
  static Map<String, Object> ack(byte[] bytes, int httpStatus, long requestId) {
    return ack(bytes,httpStatus,requestId,bytes!=null&&bytes.length>3?u8(bytes,3):0);
  }
  static Map<String, Object> ack(byte[] bytes, int httpStatus, long requestId,int expectedVersion) {
    if (bytes == null || bytes.length != ACK_BYTES || !magic(bytes, 'A') || u32(bytes, 4) == 0
        || u8(bytes,3)!=expectedVersion
        || u32(bytes, 4) != requestId || u16(bytes, 8) != httpStatus || httpStatus < 100
        || httpStatus > 599 || u16(bytes, 10) > 8 || u32(bytes, 16) != crc(bytes, 16))
      throw invalid("acknowledgement");
    int code = u16(bytes, 10);
    Map<String, Object> result = values("version", u8(bytes,3), "queued", httpStatus == 202 && code == 0,
        "requestId", requestId, "revision", u32(bytes, 12), "status", httpStatus, "code", code);
    if (code != 0)
      result.put("error", values("code", "ACK_" + code, "message", ACK_MESSAGES[code]));
    return result;
  }
  static boolean shape(int operation, int target, int size) {
    return shape(operation,target,size,3);
  }
  static boolean shape(int operation,int target,int size,int version){
    boolean player = target >= 1 && target <= (version>=4?15:9);
    switch (operation) {
      case 1:
        return player && size == 8;
      case 2:
        return player && size == 1;
      case 3:
        return target >= 0 && target <= (version>=4?15:7) && size == 12;
      case 4:
        return target == 0 && size == 32;
      case 5:
        return target == 0 && size == 4;
      case 6:
        return player && size == 3;
      case 7:
        return player && size == 1;
      case 8:
        return target == 0 && (size == 3 || version>=3&&size == 5);
      case 9:
        return player && size == 1;
      case 10:
        return player && size == 29;
      case 11:
        return version>=2&&target == 0 && size == 32;
      case 12:
        return version>=2&&target == 0 && size == 0;
      case 13:
        return version>=3&&target == 0 && size == (version>=4?17:11);
      case 14:
        return version>=3&&player && size == 1;
      case 15:
        return version==4&&target==0&&size==3;
      case 16:
        return version==4&&player&&size==0;
      case 17:
        return version==4&&target==0&&(size==1||size==3);
      case 18:
        return version==4&&target==0&&size==2;
      case 19:
        return version==4&&target==0&&size==1;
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
    int mode = u8(bytes, at + 11), lives = u8(bytes, at + 12), minutes = u8(bytes, at + 14), decoder=u8(bytes,at+15);
    if (u32(bytes, at) > 600000 || u32(bytes, at + 4) < 100 || u32(bytes, at + 4) > 60000
        || u16(bytes, at + 8) < 80 || u16(bytes, at + 8) > 5000 || u8(bytes, at + 10) < 1
        || u8(bytes, at + 10) > 99 || mode > 1 || (mode == 0 && (minutes == 0 || (u8(bytes, at + 13) & 128) != 0))
        || (mode == 1 && lives == 0) || (u8(bytes, at + 13) & ~255) != 0 || decoder>3||decoder==3&&(mode!=1||(u8(bytes,at+13)&128)==0))
      throw invalid("rules");
    for (int i = 24; i < 32; i++)
      if (u8(bytes, at + i) != 0)
        throw invalid("rules reserved bytes");
    Map<String,Object> result=values("mode", mode == 0 ? "score" : "lives", "respawnMs", u32(bytes, at), "reloadMs",
        u32(bytes, at + 4), "fireIntervalMs", u16(bytes, at + 8), "ammoMax", u8(bytes, at + 10),
        "lives", lives, "minutes", minutes, "lights", (u8(bytes, at + 13) & 1) != 0, "friendlyFire",
        (u8(bytes, at + 13) & 2) != 0, "ammoUnlimited", (u8(bytes, at + 13) & 4) != 0, "holdToFire",
        (u8(bytes, at + 13) & 8) != 0, "disableShootingSound", (u8(bytes, at + 13) & 16) != 0,
        "disableKillConfirmationSound", (u8(bytes, at + 13) & 32) != 0, "irCorrection", (u8(bytes, at + 13) & 64) != 0, "unsafeIr", (u8(bytes, at + 13) & 128) != 0, "killFront",
        (int) (short) u16(bytes, at + 16), "killBack", (int) (short) u16(bytes, at + 18),
        "deathFront", (int) (short) u16(bytes, at + 20), "deathBack",
        (int) (short) u16(bytes, at + 22));
    if(decoder!=0)result.put("irDecoder",decoder);
    return result;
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
    return bytes[0] == 'L' && bytes[1] == 'G' && bytes[2] == kind && bytes[3]>=1 && bytes[3]<=4;
  }
  private static IllegalArgumentException invalid(String field) {
    return new IllegalArgumentException("Invalid 4.3 " + field);
  }
  private static Map<String, Object> values(Object... entries) {
    Map<String, Object> result = new LinkedHashMap<>();
    for (int i = 0; i < entries.length; i += 2) result.put((String) entries[i], entries[i + 1]);
    return result;
  }
}
