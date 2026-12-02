package com.lasergame.console;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Editable local rule templates. Saving a template never sends a game command. */
final class RulePresets {
  static final int MAX_PRESETS = 50, MAX_BYTES = 128 * 1024, MAX_REQUEST = 2048;
  interface Storage {
    byte[] read() throws IOException;
    void write(byte[] bytes) throws IOException;
  }
  private final Storage storage;
  RulePresets(Storage storage) {
    this.storage = storage;
  }

  synchronized JSONObject read() throws Exception {
    byte[] bytes = storage.read();
    if (bytes == null)
      return defaults();
    require(bytes.length <= MAX_BYTES, "Presets exceed 128 KiB");
    String text = StandardCharsets.UTF_8.newDecoder()
                      .onMalformedInput(CodingErrorAction.REPORT)
                      .onUnmappableCharacter(CodingErrorAction.REPORT)
                      .decode(ByteBuffer.wrap(bytes))
                      .toString();
    JSONObject data = new JSONObject(text);
    Object version = data.opt("version");
    require(version instanceof Number && ((Number) version).doubleValue() == 1,
        "Invalid presets version");
    JSONArray source = data.getJSONArray("presets");
    require(source.length() <= MAX_PRESETS, "At most 50 presets can be saved");
    List<JSONObject> records = new ArrayList<>();
    Set<String> ids = new HashSet<>();
    for (int i = 0; i < source.length(); i++) {
      JSONObject preset = validate(source.getJSONObject(i));
      require(ids.add(preset.getString("id")), "Duplicate preset IDs");
      records.add(preset);
    }
    return document(records);
  }

  synchronized JSONObject change(String body) throws Exception {
    require(body != null && body.length() <= MAX_REQUEST
            && body.getBytes(StandardCharsets.UTF_8).length <= MAX_REQUEST,
        "Preset request exceeds 2 KiB");
    JSONObject input = new JSONObject(body);
    Object action = input.opt("action");
    require("save".equals(action) || "delete".equals(action), "Unknown preset action");
    JSONObject data = read();
    List<JSONObject> records = new ArrayList<>();
    JSONArray existing = data.getJSONArray("presets");
    for (int i = 0; i < existing.length(); i++) records.add(existing.getJSONObject(i));
    JSONObject preset = "save".equals(action) ? validate(input.getJSONObject("preset")) : null;
    String id = id(preset == null ? input : preset);
    int index = -1;
    for (int i = 0; i < records.size(); i++)
      if (records.get(i).getString("id").equals(id))
        index = i;
    if (preset != null) {
      require(index >= 0 || records.size() < MAX_PRESETS, "At most 50 presets can be saved");
      if (index >= 0)
        records.set(index, preset);
      else
        records.add(preset);
    } else {
      require(index >= 0, "Preset no longer exists");
      records.remove(index);
    }
    JSONObject next = document(records);
    byte[] bytes = next.toString().getBytes(StandardCharsets.UTF_8);
    require(bytes.length <= MAX_BYTES, "Presets exceed 128 KiB");
    storage.write(bytes); // No cached state changes unless the atomic write completes.
    return next;
  }

  static JSONObject validate(JSONObject input) throws Exception {
    String id = id(input);
    Object raw = input.opt("name");
    require(raw instanceof String, "Use a preset name of 1–40 characters");
    String name = (String) raw;
    require(name.length() <= 40 && !name.matches("(?s).*[\\x00-\\x1f\\x7f].*"),
        "Use a preset name of 1–40 characters");
    name = name.replaceAll("^[\\s\\p{Z}\\uFEFF]+|[\\s\\p{Z}\\uFEFF]+$", "");
    require(!name.isEmpty(), "Use a preset name of 1–40 characters");
    JSONObject rules = input.getJSONObject("rules");
    // New saves require the entire rules schema; migration is only for old game history.
    for (String flag : new String[] {"disableShootingSound", "disableKillConfirmationSound"})
      require(rules.opt(flag) instanceof Boolean, "Invalid preset rules");
    return new JSONObject().put("id", id).put("name", name).put("rules", normalizeRules(rules));
  }

  private static JSONObject normalizeRules(JSONObject input) throws Exception {
    JSONObject rules = GameHistory.rules(input);
    // Validate JSON before narrowing, then round-trip the complete 32-byte protocol payload.
    ByteBuffer wire = ByteBuffer.allocate(32).order(ByteOrder.LITTLE_ENDIAN);
    wire.putInt(0, rules.getInt("respawnMs"));
    wire.putInt(4, rules.getInt("reloadMs"));
    wire.putShort(8, (short) rules.getInt("fireIntervalMs"));
    wire.put(10, (byte) rules.getInt("ammoMax"));
    wire.put(11, (byte) (rules.getString("mode").equals("lives") ? 1 : 0));
    wire.put(12, (byte) rules.getInt("lives"));
    String[] flags = {"lights", "friendlyFire", "ammoUnlimited", "holdToFire",
        "disableShootingSound", "disableKillConfirmationSound", "irCorrection", "unsafeIr"};
    int mask = 0;
    for (int i = 0; i < flags.length; i++)
      if (rules.getBoolean(flags[i]))
        mask |= 1 << i;
    wire.put(13, (byte) mask);
    wire.put(14, (byte) rules.getInt("minutes"));
    wire.put(15, (byte) rules.optInt("irDecoder",0));
    String[] scores = {"killFront", "killBack", "deathFront", "deathBack"};
    for (int i = 0; i < scores.length; i++)
      wire.putShort(16 + 2 * i, (short) rules.getInt(scores[i]));
    return new JSONObject(ControlWire.rules(wire.array(), 0));
  }

  private static String id(JSONObject value) {
    Object id = value.opt("id");
    require(
        id instanceof String && ((String) id).matches("[a-zA-Z0-9_-]{1,48}"), "Invalid preset ID");
    return (String) id;
  }
  private static JSONObject document(List<JSONObject> records) throws Exception {
    return new JSONObject().put("version", 1).put("presets", new JSONArray(records));
  }
  private static JSONObject defaults() throws Exception {
    JSONObject score = new JSONObject()
                           .put("mode", "score")
                           .put("respawnMs", 8000)
                           .put("reloadMs", 2000)
                           .put("fireIntervalMs", 120)
                           .put("ammoMax", 40)
                           .put("lives", 255)
                           .put("minutes", 20)
                           .put("lights", true)
                           .put("friendlyFire", true)
                           .put("ammoUnlimited", false)
                           .put("holdToFire", false)
                           .put("disableShootingSound", false)
                           .put("disableKillConfirmationSound", false)
                           .put("irCorrection", true)
                           .put("unsafeIr", false)
                           .put("killFront", 100)
                           .put("killBack", 100)
                           .put("deathFront", -50)
                           .put("deathBack", -50);
    return document(List.of(new JSONObject()
                                .put("id", "classic-score")
                                .put("name", "Classic score")
                                .put("rules", score),
        new JSONObject()
            .put("id", "last-team")
            .put("name", "Last team standing")
            .put("rules",
                new JSONObject(score.toString())
                    .put("mode", "lives")
                    .put("lives", 5)
                    .put("minutes", 0)),
        new JSONObject()
            .put("id", "quiet-score")
            .put("name", "Quiet score")
            .put("rules",
                new JSONObject(score.toString())
                    .put("disableShootingSound", true)
                    .put("disableKillConfirmationSound", true)),
        new JSONObject()
            .put("id", "unlimited-ammo")
            .put("name", "Unlimited ammo")
            .put("rules", new JSONObject(score.toString()).put("ammoUnlimited", true))));
  }
  private static void require(boolean value, String message) {
    if (!value)
      throw new IllegalArgumentException(message);
  }
}
