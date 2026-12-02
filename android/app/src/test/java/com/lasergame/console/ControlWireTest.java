package com.lasergame.console;

import static org.junit.Assert.*;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class ControlWireTest {
  @Test public void irDecoderIsBoundedAndConfirmedReceptionRequiresUnsafeLives() {
    for(int mode=0;mode<=3;mode++){
      byte[] value=rules();value[15]=(byte)mode;
      if(mode==3){value[11]=1;value[13]|=(byte)128;value[14]=0;}
      Map<String,Object> decoded=ControlWire.rules(value,0);
      if(mode==0)assertFalse(decoded.containsKey("irDecoder"));else assertEquals(mode,decoded.get("irDecoder"));
    }
    byte[] value=rules();value[15]=3;invalid(command(4,0,value));
    value[11]=1;value[14]=0;invalid(command(4,0,value));
    value[13]|=(byte)128;assertEquals(3,ControlWire.rules(value,0).get("irDecoder"));
  }
  @Test
  public void selectedStartBindsTheExactParticipantMask() {
    byte[] bytes=command(8,0,new byte[] {1,0,0,18,0});
    assertEquals(8,ControlWire.decode(bytes).operation);
    for(byte[] invalidPayload:new byte[][] {{1,0,0,0,0},{1,0,0,0,2},{2,0,0,18,0},{1,1,0,18,0}})
      invalid(command(8,0,invalidPayload));
    invalid(command(8,2,new byte[] {1,0,0,18,0}));
  }
  @Test
  public void volumeUsesOneScopedByteAndRulesAllowTheIr14Floor() throws Exception {
    ControlWire.Command portable = ControlWire.decode(portable("control44-volume"));
    assertEquals(14, portable.operation);
    assertEquals(2, portable.target);
    assertEquals(0, portable.expectedRevision);
    assertEquals(42, portable.requestId);
    for (int level = 0; level <= 30; level++) {
      byte[] bytes = command(14, 2, new byte[] {(byte) level});
      u32(bytes, 12, 0); crc(bytes);
      assertEquals(14, ControlWire.decode(bytes).operation);
    }
    byte[] bad = command(14, 2, new byte[] {31}); u32(bad, 12, 0); crc(bad); invalid(bad);
    invalid(command(14, 0, new byte[] {22}));
    invalid(command(14, 2, new byte[] {22})); // Expected revision must be zero.
    byte[] fast = rules(); u16(fast, 8, 80);
    assertEquals(80, ControlWire.rules(fast, 0).get("fireIntervalMs"));
  }
  private byte[] portable(String name) throws Exception {
    try (java.io.InputStream input = getClass().getResourceAsStream("/" + name + ".hex")) {
      assertNotNull(input);
      return HexFormat.of().parseHex(
          new String(input.readAllBytes(), StandardCharsets.UTF_8).replaceAll("\\s", ""));
    }
  }
  private static void u16(byte[] bytes, int at, int value) {
    bytes[at] = (byte) value;
    bytes[at + 1] = (byte) (value >>> 8);
  }
  private static void u32(byte[] bytes, int at, long value) {
    for (int i = 0; i < 4; i++) bytes[at + i] = (byte) (value >>> (8 * i));
  }
  private static void crc(byte[] bytes) {
    u32(bytes, bytes.length - 4, ControlWire.crc(bytes, bytes.length - 4));
  }
  private static byte[] command(int operation, int target, byte[] payload) {
    byte[] bytes = new byte[payload.length + 25];
    bytes[0] = 'L';
    bytes[1] = 'G';
    bytes[2] = 'C';
    bytes[3] = 3;
    u32(bytes, 4, 0xffffffffL);
    bytes[8] = (byte) operation;
    bytes[9] = (byte) target;
    u16(bytes, 10, payload.length);
    u32(bytes, 12, 0x80000001L);
    bytes[16] = 5;
    u32(bytes, 17, 0x80000002L);
    System.arraycopy(payload, 0, bytes, ControlWire.HEADER_BYTES, payload.length);
    crc(bytes);
    return bytes;
  }
  private static byte[] ack(int status, int code) {
    byte[] bytes = new byte[20];
    bytes[0] = 'L';
    bytes[1] = 'G';
    bytes[2] = 'A';
    bytes[3] = 3;
    u32(bytes, 4, 0xffffffffL);
    u16(bytes, 8, status);
    u16(bytes, 10, code);
    u32(bytes, 12, 0xffffffffL);
    crc(bytes);
    return bytes;
  }
  static byte[] rules41() {
    byte[] bytes = new byte[32];
    u32(bytes, 0, 8000);
    u32(bytes, 4, 2000);
    u16(bytes, 8, 100);
    bytes[10] = 40;
    bytes[11] = 1;
    bytes[12] = 3;
    bytes[13] = (byte) 255;
    bytes[14] = 20;
    bytes[15] = 3;
    u16(bytes, 20, 100);
    u16(bytes, 22, 100);
    return bytes;
  }
  static byte[] rules() {
    byte[] bytes = new byte[32];
    u32(bytes, 0, 8000);
    u32(bytes, 4, 2000);
    u16(bytes, 8, 120);
    bytes[10] = 40;
    bytes[11] = 0;
    bytes[12] = (byte) 255;
    bytes[13] = 3;
    bytes[14] = 20;
    u16(bytes, 16, 100);
    u16(bytes, 18, 100);
    u16(bytes, 20, -50);
    u16(bytes, 22, -50);
    return bytes;
  }
  private static void invalid(byte[] bytes) {
    assertThrows(IllegalArgumentException.class, () -> ControlWire.decode(bytes));
  }
  @Test
  public void crcAndRequestFieldsMatchTheWireWidths() {
    assertEquals(0xcbf43926L, ControlWire.crc("123456789".getBytes(StandardCharsets.US_ASCII), 9));
    byte[] bytes = command(2, 9, new byte[] {7});
    ControlWire.Command decoded = ControlWire.decode(bytes);
    assertEquals(0xffffffffL, decoded.requestId);
    assertEquals(0x80000001L, decoded.expectedRevision);
    assertEquals(2, decoded.operation);
    assertEquals(9, decoded.target);
    assertEquals(5, decoded.expectedMainId);
    assertEquals(0x80000002L, decoded.expectedMainTerm);
    bytes[ControlWire.HEADER_BYTES] = 0;
    assertEquals(7, decoded.bytes[ControlWire.HEADER_BYTES]);
    ControlWire.Command base64 =
        ControlWire.base64(Base64.getEncoder().encodeToString(decoded.bytes));
    assertArrayEquals(decoded.bytes, base64.bytes);
  }
  @Test
  public void allSupportedOpcodesAcceptOnlyTheirRoleAndShape() {
    byte[] name = new byte[8];
    System.arraycopy("MICHAEL".getBytes(StandardCharsets.US_ASCII), 0, name, 0, 7);
    byte[] team = new byte[12];
    System.arraycopy(name, 0, team, 0, 8);
    team[8] = (byte) 255;
    byte[] mapping = new byte[29];
    for (int i = 1; i <= 28; i++) mapping[i] = (byte) i;
    byte[][] payloads = {name, new byte[] {7}, team, rules(), new byte[4], new byte[] {1, 0, 0},
        new byte[] {7}, new byte[] {2, 0, 0}, new byte[] {28}, mapping, rules(), new byte[0]};
    int[] targets = {9, 9, 7, 0, 0, 9, 9, 0, 9, 9, 0, 0};
    for (int operation = 1; operation <= 12; operation++) {
      assertEquals(operation,
          ControlWire.decode(command(operation, targets[operation - 1], payloads[operation - 1]))
              .operation);
      invalid(command(operation, targets[operation - 1],
          Arrays.copyOf(payloads[operation - 1], payloads[operation - 1].length + 1)));
    }
    invalid(command(1, 0, name));
    invalid(command(1, 10, name));
    invalid(command(3, 8, team));
    invalid(command(4, 1, rules()));
    invalid(command(11, 0, new byte[0]));
  }
  @Test
  public void corruptedTruncatedTrailingAndZeroRequestsAreRejected() {
    byte[] bytes = command(4, 0, rules());
    invalid(null);
    for (int length = 0; length < bytes.length; length++) invalid(Arrays.copyOf(bytes, length));
    invalid(Arrays.copyOf(bytes, bytes.length + 1));
    invalid(new byte[149]);
    for (int at : new int[] {0, 1, 2, 3, 4, 8, 9, 10, 12, 16, bytes.length - 1}) {
      byte[] corrupted = bytes.clone();
      corrupted[at] ^= 1;
      invalid(corrupted);
    }
    bytes = command(2, 1, new byte[] {0});
    u32(bytes, 4, 0);
    crc(bytes);
    invalid(bytes);
    bytes = command(2, 1, new byte[] {0});
    bytes[3] = '1';
    crc(bytes);
    invalid(bytes);
  }
  @Test
  public void namesTeamsAndRulesHaveTheirOwnSemanticValidation() {
    byte[] name = new byte[8];
    name[0] = 'A';
    assertEquals("A", ControlWire.name(name, 0));
    invalid(command(1, 1, new byte[8]));
    Arrays.fill(name, (byte) 'A');
    invalid(command(1, 1, name));
    name = new byte[] {'a', 0, 0, 0, 0, 0, 0, 0};
    invalid(command(1, 1, name));
    name = new byte[] {'A', 0, 'B', 0, 0, 0, 0, 0};
    invalid(command(1, 1, name));
    byte[] team = new byte[12];
    team[0] = 'A';
    team[11] = 2;
    invalid(command(3, 0, team));
    for (int[] change :
        new int[][] {{10, 0}, {10, 100}, {11, 2}, {13, 128}, {14, 0}, {15, 4}, {24, 1}, {31, 1}}) {
      byte[] rules = rules();
      rules[change[0]] = (byte) change[1];
      invalid(command(4, 0, rules));
    }
    byte[] rules = rules();
    u32(rules, 0, 600001);
    invalid(command(4, 0, rules));
    rules = rules();
    u32(rules, 4, 99);
    invalid(command(4, 0, rules));
    rules = rules();
    u16(rules, 8, 79);
    invalid(command(4, 0, rules));
    rules = rules();
    u16(rules, 16, -32768);
    u16(rules, 18, 32767);
    Map<String, Object> decoded = ControlWire.rules(rules, 0);
    assertEquals(-32768, decoded.get("killFront"));
    assertEquals(32767, decoded.get("killBack"));
  }
  @Test
  public void soundOptOutBitsAreIndependentAndLegacyRulesDoNotGainFields() {
    for (int flags = 0; flags < 64; flags++) {
      byte[] bytes = rules();
      bytes[13] = (byte) flags;
      Map<String, Object> decoded = ControlWire.rules(bytes, 0);
      assertEquals((flags & 8) != 0, decoded.get("holdToFire"));
      assertEquals((flags & 16) != 0, decoded.get("disableShootingSound"));
      assertEquals((flags & 32) != 0, decoded.get("disableKillConfirmationSound"));
      assertEquals(4, ControlWire.decode(command(4, 0, bytes)).operation);
    }
    Map<String, Object> old = ControlWire.rules41(rules41(), 0);
    assertFalse(old.containsKey("holdToFire"));
    assertFalse(old.containsKey("disableShootingSound"));
    assertFalse(old.containsKey("disableKillConfirmationSound"));
  }
  @Test
  public void actionsCheatsSoundsAndMappingsRejectUnknownValues() {
    invalid(command(2, 1, new byte[] {8}));
    invalid(command(6, 1, new byte[] {0, 0, 0}));
    invalid(command(6, 1, new byte[] {12, 0, 0}));
    invalid(command(7, 1, new byte[] {8}));
    invalid(command(8, 0, new byte[] {7, 0, 0}));
    invalid(command(9, 1, new byte[] {0}));
    invalid(command(9, 1, new byte[] {29}));
    byte[] mapping = new byte[29];
    mapping[0] = 1;
    for (int i = 1; i <= 28; i++) mapping[i] = (byte) ((i + 2) % 28 + 1);
    assertEquals(10, ControlWire.decode(command(10, 1, mapping)).operation);
    mapping[10] = mapping[9];
    invalid(command(10, 1, mapping));
    mapping[0] = 2;
    invalid(command(10, 1, mapping));
  }
  @Test
  public void acknowledgementsBindRequestHttpStatusCrcAndErrorCodes() {
    Map<String, Object> accepted = ControlWire.ack(ack(202, 0), 202, 0xffffffffL);
    assertEquals(true, accepted.get("queued"));
    assertEquals(0xffffffffL, accepted.get("revision"));
    assertFalse(accepted.containsKey("error"));
    for (int code = 1; code <= 8; code++) {
      Map<String, Object> error = ControlWire.ack(ack(409, code), 409, 0xffffffffL);
      assertEquals(false, error.get("queued"));
      assertEquals(code, error.get("code"));
      assertTrue(error.containsKey("error"));
    }
    assertThrows(
        IllegalArgumentException.class, () -> ControlWire.ack(ack(202, 0), 200, 0xffffffffL));
    assertThrows(IllegalArgumentException.class, () -> ControlWire.ack(ack(202, 0), 202, 1));
    assertThrows(
        IllegalArgumentException.class, () -> ControlWire.ack(ack(202, 9), 202, 0xffffffffL));
    byte[] damaged = ack(202, 0);
    damaged[12] ^= 1;
    assertThrows(IllegalArgumentException.class, () -> ControlWire.ack(damaged, 202, 0xffffffffL));
    assertThrows(
        IllegalArgumentException.class, () -> ControlWire.ack(new byte[21], 202, 0xffffffffL));
  }
  @Test
  public void base64InputIsBoundedBeforeAllocationAndNeverAnArbitraryUrl() {
    for (String text : new String[] {"http://192.168.4.1", " ", "***=", "A===", "A".repeat(204)})
      assertThrows(IllegalArgumentException.class, () -> ControlWire.base64(text));
    assertThrows(IllegalArgumentException.class, () -> ControlWire.base64(null));
  }
  @Test
  public void immutableCapabilityProofCannotAuthorizeAChangedNetworkGeneration() {
    ControlWire.Proof proof = new ControlWire.Proof(10, true, 5, 42);
    assertTrue(proof.allows(10));
    assertFalse(proof.allows(11));
    assertFalse(new ControlWire.Proof(10, false).allows(10));
    assertFalse(new ControlWire.Proof(-1, false).allows(-1));
    GameLink<String> link = new GameLink<>();
    GameLink.Ticket<String> first = link.select("wifi", "http://192.168.1.99", 9);
    assertTrue(link.confirm(first, 9));
    ControlWire.Proof route = new ControlWire.Proof(first.generation, true, 5, 42);
    GameLink.Ticket<String> second = link.select("wifi", "http://192.168.1.98", 9);
    assertFalse(route.allows(second.generation));
    assertFalse(link.current(first));
  }
  @Test
  public void queuedProofPinsMainAndTermWithoutRejectingAnOrdinaryHeartbeat() {
    ControlWire.Proof captured = new ControlWire.Proof(10, true, 5, 42);
    assertTrue(captured.sameAuthority(new ControlWire.Proof(10, true, 5, 42)));
    assertFalse(captured.sameAuthority(new ControlWire.Proof(10, true, 6, 42)));
    assertFalse(captured.sameAuthority(new ControlWire.Proof(10, true, 5, 43)));
    assertFalse(captured.sameAuthority(new ControlWire.Proof(11, true, 5, 42)));
    assertFalse(captured.sameAuthority(new ControlWire.Proof(10, false, 5, 42)));
    assertTrue(captured.matches(10, 5, 42));
    assertFalse(captured.matches(10, 5, 43));
    assertFalse(new ControlWire.Proof(10, true).allows(10));
    assertTrue(ControlWire.Proof.snapshot(10, true, 5, 0xffffffffL).matches(10, 5, 0xffffffffL));
    for (Object term : new Object[] {"42", 0, -1, 1.5, 0x100000000L, true})
      assertFalse(ControlWire.Proof.snapshot(10, true, 5, term).allows(10));
    assertFalse(ControlWire.Proof.snapshot(10, true, "5", 42).allows(10));
  }
  @Test
  public void controlHeaderRequiresExplicitCallerAuthorityAndRejectsOldUnscopedV3() {
    for (int main : new int[] {0, 10, 255}) {
      byte[] bad = command(2, 1, new byte[] {0});
      bad[16] = (byte) main;
      crc(bad);
      invalid(bad);
    }
    byte[] bad = command(2, 1, new byte[] {0});
    u32(bad, 17, 0);
    crc(bad);
    invalid(bad);
    byte[] scoped = command(4, 0, rules()), old = new byte[scoped.length - 5];
    System.arraycopy(scoped, 0, old, 0, 16);
    System.arraycopy(scoped, 21, old, 16, scoped.length - 21);
    crc(old);
    invalid(old);
    ControlWire.Command command = ControlWire.decode(
        command(13, 0, new byte[] {(byte) 0xdf, 1, 0, 1, 2, 3, 4, (byte) 255, 5, 6, 7}));
    assertFalse(new ControlWire.Proof(1, true, 5, 0x80000003L)
            .matches(1, command.expectedMainId, command.expectedMainTerm));
  }
  @Test
  public void actualCppScopedTeamZeroAndFfaFramesAndAcksMatchJava() throws Exception {
    String[] kinds = {"team0", "ffa"};
    long[] requests = {0x10203040L, 0x55667788L};
    for (int i = 0; i < kinds.length; i++) {
      ControlWire.Command command = ControlWire.decode(portable("control-v3-" + kinds[i]));
      assertEquals(requests[i], command.requestId);
      assertEquals(7, command.expectedRevision);
      assertEquals(9, command.expectedMainId);
      assertEquals(0x01020304L, command.expectedMainTerm);
      assertEquals(i == 0 ? 2 : 13, command.operation);
      assertEquals(i == 0 ? 1 : 0, command.target);
      assertEquals(i == 0 ? 26 : 36, command.bytes.length);
      if (i == 0)
        assertEquals(0, command.bytes[21]);
      else
        assertEquals(479, ControlWire.u16(command.bytes, 21));
      Map<String, Object> ack = ControlWire.ack(portable("ack-v3-" + kinds[i]), 202, requests[i]);
      assertEquals(3, ack.get("version"));
      assertEquals((long) i + 9, ack.get("revision"));
    }
  }
  @Test
  public void liveProofRequiresReadyMainAndAFreshCompatibleMainWhenFollowing() throws Exception {
    JSONObject data = new JSONObject()
                          .put("controlVersion", 4)
                          .put("firmware", "4.8")
                          .put("mainReady", true)
                          .put("hostPlayer", 9)
                          .put("mainPlayer", 9)
                          .put("mainTerm", 42)
                          .put("arena", new JSONObject().put("teamPolicy", "all-teams").put("names",new JSONArray(java.util.Collections.nCopies(15,"PLAYER"))).put("teams",new JSONArray(java.util.Collections.nCopies(16,new JSONObject()))))
                          .put("meta", new JSONObject().put("teamPolicy", "zero-is-solo"));
    assertTrue(ControlWire.Proof.report(10, data).matches(10, 9, 42));
    for (Object ready : new Object[] {false, "true", JSONObject.NULL}) {
      JSONObject bad = new JSONObject(data.toString()).put("mainReady", ready);
      assertFalse(ControlWire.Proof.report(10, bad).allows(10));
    }
    data.put("hostPlayer", 1);
    assertFalse(ControlWire.Proof.report(10, data).allows(10));
    JSONObject main = new JSONObject()
                          .put("kind", "gun")
                          .put("id", 9)
                          .put("online", true)
                          .put("statusFresh", true)
                          .put("protocol", 5)
                          .put("firmwareCode", 408);
    data.put("devices", new JSONArray().put(main));
    assertTrue(ControlWire.Proof.report(10, data).allows(10));
    for (String key : new String[] {"online", "statusFresh", "firmwareCode", "protocol"}) {
      JSONObject old = new JSONObject(main.toString())
                           .put(key,
                               key.equals("firmwareCode")   ? 407
                                   : key.equals("protocol") ? 4
                                                            : false);
      data.put("devices", new JSONArray().put(old));
      assertFalse(ControlWire.Proof.report(10, data).allows(10));
    }
    main.put("firmwareCode", "403");
    data.put("devices", new JSONArray().put(main));
    assertFalse(ControlWire.Proof.report(10, data).allows(10));
  }
  @Test
  public void legacyBaseReturnCanNeverBeInterpretedAs42AdminKill() {
    byte[] legacy = command(6, 1, new byte[] {4, 0, 0});
    legacy[3] = 1;
    crc(legacy);
    invalid(legacy);
    assertEquals(6, ControlWire.decode(command(6, 1, new byte[] {4, 0, 0})).operation);
  }
  @Test
  public void legacyNumericVersionsAreReadOnlyAndFfaRequiresEightUniqueSelectedTeams() {
    for (int version : new int[] {1, 2}) {
      byte[] old = command(2, 1, new byte[] {0});
      old[3] = (byte) version;
      crc(old);
      invalid(old);
      byte[] reply = ack(200, 0);
      reply[3] = (byte) version;
      crc(reply);
      assertEquals(version,ControlWire.ack(reply,200,0xffffffffL).get("version"));
      assertThrows(IllegalArgumentException.class, () -> ControlWire.ack(reply, 200, 0xffffffffL,4));
    }
    byte[] ffa = {(byte) 0xdf, 1, 0, 1, 2, 3, 4, (byte) 255, 5, 6, 7};
    assertEquals(13, ControlWire.decode(command(13, 0, ffa)).operation);
    invalid(command(13, 1, ffa));
    invalid(command(13, 0, Arrays.copyOf(ffa, 10)));
    for (int[] change : new int[][] {{0, 0}, {1, 2}, {2, 8}, {3, 0}, {7, 5}}) {
      byte[] bad = ffa.clone();
      bad[change[0]] = (byte) change[1];
      invalid(command(13, 0, bad));
    }
    byte[] ninth = ffa.clone();
    ninth[0] = (byte) 255;
    ninth[7] = 0;
    invalid(command(13, 0, ninth));
    Map<String, Object> noOp = ControlWire.ack(ack(200, 0), 200, 0xffffffffL);
    assertEquals(3, noOp.get("version"));
    assertEquals(false, noOp.get("queued"));
  }
}
