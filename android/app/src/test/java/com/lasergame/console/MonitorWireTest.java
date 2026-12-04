package com.lasergame.console;

import static org.junit.Assert.*;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import org.junit.Test;

public class MonitorWireTest {
  @Test
  public void resultPendingRequiresAnExactLiveHeaderFromTheReadyServingMain() {
    byte[] bytes = frame(0);
    bytes[8] = bytes[9];
    Map<String, Object> decoded = MonitorWire.decode(bytes);
    assertFalse(decoded.containsKey("resultPending"));
    assertEquals(true, MonitorWire.withResultPending(decoded, "1").get("resultPending"));
    assertEquals(false, MonitorWire.withResultPending(decoded, "0").get("resultPending"));
    for (String header : new String[] {null, "", "true", "false", "2", " 1", "1 ", "0,1"})
      assertFalse(MonitorWire.withResultPending(decoded, header).containsKey("resultPending"));
    assertFalse(decoded.containsKey("resultPending")); // Header augmentation never changes the stored decoder.
    bytes[8] = 5;
    Map<String, Object> follower = MonitorWire.decode(bytes);
    assertFalse(MonitorWire.withResultPending(follower, "1").containsKey("resultPending"));
    assertFalse(MonitorWire.withResultPending(follower, "0").containsKey("resultPending"));
    bytes[8] = bytes[9];
    u16(bytes, 12, 14);
    Map<String, Object> unready = MonitorWire.decode(bytes);
    assertFalse(MonitorWire.withResultPending(unready, "1").containsKey("resultPending"));
    Map<String, Object> staleProof = MonitorWire.withResultPending(decoded, "1");
    assertFalse(MonitorWire.withResultPending(staleProof, null).containsKey("resultPending"));
    assertFalse(MonitorWire.decode(bytes).containsKey("resultPending"));
  }
  private static byte[] frame(int devices, int events, byte[] relayError, byte[] cacheError) {
    byte[] bytes = new byte[MonitorWire.HEADER + devices * MonitorWire.DEVICE
        + events * MonitorWire.EVENT + relayError.length + cacheError.length];
    bytes[0] = 'L';
    bytes[1] = 'G';
    bytes[2] = 'M';
    bytes[3] = 1;
    u16(bytes, 4, bytes.length);
    bytes[6] = (byte) devices;
    bytes[7] = (byte) events;
    bytes[8] = 5;
    bytes[9] = 9;
    bytes[10] = 6;
    bytes[11] = 5;
    u16(bytes, 12, 15);
    u16(bytes, 14, 400);
    u32(bytes, 16, 0x80000001L);
    u16(bytes, 20, 42);
    bytes[22] = 2;
    bytes[23] = 1;
    bytes[80] = (byte) 192;
    bytes[81] = (byte) 168;
    bytes[82] = 1;
    bytes[83] = 99;
    bytes[84] = (byte) 192;
    bytes[85] = (byte) 168;
    bytes[86] = 4;
    bytes[87] = 1;
    for (int i = 0; i < 6; i++) {
      bytes[88 + i] = (byte) (0xa0 + i);
      bytes[128 + i] = (byte) (0xb0 + i);
    }
    for (int i = 0; i < devices; i++) {
      int at = MonitorWire.HEADER + i * MonitorWire.DEVICE;
      bytes[at] = 2;
      bytes[at + 1] = (byte) (i + 1);
    }
    int strings = MonitorWire.HEADER + devices * MonitorWire.DEVICE + events * MonitorWire.EVENT;
    bytes[124] = (byte) relayError.length;
    bytes[125] = (byte) cacheError.length;
    System.arraycopy(relayError, 0, bytes, strings, relayError.length);
    System.arraycopy(cacheError, 0, bytes, strings + relayError.length, cacheError.length);
    return bytes;
  }
  private static byte[] frame(int devices) {
    return frame(devices, 0, new byte[0], new byte[0]);
  }
  private static byte[] frameV2(int devices, int events, int errorLength) {
    byte[] old = frame(devices, events, new byte[errorLength], new byte[errorLength]);
    byte[] bytes = new byte[MonitorWire.HEADER + devices * MonitorWire.DEVICE_V2
        + events * MonitorWire.EVENT + errorLength * 2 + MonitorWire.PROFILE];
    System.arraycopy(old, 0, bytes, 0, MonitorWire.HEADER);
    bytes[3] = 2;
    u16(bytes, 4, bytes.length);
    u16(bytes, 14, 401);
    u16(bytes, 126, 212);
    u16(bytes, 134, 255);
    for (int i = 0; i < devices; i++)
      System.arraycopy(old, MonitorWire.HEADER + i * MonitorWire.DEVICE, bytes,
          MonitorWire.HEADER + i * MonitorWire.DEVICE_V2, MonitorWire.DEVICE);
    int at = bytes.length - 212;
    String[] names = {
        "MICHAEL", "PAM", "JIM", "DWIGHT", "TOBY", "RYAN", "KEVIN", "CREED", "ANGELA"};
    String[] teams = {"SOLO", "RED", "BLUE", "GREEN", "YELLOW", "PURPLE", "ORANGE", "CYAN"};
    int[] colors = {0xffffff, 0xff0000, 0x0000ff, 0x00ff00, 0xffff00, 0x800080, 0xff8000, 0x00ffff};
    for (int i = 0; i < names.length; i++)
      System.arraycopy(
          names[i].getBytes(StandardCharsets.US_ASCII), 0, bytes, at + i * 8, names[i].length());
    for (int i = 0; i < teams.length; i++) {
      int team = at + 72 + i * 12;
      System.arraycopy(
          teams[i].getBytes(StandardCharsets.US_ASCII), 0, bytes, team, teams[i].length());
      bytes[team + 8] = (byte) (colors[i] >>> 16);
      bytes[team + 9] = (byte) (colors[i] >>> 8);
      bytes[team + 10] = (byte) colors[i];
    }
    System.arraycopy(ControlWireTest.rules41(), 0, bytes, at + 168, 32);
    u32(bytes, at + 200, 0xffffffffL);
    u32(bytes, at + 204, 0x80000001L);
    u32(bytes, at + 208, 7);
    return bytes;
  }
  private static void u16(byte[] bytes, int at, int value) {
    bytes[at] = (byte) value;
    bytes[at + 1] = (byte) (value >>> 8);
  }
  private static void u32(byte[] bytes, int at, long value) {
    for (int i = 0; i < 4; i++) bytes[at + i] = (byte) (value >>> (i * 8));
  }
  @SuppressWarnings("unchecked")
  private static Map<String, Object> report(Map<String, Object> result, int index) {
    return (Map<String, Object>) ((List<?>) result.get("devices")).get(index);
  }
  @SuppressWarnings("unchecked")
  private static Map<String, Object> object(Map<String, Object> result, String key) {
    return (Map<String, Object>) result.get(key);
  }
  private static void assertJsonFields(Object expected, Object actual) throws Exception {
    if (expected instanceof org.json.JSONObject) {
      assertTrue(actual instanceof Map);
      org.json.JSONObject json = (org.json.JSONObject) expected;
      Map<?, ?> map = (Map<?, ?>) actual;
      assertEquals(json.length(), map.size());
      java.util.Iterator<String> keys = json.keys();
      while (keys.hasNext()) {
        String key = keys.next();
        assertTrue("Missing field " + key, map.containsKey(key));
        assertJsonFields(json.get(key), map.get(key));
      }
    } else if (expected instanceof org.json.JSONArray) {
      assertTrue(actual instanceof List);
      org.json.JSONArray json = (org.json.JSONArray) expected;
      List<?> list = (List<?>) actual;
      assertEquals(json.length(), list.size());
      for (int i = 0; i < json.length(); i++) assertJsonFields(json.get(i), list.get(i));
    } else if (expected == org.json.JSONObject.NULL)
      assertNull(actual);
    else if (expected instanceof Number) {
      assertTrue(actual instanceof Number);
      assertEquals(((Number) expected).doubleValue(), ((Number) actual).doubleValue(), 0);
    } else
      assertEquals(expected, actual);
  }
  private static void invalid(byte[] bytes) {
    assertThrows(IllegalArgumentException.class, () -> MonitorWire.decode(bytes));
  }

  @Test
  public void metadataAndActualDiagnosticMacsArePreserved() {
    byte[] bytes = frame(0);
    u32(bytes, 28, 0xffffffffL);
    u32(bytes, 76, 0x80000000L);
    Map<String, Object> result = MonitorWire.decode(bytes);
    assertEquals(5, result.get("hostPlayer"));
    assertEquals(9, result.get("mainPlayer"));
    assertEquals(0x80000001L, result.get("mainTerm"));
    assertEquals("4.0", result.get("firmware"));
    assertEquals(true, result.get("compactMonitor"));
    assertEquals(0xffffffffL, result.get("uptime"));
    assertEquals(0x80000000L, result.get("httpReplies"));
    assertEquals("B0:B1:B2:B3:B4:B5", object(result, "radioIdentity").get("station"));
    assertEquals("A0:A1:A2:A3:A4:A5", object(result, "radioIdentity").get("ap"));
    assertEquals("192.168.1.99", object(result, "home").get("ip"));
    assertEquals(0, result.get("page"));
    assertEquals(1, result.get("pages"));
    assertNull(result.get("update"));
    assertEquals(0, ((List<?>) result.get("devices")).size());
    u16(bytes, 14, 401);
    assertEquals("4.1", MonitorWire.decode(bytes).get("firmware"));
  }
  @Test
  public void unsignedCountersAndSignedScoresKeepTheirFullRange() {
    byte[] bytes = frame(1);
    int at = MonitorWire.HEADER;
    bytes[at] = 1;
    bytes[at + 1] = 5;
    bytes[at + 2] = 5;
    u16(bytes, at + 4, 0x7fff);
    u16(bytes, at + 6, 400);
    u16(bytes, at + 8, 42);
    bytes[at + 10] = 2;
    u32(bytes, at + 12, 1250);
    u32(bytes, at + 16, 0xfe321fffL);
    for (int field : new int[] {20, 24, 28, 32, 36}) u32(bytes, at + field, 0xffffffffL);
    u32(bytes, at + 40, 20000);
    u32(bytes, at + 44, 0x80000000L);
    u16(bytes, at + 48, 65535);
    u16(bytes, at + 50, 32768);
    u32(bytes, at + 52, 0xff030201L);
    Map<String, Object> report = report(MonitorWire.decode(bytes), 0);
    assertEquals("32:32:32:32:32:05", report.get("mac"));
    assertEquals(1.25, report.get("age"));
    assertEquals(Integer.MIN_VALUE, report.get("score"));
    assertEquals(65535, report.get("kills"));
    assertEquals(32768, report.get("deaths"));
    for (String field : new String[] {"uptime", "rx", "drops", "heap", "gap"})
      assertEquals(0xffffffffL, report.get(field));
    assertEquals(1, report.get("front"));
    assertEquals(1, report.get("back"));
    assertEquals(true, report.get("scoreFresh"));
    assertEquals(50L, report.get("ammo"));
    assertEquals(254L, report.get("respawns"));
    assertEquals(20000L, report.get("remainingMs"));
    assertEquals(2, report.get("usedBaseReturns"));
    assertEquals(true, report.get("friendlyFire"));
    assertEquals(255L, object(report, "rules").get("minutes"));
    u32(bytes, at + 44, 0xffffffffL);
    assertEquals(-1, report(MonitorWire.decode(bytes), 0).get("score"));
    u32(bytes, at + 12, 0xffffffffL);
    assertEquals(4294967.295, report(MonitorWire.decode(bytes), 0).get("age"));
  }
  @Test
  public void unknownReportsNeverInventMeasurementsOrTargetAssociation() {
    byte[] bytes = frame(2);
    int at = MonitorWire.HEADER;
    u32(bytes, at + 12, 0xffffffffL);
    Map<String, Object> target = report(MonitorWire.decode(bytes), 0);
    for (String field : new String[] {"age", "uptime", "rx", "drops", "heap", "gap", "position",
             "gun", "paired", "finalized"}) {
      assertTrue(target.containsKey(field));
      assertNull(target.get(field));
    }
    assertEquals(0, target.get("protocol"));
    assertEquals(0, target.get("firmwareCode"));
    assertEquals(0, target.get("linked"));
    at += MonitorWire.DEVICE;
    bytes[at] = 1;
    bytes[at + 1] = 5;
    Map<String, Object> gun = report(MonitorWire.decode(bytes), 1);
    for (String field :
        new String[] {"score", "kills", "deaths", "remainingMs", "ammo", "respawns"})
      assertNull(gun.get(field));
    assertFalse(gun.containsKey("rules"));
    assertFalse(gun.containsKey("friendlyFire"));
    assertFalse(gun.containsKey("usedBaseReturns"));
  }
  @Test
  public void savedTargetAssociationAndStaleScoresRemainFactualButNotFresh() {
    byte[] bytes = frame(2);
    int at = MonitorWire.HEADER;
    u16(bytes, at + 4, 1 << 14);
    u32(bytes, at + 16, 32 | (1 << 8) | (1 << 9) | (1 << 10) | (1 << 11) | (5 << 16));
    Map<String, Object> target = report(MonitorWire.decode(bytes), 0);
    assertEquals("Back", target.get("position"));
    assertEquals(5L, target.get("gun"));
    assertEquals(1, target.get("paired"));
    assertEquals(true, target.get("finalized"));
    assertEquals(0, target.get("linked"));
    at += MonitorWire.DEVICE;
    bytes[at] = 1;
    bytes[at + 1] = 5;
    bytes[at + 2] = 4;
    u16(bytes, at + 4, (1 << 5) | (1 << 8));
    u32(bytes, at + 44, -50);
    u16(bytes, at + 48, 2);
    Map<String, Object> gun = report(MonitorWire.decode(bytes), 1);
    assertEquals(4, gun.get("protocol"));
    assertEquals(-50, gun.get("score"));
    assertEquals(2, gun.get("kills"));
    assertEquals(false, gun.get("scoreFresh"));
    assertNull(gun.get("usedBaseReturns"));
    assertEquals(false, gun.get("friendlyFire"));
  }
  @Test
  public void eventsErrorsAndMaintenanceUseActualWireValues() {
    byte[] bytes = frame(0, 1, "radio échec".getBytes(StandardCharsets.UTF_8),
        "cache busy".getBytes(StandardCharsets.UTF_8));
    bytes[94] = 4;
    u32(bytes, 96, 0xffffff);
    u32(bytes, 100, 123);
    u32(bytes, 104, 456);
    bytes[117] = 2;
    bytes[118] = (byte) 254;
    bytes[119] = 5;
    u32(bytes, 120, 17);
    int at = MonitorWire.HEADER;
    for (int i = 0; i < 6; i++) bytes[at + i] = (byte) (i + 1);
    bytes[at + 6] = 89;
    u16(bytes, at + 7, 65535);
    u32(bytes, at + 9, 0xffffffffL);
    u32(bytes, at + 13, 0x80000000L);
    u32(bytes, at + 17, 0xfffffffeL);
    Map<String, Object> result = MonitorWire.decode(bytes);
    assertEquals("radio échec", object(result, "relay").get("error"));
    assertEquals("cache busy", object(result, "cache").get("error"));
    assertEquals("timeout", object(result, "update").get("state"));
    assertEquals("lasergame-target-254", object(result, "update").get("ap"));
    @SuppressWarnings("unchecked")
    Map<String, Object> event = (Map<String, Object>) ((List<?>) result.get("events")).get(0);
    assertEquals("01:02:03:04:05:06", event.get("from"));
    assertEquals(0xffffffffL, event.get("at"));
    assertEquals(0x80000000L, event.get("value"));
    assertEquals(0xfffffffeL, event.get("term"));
  }
  @Test
  public void maximumFrameHasOnlyItsActualFortyDevicesAndTwentyEvents() {
    byte[] error = new byte[127];
    Arrays.fill(error, (byte) 'x');
    byte[] bytes = frame(40, 20, error, error);
    assertEquals(3050, bytes.length);
    Map<String, Object> result = MonitorWire.decode(bytes);
    assertEquals(40, ((List<?>) result.get("devices")).size());
    assertEquals(20, ((List<?>) result.get("events")).size());
    assertEquals(40, report(result, 39).get("id"));
  }
  @Test
  public void truncatedTrailingAndIncorrectCountsAreRejected() {
    byte[] bytes = frame(2);
    invalid(null);
    for (int count = 0; count < bytes.length; count++) invalid(Arrays.copyOf(bytes, count));
    invalid(Arrays.copyOf(bytes, bytes.length + 1));
    bytes = frame(0);
    bytes[6] = 41;
    invalid(bytes);
    bytes = frame(0);
    bytes[7] = 21;
    invalid(bytes);
    bytes = frame(0);
    bytes[124] = (byte) 128;
    invalid(bytes);
    bytes = frame(0);
    u16(bytes, 4, bytes.length - 1);
    invalid(bytes);
    bytes = frame(0);
    bytes[3] = '1';
    invalid(bytes);
    invalid(frame(41));
    invalid(new byte[3051]);
  }
  @Test
  public void jsonFallbackCanReadFivePagesButNotAnUnboundedInventory() {
    for (int pages = 1; pages <= 6; pages++) assertTrue(MonitorWire.validJsonPages(pages));
    assertFalse(MonitorWire.validJsonPages(0));
    assertFalse(MonitorWire.validJsonPages(7));
    assertFalse(MonitorWire.validJsonPages(Integer.MAX_VALUE));
  }
  @Test
  public void invalidHeaderRangesFlagsAndReservedFieldsAreRejected() {
    for (int at : new int[] {95, 126, 127, 134, 135}) {
      byte[] bytes = frame(0);
      bytes[at] = 1;
      invalid(bytes);
    }
    for (int[] change : new int[][] {{8, 0}, {8, 10}, {9, 0}, {9, 10}, {10, 0}, {10, 14}, {11, 4},
             {12, 16}, {23, 4}, {94, 6}, {116, 4}}) {
      byte[] bytes = frame(0);
      bytes[change[0]] = (byte) change[1];
      invalid(bytes);
    }
    byte[] bytes = frame(0);
    u32(bytes, 16, 0);
    invalid(bytes);
    bytes = frame(0);
    u16(bytes, 14, 399);
    invalid(bytes);
    bytes = frame(0);
    u32(bytes, 100, 1);
    invalid(bytes);
    bytes = frame(0);
    u32(bytes, 108, 1);
    invalid(bytes);
    for (int at : new int[] {24, 96, 120}) {
      bytes = frame(0);
      u32(bytes, at, 0x1000000);
      invalid(bytes);
    }
  }
  @Test
  public void maintenanceMetadataMustAgreeWithItsToken() {
    for (int at : new int[] {117, 118, 119}) {
      byte[] bytes = frame(0);
      bytes[at] = 1;
      invalid(bytes);
    }
    byte[] bytes = frame(0);
    u32(bytes, 120, 1);
    invalid(bytes);
    bytes[117] = 1;
    bytes[118] = 10;
    bytes[119] = 1;
    invalid(bytes);
    bytes[118] = 5;
    bytes[119] = 6;
    invalid(bytes);
    bytes[119] = 1;
    assertNotNull(MonitorWire.decode(bytes).get("update"));
  }
  @Test
  public void identitiesDuplicatesAndInconsistentFreshFlagsAreRejected() {
    int at = MonitorWire.HEADER;
    for (int[] change : new int[][] {{0, 0}, {0, 3}, {1, 0}, {1, 255}, {3, 1}, {11, 1}}) {
      byte[] bytes = frame(1);
      bytes[at + change[0]] = (byte) change[1];
      invalid(bytes);
    }
    byte[] bytes = frame(2);
    bytes[at + MonitorWire.DEVICE + 1] = bytes[at + 1];
    invalid(bytes);
    bytes = frame(1);
    bytes[at] = 1;
    bytes[at + 1] = 10;
    invalid(bytes);
    for (int flags : new int[] {1 << 15, 1 << 1, 1 << 6, 1 << 9}) {
      bytes = frame(1);
      u16(bytes, at + 4, flags);
      invalid(bytes);
    }
  }
  @Test
  public void knownTelemetryCannotContainAnInvalidPlayerOrAmmo() {
    int at = MonitorWire.HEADER;
    for (long status : new long[] {1, 1L << 12, 1L << 24, 10L << 16}) {
      byte[] bytes = frame(1);
      u16(bytes, at + 4, 1 << 14);
      u32(bytes, at + 16, status);
      invalid(bytes);
    }
    byte[] bytes = frame(1);
    bytes[at] = 1;
    u16(bytes, at + 4, 1 << 14);
    u32(bytes, at + 16, 51L << 16);
    invalid(bytes);
  }
  @Test
  public void malformedUtf8IsRejectedInsteadOfSubstituted() {
    for (byte[] error : new byte[][] {{(byte) 0xc0, (byte) 0xaf}, {(byte) 0xe2, (byte) 0x82},
             {(byte) 0xed, (byte) 0xa0, (byte) 0x80}}) {
      invalid(frame(0, 0, error, new byte[0]));
      invalid(frame(0, 0, new byte[0], error));
    }
  }
  @Test
  public void actualFirmwareGoldenFramesPreserveFreshAndStaleMeasurements() throws Exception {
    for (String stage : new String[] {"fresh", "stale", "40-fresh", "40-stale"}) {
      byte[] bytes;
      try (java.io.InputStream input =
               getClass().getResourceAsStream("/monitor-v1-" + stage + ".hex")) {
        assertNotNull("Missing portable firmware fixture", input);
        bytes = HexFormat.of().parseHex(
            new String(input.readAllBytes(), StandardCharsets.UTF_8).replaceAll("\\s", ""));
      }
      Map<String, Object> result = MonitorWire.decode(bytes);
      int count = stage.startsWith("40-") ? 40 : 32;
      assertEquals(count == 40 ? 3050 : 2602, bytes.length);
      assertEquals(count, ((List<?>) result.get("devices")).size());
      assertEquals(20, ((List<?>) result.get("events")).size());
      assertEquals(0xffffffffL, result.get("mainTerm"));
      assertEquals(0xfffffffeL, result.get("httpReplies"));
      assertEquals("accepted", object(result, "update").get("state"));
      boolean fresh = stage.endsWith("fresh");
      Map<String, Object> gun = report(result, 0), target = report(result, 9);
      assertEquals(fresh, gun.get("online"));
      assertEquals(fresh, gun.get("statusFresh"));
      assertEquals(fresh, gun.get("scoreFresh"));
      assertEquals(Integer.MIN_VALUE, gun.get("score"));
      assertEquals(65535, gun.get("kills"));
      assertEquals(65535, gun.get("deaths"));
      assertEquals(fresh ? 0.0 : 4294967.295, gun.get("age"));
      assertEquals(fresh ? 1 : 0, gun.get("front"));
      assertEquals(fresh ? 0xffffffffL : null, gun.get("remainingMs"));
      assertEquals(fresh ? 255 : null, gun.get("usedBaseReturns"));
      assertEquals(fresh ? 0xffffffffL : null, gun.get("rx"));
      assertEquals(fresh ? 65535L : null, gun.get("heap"));
      assertEquals("32:32:32:32:50:01", target.get("mac"));
      assertEquals("Back", target.get("position"));
      assertEquals(9L, target.get("gun"));
      assertEquals(1, target.get("paired"));
      assertEquals(true, target.get("finalized"));
      assertEquals(fresh ? 1 : 0, target.get("linked"));
    }
  }
  @Test
  public void v2ProfileAndActionDetailsUseActualNamesRgbAndUnsignedRevisions() {
    byte[] bytes = frameV2(1, 0, 0);
    int at = MonitorWire.HEADER;
    bytes[at] = 1;
    bytes[at + 1] = 5;
    bytes[at + 2] = 5;
    u16(bytes, at + 4, 0x4003);
    u32(bytes, at + 16, (99L << 16) | (2L << 13) | 0xf00);
    bytes[at + 56] = 9;
    bytes[at + 57] = 99;
    bytes[at + 58] = 31;
    bytes[at + 59] = (byte) 128;
    u32(bytes, at + 60, 0xffffffffL);
    u32(bytes, at + 64, 0xffffffffL);
    u32(bytes, at + 68, 0x80000001L);
    u32(bytes, at + 72, 7);
    Map<String, Object> result = MonitorWire.decode(bytes), gun = report(result, 0),
                        arena = object(result, "arena");
    assertEquals(1, result.get("controlVersion"));
    assertEquals(255, result.get("clockEpoch"));
    assertEquals("TOBY", gun.get("name"));
    assertEquals("BLUE", gun.get("teamName"));
    assertEquals("#0000ff", gun.get("color"));
    assertEquals(9, gun.get("health"));
    assertEquals(99, gun.get("ammoMax"));
    assertEquals(99L, gun.get("ammo"));
    assertEquals(0xffffffffL, gun.get("actionMs"));
    assertEquals(true, gun.get("reloading"));
    assertEquals(true, gun.get("teamConfirmed"));
    assertEquals(true, gun.get("hasSavedKit"));
    assertEquals(true, gun.get("actionKnown"));
    assertEquals(true, gun.get("actionFresh"));
    assertEquals(128, gun.get("clockEpoch"));
    assertEquals(0xffffffffL, object(gun, "setupRevs").get("names"));
    assertEquals(0x80000001L, object(arena, "revisions").get("teams"));
    assertEquals("MICHAEL", ((List<?>) arena.get("names")).get(0));
    assertEquals(8000L, object(arena, "rules").get("respawnMs"));
  }
  @Test
  public void v2UnknownAndStaleActionsNeverInventHealthReadinessOrReloading() {
    byte[] bytes = frameV2(1, 0, 0);
    int at = MonitorWire.HEADER;
    Map<String, Object> target = report(MonitorWire.decode(bytes), 0);
    for (String field :
        new String[] {"health", "ammoMax", "actionMs", "teamConfirmed", "hasSavedKit"})
      assertNull(target.get(field));
    assertEquals(false, target.get("actionKnown"));
    assertEquals(false, target.get("actionFresh"));
    assertEquals(false, target.get("reloading"));
    bytes[at] = 1;
    bytes[at + 57] = 40;
    bytes[at + 58] = 30;
    u32(bytes, at + 60, 5000);
    Map<String, Object> gun = report(MonitorWire.decode(bytes), 0);
    assertEquals(true, gun.get("actionKnown"));
    assertEquals(false, gun.get("actionFresh"));
    assertEquals(false, gun.get("reloading"));
    assertEquals(true, gun.get("teamConfirmed"));
    assertEquals(true, gun.get("hasSavedKit"));
    assertNull(gun.get("health"));
    assertNull(gun.get("actionMs"));
  }
  @Test
  public void v2MaximumFrameIs4062BytesAndHasOnlyFortyActualRecords() {
    byte[] bytes = frameV2(40, 20, 127);
    assertEquals(4062, bytes.length);
    Map<String, Object> result = MonitorWire.decode(bytes);
    assertEquals(40, ((List<?>) result.get("devices")).size());
    assertEquals(20, ((List<?>) result.get("events")).size());
    invalid(Arrays.copyOf(bytes, bytes.length + 1));
    invalid(Arrays.copyOf(bytes, bytes.length - 1));
    invalid(frameV2(41, 0, 0));
  }
  @Test
  public void v2RejectsBadProfilesFlagsEpochsAndFirmwareWithoutPartialOutput() {
    byte[] bytes = frameV2(1, 0, 0);
    int at = MonitorWire.HEADER, profile = bytes.length - 212;
    for (int flags : new int[] {1, 32}) {
      byte[] bad = bytes.clone();
      bad[at + 58] = (byte) flags;
      invalid(bad);
    }
    bytes[at + 58] = 8;
    bytes[at + 57] = 40;
    for (int[] change : new int[][] {{56, 10}, {57, 0}, {57, 100}}) {
      byte[] bad = bytes.clone();
      bad[at + change[0]] = (byte) change[1];
      invalid(bad);
    }
    byte[] bad = bytes.clone();
    u16(bad, 126, 0);
    invalid(bad);
    bad = bytes.clone();
    u16(bad, 134, 256);
    invalid(bad);
    bad = bytes.clone();
    u16(bad, 14, 400);
    invalid(bad);
    for (int offset : new int[] {0, 72 + 11, 168 + 24}) {
      bad = bytes.clone();
      bad[profile + offset] = (byte) (offset == 0 ? 'm' : 1);
      invalid(bad);
    }
    bad = bytes.clone();
    u32(bad, profile + 200, 0);
    invalid(bad);
  }
  @Test
  public void actualV2FirmwareFramesKeepTheirProfileAndKnownStaleActionState() throws Exception {
    for (String stage : new String[] {"fresh", "stale"}) {
      byte[] bytes;
      try (java.io.InputStream input =
               getClass().getResourceAsStream("/monitor-v2-40-" + stage + ".hex")) {
        assertNotNull(input);
        bytes = HexFormat.of().parseHex(
            new String(input.readAllBytes(), StandardCharsets.UTF_8).replaceAll("\\s", ""));
      }
      Map<String, Object> result = MonitorWire.decode(bytes), gun = report(result, 0),
                          target = report(result, 9);
      assertEquals(4062, bytes.length);
      assertEquals(40, ((List<?>) result.get("devices")).size());
      assertEquals(1, result.get("controlVersion"));
      assertEquals("MICHAEL", gun.get("name"));
      assertEquals("CYAN", gun.get("teamName"));
      assertEquals("#00ffff", gun.get("color"));
      assertEquals(true, gun.get("actionKnown"));
      assertEquals("fresh".equals(stage), gun.get("actionFresh"));
      assertEquals(true, gun.get("teamConfirmed"));
      assertEquals(true, gun.get("hasSavedKit"));
      assertEquals("fresh".equals(stage) ? 9 : null, gun.get("health"));
      assertEquals("fresh".equals(stage) ? 600000L : null, gun.get("actionMs"));
      assertEquals(7, gun.get("clockEpoch"));
      assertEquals(0xffffffffL, object(gun, "setupRevs").get("names"));
      assertNull(target.get("health"));
      assertNull(target.get("teamConfirmed"));
      assertNull(target.get("hasSavedKit"));
      assertEquals(1L, object(object(result, "arena"), "revisions").get("rules"));
    }
  }
  private byte[] fixture3(String stage) throws Exception {
    try (java.io.InputStream input =
             getClass().getResourceAsStream("/monitor-v3-synthetic-" + stage + ".hex")) {
      assertNotNull(input);
      return HexFormat.of().parseHex(
          new String(input.readAllBytes(), StandardCharsets.UTF_8).trim());
    }
  }
  private byte[] fixture4() throws Exception {
    byte[] old = fixture3("fresh"), bytes = new byte[old.length + 4];
    System.arraycopy(old, 0, bytes, 0, 164);
    System.arraycopy(old, 164, bytes, 168, old.length - 164);
    bytes[3] = 4;
    u16(bytes, 4, bytes.length);
    u16(bytes, 14, 403);
    bytes[148] = 3;
    bytes[151] = 7;
    seal3(bytes);
    return bytes;
  }
  @Test
  public void targetPositionDoesNotRequireFactoryMetadata() throws Exception {
    byte[] bytes = fixture4(); int at = 168 + 9 * 96;
    int flags = (bytes[at + 4] & 255) | ((bytes[at + 5] & 255) << 8);
    u16(bytes, at + 4, flags & ~0x8000);
    Arrays.fill(bytes, at + 88, at + 96, (byte) 0);
    bytes[at + 17] &= ~2; seal3(bytes);
    Map<?, ?> target = (Map<?, ?>) ((List<?>) MonitorWire.decode(bytes).get("devices")).get(9);
    assertEquals("Front", target.get("position")); assertNull(target.get("factoryMac")); assertNull(target.get("sibling"));
    bytes[at + 17] |= 2; seal3(bytes);
    target = (Map<?, ?>) ((List<?>) MonitorWire.decode(bytes).get("devices")).get(9);
    assertEquals("Back", target.get("position"));
  }
  @Test
  public void v4PoliciesAreExplicitAndSetupRequestIdsKeepAllThirtyTwoBits() throws Exception {
    byte[] bytes = fixture4();
    Map<String, Object> data = MonitorWire.decode(bytes);
    assertEquals(4998, bytes.length);
    assertEquals(3, data.get("controlVersion"));
    assertEquals("all-teams", object(data, "meta").get("teamPolicy"));
    assertEquals("all-teams", object(data, "arena").get("teamPolicy"));
    assertEquals(true, object(data, "setup").get("known"));
    bytes[151] = 15;
    u16(bytes, 162, 479);
    u32(bytes, 164, 0xffffffffL);
    seal3(bytes);
    Map<String, Object> setup = object(MonitorWire.decode(bytes), "setup");
    assertEquals(true, setup.get("busy"));
    assertEquals(false, setup.get("failed"));
    assertEquals(479, setup.get("mask"));
    assertEquals(0xffffffffL, setup.get("requestId"));
    for (int error = 1; error <= 6; error++) {
      bytes[151] = (byte) (23 | error << 5);
      seal3(bytes);
      setup = object(MonitorWire.decode(bytes), "setup");
      assertEquals(true, setup.get("failed"));
      assertEquals(error, setup.get("errorCode"));
    }
    bytes[151] = 7;
    u16(bytes, 162, 0);
    seal3(bytes);
    assertEquals(0xffffffffL, object(MonitorWire.decode(bytes), "setup").get("requestId"));
    bytes[151] = 3;
    u32(bytes, 164, 0);
    seal3(bytes);
    setup = object(MonitorWire.decode(bytes), "setup");
    assertEquals(false, setup.get("known"));
    for (String key : new String[] {"busy", "failed", "errorCode", "mask", "requestId"})
      assertNull(setup.get(key));
    bytes[143] = 0;
    bytes[151] = 1;
    u32(bytes, 152, 0);
    u32(bytes, 156, 0);
    u16(bytes, 160, 0);
    seal3(bytes);
    assertNull(object(MonitorWire.decode(bytes), "meta").get("teamPolicy"));
    assertEquals("all-teams", object(MonitorWire.decode(bytes), "arena").get("teamPolicy"));
    for (byte[] old : new byte[][] {frame(1), frameV2(1, 0, 0), fixture3("fresh")}) {
      Map<String, Object> legacy = MonitorWire.decode(old);
      assertEquals("zero-is-solo", object(legacy, "meta").get("teamPolicy"));
      assertEquals(false, object(legacy, "setup").get("known"));
      if (legacy.containsKey("arena"))
        assertEquals("zero-is-solo", object(legacy, "arena").get("teamPolicy"));
    }
  }
  @Test
  public void v4MalformedSetupAndUnknownPolicyFailClosed() throws Exception {
    for (int flags : new int[] {8, 15, 23, 31, 39, 247}) {
      byte[] bad = fixture4();
      bad[151] = (byte) flags;
      seal3(bad);
      invalid(bad);
    }
    byte[] bad = fixture4();
    u16(bad, 162, 512);
    seal3(bad);
    invalid(bad);
    bad = fixture4();
    bad[151] = 3;
    u32(bad, 164, 1);
    seal3(bad);
    invalid(bad);
    bad = fixture4();
    bad[151] = 15;
    u16(bad, 162, 1);
    seal3(bad);
    invalid(bad);
    bad = fixture4();
    bad[148] = 2;
    seal3(bad);
    invalid(bad);
    bad = fixture4();
    u16(bad, 14, 402);
    seal3(bad);
    invalid(bad);
    bad = fixture4();
    bad[143] = 0;
    u32(bad, 152, 0);
    u32(bad, 156, 0);
    u16(bad, 160, 0);
    seal3(bad);
    invalid(bad);
    bad = fixture4();
    bad[200] ^= 1;
    invalid(bad);
    invalid(Arrays.copyOf(fixture4(), 4997));
    invalid(Arrays.copyOf(fixture4(), 4999));
  }
  @Test
  public void actualCpp42FramesPreserveAllScoreLivesAndTerminalDescriptorCases() throws Exception {
    for (String mode : new String[] {"score", "lives"})
      for (String state : new String[] {"fresh", "stale"})
        for (String suffix : new String[] {"", "-ended"}) {
          byte[] bytes;
          try (java.io.InputStream input = getClass().getResourceAsStream(
                   "/monitor-v3-40-" + mode + "-" + state + suffix + ".hex")) {
            assertNotNull(input);
            bytes = HexFormat.of().parseHex(
                new String(input.readAllBytes(), StandardCharsets.UTF_8).replaceAll("\\s", ""));
          }
          Map<String, Object> data = MonitorWire.decode(bytes), meta = object(data, "meta"),
                              gun = report(data, 0);
          try (java.io.InputStream input = getClass().getResourceAsStream(
                   "/monitor-v3-40-" + mode + "-" + state + suffix + ".json")) {
            assertNotNull(input);
            org.json.JSONObject readable =
                new org.json.JSONObject(new String(input.readAllBytes(), StandardCharsets.UTF_8));
            readable.getJSONObject("meta").put("teamPolicy", "zero-is-solo");
            readable.getJSONObject("arena").put("teamPolicy", "zero-is-solo");
            // Historical 4.2 snapshots predate optional IR repair; normalize it to strict.
            readable.getJSONObject("arena").getJSONObject("rules").put("irCorrection", false).put("unsafeIr", false);
            readable.getJSONObject("arena").getJSONObject("defaults").put("irCorrection", false).put("unsafeIr", false);
            readable.put("setup",
                new org.json.JSONObject()
                    .put("known", false)
                    .put("busy", org.json.JSONObject.NULL)
                    .put("failed", org.json.JSONObject.NULL)
                    .put("errorCode", org.json.JSONObject.NULL)
                    .put("mask", org.json.JSONObject.NULL)
                    .put("requestId", org.json.JSONObject.NULL));
            assertJsonFields(readable, data);
          }
          assertEquals(4994, bytes.length);
          assertEquals(40, ((List<?>) data.get("devices")).size());
          assertEquals("09ffffffffffffff", meta.get("gameId"));
          assertEquals(!suffix.isEmpty(), meta.get("gameEnded"));
          assertEquals(mode, meta.get("mode"));
          assertEquals(true, object(object(data, "arena"), "rules").get("holdToFire"));
          assertEquals(true, object(object(data, "arena"), "rules").get("disableShootingSound"));
          assertEquals(
              true, object(object(data, "arena"), "rules").get("disableKillConfirmationSound"));
          assertEquals(
              false, object(object(data, "arena"), "defaults").get("disableShootingSound"));
          assertEquals(
              false, object(object(data, "arena"), "defaults").get("disableKillConfirmationSound"));
          assertEquals("F4:CF:32:01:02:01", gun.get("factoryMac"));
          assertEquals("fresh".equals(state) ? 0xffffffffL : null, gun.get("shots"));
          assertFalse(gun.containsKey("health"));
          if ("fresh".equals(state) && "lives".equals(mode))
            assertEquals(255, gun.get("lives"));
        }
  }
  private static void seal3(byte[] bytes) {
    u32(bytes, bytes.length - 4, ControlWire.crc(bytes, bytes.length - 4));
  }
  @Test
  public void actualCpp43SnapshotsMatchEveryJavaFieldIncludingSetupAndTeamPolicy()
      throws Exception {
    for (String mode : new String[] {"score", "lives"})
      for (String state : new String[] {"fresh", "stale"})
        for (String suffix : new String[] {"", "-ended"}) {
          String stem = "/monitor-v4-40-" + mode + "-" + state + suffix;
          byte[] bytes;
          try (java.io.InputStream input = getClass().getResourceAsStream(stem + ".hex")) {
            assertNotNull(input);
            bytes = HexFormat.of().parseHex(
                new String(input.readAllBytes(), StandardCharsets.UTF_8).replaceAll("\\s", ""));
          }
          Map<String, Object> data = MonitorWire.decode(bytes);
          try (java.io.InputStream input = getClass().getResourceAsStream(stem + ".json")) {
            assertNotNull(input);
            assertJsonFields(
                new org.json.JSONObject(new String(input.readAllBytes(), StandardCharsets.UTF_8)),
                data);
          }
          assertEquals(4998, bytes.length);
          assertEquals(3, data.get("controlVersion"));
          assertEquals("all-teams", object(data, "meta").get("teamPolicy"));
          assertEquals("all-teams", object(data, "arena").get("teamPolicy"));
          assertEquals(0xffffffffL, object(data, "setup").get("requestId"));
          assertEquals("stale".equals(state), object(data, "setup").get("failed"));
        }
  }
  @Test
  public void v3MaxFrameHasStableIdentityActualSsidsDefaultRulesAndNoHp() throws Exception {
    byte[] bytes = fixture3("fresh");
    Map<String, Object> data = MonitorWire.decode(bytes), gun = report(data, 0);
    assertEquals(4994, bytes.length);
    assertEquals(2, data.get("controlVersion"));
    assertEquals("0900000001000001", object(data, "meta").get("gameId"));
    assertEquals(false, object(data, "meta").get("gameEnded"));
    assertEquals("H".repeat(32), object(data, "home").get("ssid"));
    assertEquals("score", object(object(data, "arena"), "rules").get("mode"));
    assertEquals("lives", object(object(data, "arena"), "defaults").get("mode"));
    assertEquals(0xffffffffL, gun.get("shots"));
    assertEquals(true, gun.get("disabled"));
    assertEquals(false, gun.get("enabled"));
    assertEquals(7, gun.get("cheats"));
    assertFalse(gun.containsKey("health"));
    assertFalse(gun.containsKey("usedBaseReturns"));
    assertFalse(gun.containsKey("rules"));
    assertEquals("F4:CF:32:01:02:01", gun.get("factoryMac"));
    assertEquals(2, report(data, 9).get("sibling"));
    assertEquals("Front", report(data, 9).get("position"));
  }
  @Test
  public void v3StaleInexactAndUnknownDescriptorNeverInventAliveOrAccuracy() throws Exception {
    Map<String, Object> stale = MonitorWire.decode(fixture3("stale"));
    Map<String, Object> gun = report(stale, 0);
    assertNull(gun.get("alive"));
    assertNull(gun.get("playing"));
    assertNull(gun.get("shots"));
    assertNull(gun.get("respawns"));
    assertEquals("Front", report(stale, 9).get("position"));
    byte[] bytes = fixture3("fresh");
    bytes[143] = 0;
    u32(bytes, 152, 0);
    u32(bytes, 156, 0);
    u16(bytes, 160, 0);
    seal3(bytes);
    Map<String, Object> data = MonitorWire.decode(bytes);
    assertNull(object(data, "meta").get("gameEnded"));
    assertNull(object(data, "meta").get("gameId"));
    assertNull(report(data, 0).get("respawns"));
  }
  @Test
  public void v3CorruptionMetadataAndImpossibleLivesFailClosed() throws Exception {
    byte[] original = fixture3("fresh");
    byte[] bad = original.clone();
    bad[200] ^= 1;
    invalid(bad);
    for (int[] change : new int[][] {{143, 4}, {148, 1}, {151, 1}, {164 + 56, 1}, {164 + 10, 8},
             {164 + 88, 255}, {164 + 9 * 96 + 94, 1}, {164 + 10 * 96 + 94, 3}, {142, 1}}) {
      bad = original.clone();
      bad[change[0]] = (byte) change[1];
      seal3(bad);
      invalid(bad);
    }
    invalid(Arrays.copyOf(original, 4993));
    invalid(Arrays.copyOf(original, 4995));
  }
}
