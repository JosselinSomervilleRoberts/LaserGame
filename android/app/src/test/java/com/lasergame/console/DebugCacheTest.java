package com.lasergame.console;
import static org.junit.Assert.*;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class DebugCacheTest {
  @Test
  public void cachedInventoryAndLogsNeverCarryCredentialsOrInventFactoryMac() throws Exception {
    DebugCache cache = new DebugCache();
    JSONObject source = new JSONObject().put("mode", "home").put("route", JSONObject.NULL);
    JSONObject device =
        new JSONObject()
            .put("kind", "gun")
            .put("id", 5)
            .put("mac", "32:32:32:32:32:05")
            .put("factoryMac", JSONObject.NULL)
            .put("online", false)
            .put("score", JSONObject.NULL)
            .put("password", "private")
            .put("setupRevs", new JSONObject().put("rules", 1).put("secret", "private"));
    JSONObject event = new JSONObject()
                           .put("from", "32:32:32:32:32:05")
                           .put("at", 1)
                           .put("id", 70)
                           .put("match", 0)
                           .put("value", 1)
                           .put("term", 0)
                           .put("authorization", "private");
    JSONObject snapshot = new JSONObject()
                              .put("devices", new JSONArray().put(device))
                              .put("events", new JSONArray().put(event));
    cache.update(snapshot, "2026-11-30T12:00:00Z");
    cache.update(snapshot, "2026-11-30T12:00:01Z");
    JSONObject bundle = cache.read("bundle", source);
    assertEquals(1, bundle.getJSONArray("log").length());
    assertEquals(1, bundle.getInt("version"));
    assertFalse(bundle.toString().contains("private"));
    assertTrue(bundle.getJSONArray("inventory").getJSONObject(0).isNull("factoryMac"));
    assertFalse(bundle.getJSONArray("inventory").getJSONObject(0).getBoolean("online"));
  }
}
