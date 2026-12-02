package com.lasergame.console;

import static org.junit.Assert.*;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class RulePresetsTest {
  @Test public void decoderOptionsPersistWithoutChangingOldPresetDefaults() throws Exception {
    for(int mode=0;mode<=3;mode++){
      Memory storage=new Memory();RulePresets presets=new RulePresets(storage);JSONObject input=preset("ir");
      JSONObject rules=input.getJSONObject("rules").put("irDecoder",mode);
      if(mode==3)rules.put("mode","lives").put("lives",5).put("minutes",0).put("unsafeIr",true);
      presets.change(save(input));JSONObject restored=new RulePresets(storage).read().getJSONArray("presets").getJSONObject(4).getJSONObject("rules");
      assertEquals(mode,restored.optInt("irDecoder",0));if(mode==0)assertFalse(restored.has("irDecoder"));
      assertEquals(mode,GameHistory.rules(rules).optInt("irDecoder",0));
    }
    for(Object mode:new Object[]{-1,4,1.5,"1",JSONObject.NULL}){
      JSONObject input=preset("bad");input.getJSONObject("rules").put("irDecoder",mode);
      assertThrows(Exception.class,()->RulePresets.validate(input));
    }
    JSONObject input=preset("bad");input.getJSONObject("rules").put("irDecoder",3);
    assertThrows(Exception.class,()->RulePresets.validate(input));
  }
  static final class Memory implements RulePresets.Storage {
    byte[] bytes;
    boolean fail;
    int writes;
    public byte[] read() {
      return bytes == null ? null : bytes.clone();
    }
    public void write(byte[] value) throws IOException {
      if (fail)
        throw new IOException("interrupted");
      bytes = value.clone();
      writes++;
    }
  }
  private static JSONObject preset(String id) throws Exception {
    return new JSONObject()
        .put("id", id)
        .put("name", "My game")
        .put("rules",
            GameHistoryTest.result("unused")
                .getJSONObject("rules")
                .put("disableShootingSound", false)
                .put("disableKillConfirmationSound", false));
  }
  private static String save(JSONObject preset) throws Exception {
    return new JSONObject().put("action", "save").put("preset", preset).toString();
  }
  private static String delete(String id) throws Exception {
    return new JSONObject().put("action", "delete").put("id", id).toString();
  }
  @Test
  public void missingFileSeedsFourEditableTemplatesWithoutAnExternalWrite() throws Exception {
    Memory storage = new Memory();
    RulePresets presets = new RulePresets(storage);
    JSONArray items = presets.read().getJSONArray("presets");
    assertEquals(4, items.length());
    assertEquals("classic-score", items.getJSONObject(0).getString("id"));
    JSONObject lives = items.getJSONObject(1).getJSONObject("rules");
    assertEquals("lives", lives.getString("mode"));
    assertEquals(5, lives.getInt("lives"));
    assertEquals(0, lives.getInt("minutes"));
    JSONObject quiet = items.getJSONObject(2).getJSONObject("rules");
    assertTrue(quiet.getBoolean("disableShootingSound"));
    assertTrue(quiet.getBoolean("disableKillConfirmationSound"));
    assertTrue(items.getJSONObject(3).getJSONObject("rules").getBoolean("ammoUnlimited"));
    assertEquals(0, storage.writes);
    items.getJSONObject(0).getJSONObject("rules").put("minutes", 1);
    assertEquals(20,
        presets.read().getJSONArray("presets").getJSONObject(0).getJSONObject("rules").getInt(
            "minutes"));
  }
  @Test
  public void savedAndDeletedRecordsPersistAndDeletedSeedsAreNeverReintroduced() throws Exception {
    Memory storage = new Memory();
    RulePresets presets = new RulePresets(storage);
    presets.change(delete("classic-score"));
    assertEquals(3, new RulePresets(storage).read().getJSONArray("presets").length());
    JSONObject input = preset("last-team").put("name", " New title ");
    presets.change(save(input));
    assertEquals(
        "New title", presets.read().getJSONArray("presets").getJSONObject(0).getString("name"));
    presets.change(delete("last-team"));
    presets.change(delete("quiet-score"));
    presets.change(delete("unlimited-ammo"));
    assertEquals(0, new RulePresets(storage).read().getJSONArray("presets").length());
    assertThrows(IllegalArgumentException.class, () -> presets.change(delete("classic-score")));
  }
  @Test
  public void boundedSchemaStripsExtrasCredentialsAndLeavesPrintableNamesAsPlainText()
      throws Exception {
    Memory storage = new Memory();
    RulePresets presets = new RulePresets(storage);
    JSONObject input = preset("custom").put("name", "<b>Quiet</b>").put("password", "private");
    input.getJSONObject("rules").put("authorization", "private");
    JSONObject data = presets.change(save(input));
    assertEquals("<b>Quiet</b>", data.getJSONArray("presets").getJSONObject(4).getString("name"));
    assertFalse(new String(storage.bytes, StandardCharsets.UTF_8).contains("private"));
    assertEquals(19, data.getJSONArray("presets").getJSONObject(4).getJSONObject("rules").length());
    assertEquals("Équipe",
        RulePresets.validate(preset("unicode").put("name", "\u00a0Équipe\u00a0"))
            .getString("name"));
  }
  @Test
  public void incompleteMalformedAndOutOfRangeRulesFailBeforeWriting() throws Exception {
    Memory storage = new Memory();
    RulePresets presets = new RulePresets(storage);
    for (String key : new String[] {"mode", "minutes", "holdToFire", "disableShootingSound",
             "disableKillConfirmationSound", "killFront"}) {
      JSONObject input = preset("bad");
      input.getJSONObject("rules").remove(key);
      assertThrows(Exception.class, () -> presets.change(save(input)));
    }
    for (Object invalid : new Object[] {"true", 1, JSONObject.NULL}) {
      JSONObject input = preset("bad");
      input.getJSONObject("rules").put("disableKillConfirmationSound", invalid);
      assertThrows(IllegalArgumentException.class, () -> presets.change(save(input)));
    }
    JSONObject input = preset("bad");
    input.getJSONObject("rules").put("fireIntervalMs", 79);
    assertThrows(IllegalArgumentException.class, () -> presets.change(save(input)));
    input.getJSONObject("rules").put("fireIntervalMs", 120).put("killFront", -32769);
    assertThrows(IllegalArgumentException.class, () -> presets.change(save(input)));
    assertEquals(0, storage.writes);
  }
  @Test
  public void oldPresetsRemainStrictAndNewCorrectionAnd80msRulesRoundTrip() throws Exception {
    JSONObject old = RulePresets.validate(preset("old")).getJSONObject("rules");
    assertFalse(old.getBoolean("irCorrection"));
    JSONObject input = preset("new");
    input.getJSONObject("rules").put("irCorrection", true).put("fireIntervalMs", 80);
    JSONObject next = RulePresets.validate(input).getJSONObject("rules");
    assertTrue(next.getBoolean("irCorrection"));
    assertEquals(80, next.getInt("fireIntervalMs"));
    input.getJSONObject("rules").put("irCorrection", "true");
    assertThrows(IllegalArgumentException.class, () -> RulePresets.validate(input));
  }
  @Test public void freshBuiltInPresetsEnableCorrectionWithoutUnsafeReception() throws Exception {
    JSONObject data = new RulePresets(new Memory()).read();
    for (int i = 0; i < data.getJSONArray("presets").length(); i++) {
      JSONObject rules = data.getJSONArray("presets").getJSONObject(i).getJSONObject("rules");
      assertTrue(rules.getBoolean("irCorrection"));
      assertFalse(rules.getBoolean("unsafeIr"));
    }
  }
  @Test public void unsafeReceptionIsLivesOnlyAndPreservedInSavedPresets() throws Exception {
    JSONObject input = preset("unsafe");
    input.getJSONObject("rules").put("unsafeIr", true).put("mode", "lives").put("lives", 5).put("minutes", 0);
    assertTrue(RulePresets.validate(input).getJSONObject("rules").getBoolean("unsafeIr"));
    input.getJSONObject("rules").put("mode", "score").put("minutes", 20);
    assertThrows(IllegalArgumentException.class, () -> RulePresets.validate(input));
  }
  @Test
  public void identifiersNamesCountsAndRequestSizeStayBounded() throws Exception {
    Memory storage = new Memory();
    RulePresets presets = new RulePresets(storage);
    for (String id : new String[] {"", "a".repeat(49), "../other", "a b", "é"})
      assertThrows(IllegalArgumentException.class, () -> presets.change(save(preset(id))));
    for (String name : new String[] {"", " ", "a".repeat(41), "bad\nname", "bad\u007fname"})
      assertThrows(IllegalArgumentException.class,
          () -> presets.change(save(preset("bad").put("name", name))));
    assertThrows(Exception.class, () -> presets.change("{}"));
    assertThrows(IllegalArgumentException.class, () -> presets.change(" ".repeat(2049)));
    assertThrows(IllegalArgumentException.class, () -> presets.change("é".repeat(1025)));
    for (int i = 0; i < 46; i++) presets.change(save(preset("custom-" + i)));
    assertEquals(50, presets.read().getJSONArray("presets").length());
    byte[] saved = storage.bytes.clone();
    assertThrows(IllegalArgumentException.class, () -> presets.change(save(preset("extra"))));
    assertArrayEquals(saved, storage.bytes);
    assertEquals(50, presets.change(save(preset("custom-0"))).getJSONArray("presets").length());
    assertTrue(storage.bytes.length <= RulePresets.MAX_BYTES);
  }
  @Test
  public void corruptFilesAndFailedStorageAreNeverErasedOrReportedSaved() throws Exception {
    Memory storage = new Memory();
    RulePresets presets = new RulePresets(storage);
    presets.change(save(preset("first")));
    byte[] saved = storage.bytes.clone();
    storage.fail = true;
    assertThrows(IOException.class, () -> presets.change(save(preset("second"))));
    assertThrows(IOException.class, () -> presets.change(delete("first")));
    assertArrayEquals(saved, storage.bytes);
    storage.fail = false;
    for (byte[] corrupt : new byte[][] {"not-json".getBytes(StandardCharsets.UTF_8),
             new byte[RulePresets.MAX_BYTES + 1], new byte[] {(byte) 0xff},
             "{\"version\":1,\"presets\":[{},{}]}".getBytes(StandardCharsets.UTF_8)}) {
      storage.bytes = corrupt.clone();
      assertThrows(Exception.class, () -> presets.change(save(preset("valid"))));
      assertArrayEquals(corrupt, storage.bytes);
    }
    JSONObject duplicate =
        new JSONObject()
            .put("version", 1)
            .put("presets", new JSONArray().put(preset("duplicate")).put(preset("duplicate")));
    storage.bytes = duplicate.toString().getBytes(StandardCharsets.UTF_8);
    assertThrows(IllegalArgumentException.class, presets::read);
  }
}
