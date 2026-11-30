package com.lasergame.console;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Cached diagnostics only: no network access, credentials, or inferred factory identities. */
final class DebugCache {
  private static final Set<String> STRINGS =
      Set.of("kind", "mac", "factoryMac", "position", "name", "teamName", "color");
  private static final Set<String> FIELDS = Set.of("kind", "id", "mac", "factoryMac", "sibling",
      "position", "gun", "online", "age", "hue", "protocol", "match", "statusFresh", "updateReady",
      "sharedUpdateReady", "controlReady", "firmwareCode", "uptime", "rx", "drops", "heap", "gap",
      "team", "remainingMs", "front", "back", "playing", "alive", "lights", "ammo", "respawns",
      "respawnsUnlimited", "score", "kills", "deaths", "scoreFresh", "actionKnown", "actionFresh",
      "ammoMax", "actionMs", "reloading", "teamConfirmed", "hasSavedKit", "clockEpoch", "name",
      "teamName", "color", "cheats", "disabled", "paused", "enabled", "adminRevision", "shots",
      "shotsKnown", "lives", "health");
  private JSONArray inventory = new JSONArray();
  private final LinkedHashMap<String, JSONObject> events = new LinkedHashMap<>();
  private String capturedAt;

  synchronized void update(JSONObject snapshot, String at) throws Exception {
    JSONArray input = snapshot.getJSONArray("devices"), next = new JSONArray();
    if (input.length() > 40)
      throw new IllegalArgumentException("Too many diagnostic devices");
    for (int i = 0; i < input.length(); i++) {
      JSONObject device = input.getJSONObject(i);
      String kind = device.getString("kind"), mac = device.getString("mac");
      int id = device.getInt("id");
      if (!ApiPolicy.device(kind, id, mac))
        throw new IllegalArgumentException("Invalid diagnostic identity");
      JSONObject safe = new JSONObject();
      for (String key : FIELDS) {
        if (!device.has(key))
          continue;
        Object value = device.opt(key);
        if (value == JSONObject.NULL
            || (STRINGS.contains(key) ? safeString(key, value)
                                      : value instanceof Number || value instanceof Boolean))
          safe.put(key, value);
      }
      JSONObject revisions = device.optJSONObject("setupRevs");
      if (revisions != null) {
        JSONObject safeRevisions = new JSONObject();
        for (String key : new String[] {"names", "teams", "rules", "defaults"})
          if (revisions.opt(key) instanceof Number)
            safeRevisions.put(key, revisions.opt(key));
        safe.put("setupRevs", safeRevisions);
      }
      next.put(safe);
    }
    JSONArray incoming = snapshot.optJSONArray("events");
    if (incoming != null)
      for (int i = 0; i < incoming.length() && i < 20; i++) {
        JSONObject event = incoming.getJSONObject(i), safe = new JSONObject();
        Object from = event.opt("from");
        if (!(from instanceof String)
            || !((String) from).matches("[0-9a-fA-F]{2}(?::[0-9a-fA-F]{2}){5}"))
          continue;
        safe.put("from", from);
        boolean valid = true;
        for (String key : new String[] {"at", "id", "match", "value", "term"}) {
          Object value = event.opt(key);
          if (!(value instanceof Number) || !Double.isFinite(((Number) value).doubleValue())) {
            valid = false;
            break;
          }
          safe.put(key, value);
        }
        if (valid)
          events.put(safe.toString(), safe);
      }
    while (events.size() > 200) events.remove(events.keySet().iterator().next());
    inventory = next;
    capturedAt = at;
  }

  synchronized JSONObject read(String kind, JSONObject source) throws Exception {
    JSONObject result = new JSONObject()
                            .put("capturedAt", capturedAt == null ? JSONObject.NULL : capturedAt)
                            .put("source", source);
    if (kind.equals("inventory") || kind.equals("bundle"))
      result.put("inventory", new JSONArray(inventory.toString()));
    if (kind.equals("log") || kind.equals("bundle")) {
      List<JSONObject> log = new ArrayList<>(events.values());
      java.util.Collections.reverse(log);
      result.put("log", new JSONArray(log));
    }
    if (kind.equals("bundle"))
      result.put("version", 1);
    return result;
  }
  private static boolean safeString(String key, Object value) {
    if (!(value instanceof String))
      return false;
    String text = (String) value;
    if (key.equals("mac") || key.equals("factoryMac"))
      return text.matches("[0-9a-fA-F]{2}(?::[0-9a-fA-F]{2}){5}");
    if (key.equals("position"))
      return text.equals("Front") || text.equals("Back");
    if (key.equals("name") || key.equals("teamName"))
      return text.matches("[A-Z0-9 _-]{1,7}");
    if (key.equals("color"))
      return text.matches("#[0-9a-fA-F]{6}");
    return key.equals("kind") && (text.equals("gun") || text.equals("target"));
  }
}
