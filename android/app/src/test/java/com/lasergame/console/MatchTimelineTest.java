package com.lasergame.console;

import static org.junit.Assert.*;
import java.io.IOException;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class MatchTimelineTest {
  static final class Memory implements GameHistory.Storage {
    byte[] bytes;
    boolean fail;
    public byte[] read() { return bytes == null ? null : bytes.clone(); }
    public void write(byte[] next) throws IOException {
      if (fail) throw new IOException("interrupted");
      bytes = next.clone();
    }
  }
  static JSONObject result() throws Exception {
    JSONObject r = GameHistoryTest.result("timeline");
    r.put("endedAt", "2026-12-01T10:00:02.000Z");
    JSONArray ids = new JSONArray();
    JSONArray zero = new JSONArray().put(0), last = new JSONArray().put(2000);
    JSONArray players = r.getJSONArray("players");
    for (int i = 0; i < players.length(); i++) {
      ids.put(players.getJSONObject(i).getInt("id"));
      zero.put(new JSONArray("[1,0,0,0,null,null]"));
      last.put(new JSONArray("[1,-50,1,2,10,null]"));
    }
    return r.put("timeline", new JSONObject().put("version", 1)
        .put("startedAt", "2026-12-01T10:00:00.000Z").put("stepMs", 2000)
        .put("players", ids).put("samples", new JSONArray().put(zero).put(last)));
  }
  @Test public void compactTimelinePersistsAndDoesNotOverwriteEarlierRecording() throws Exception {
    Memory memory = new Memory(); GameHistory history = new GameHistory(memory);
    JSONObject r = result(); r.getJSONObject("timeline").put("password", "private");
    history.append(r.toString());
    JSONObject stored = new GameHistory(memory).read().getJSONArray("games").getJSONObject(0);
    assertFalse(stored.toString().contains("private"));
    assertEquals(2, stored.getJSONObject("timeline").getJSONArray("samples").length());
    r.getJSONObject("timeline").getJSONArray("samples").getJSONArray(1).getJSONArray(1).put(1, 999);
    assertFalse(history.append(r.toString()).getBoolean("saved"));
    assertEquals(-50, history.read().getJSONArray("games").getJSONObject(0)
        .getJSONObject("timeline").getJSONArray("samples").getJSONArray(1).getJSONArray(1).getInt(1));
  }
  @Test public void malformedWidthsIdsNumbersDatesAndExcessSamplesFailBeforeStorage() throws Exception {
    for (int kind = 0; kind < 6; kind++) {
      Memory memory = new Memory(); GameHistory history = new GameHistory(memory);
      JSONObject r = result(), t = r.getJSONObject("timeline");
      if (kind == 0) t.put("players", new JSONArray("[9]"));
      if (kind == 1) t.getJSONArray("samples").getJSONArray(1).put(0, 0);
      if (kind == 2) t.getJSONArray("samples").getJSONArray(0).getJSONArray(1).put(2, -1);
      if (kind == 3) t.getJSONArray("samples").getJSONArray(0).getJSONArray(1).put(6, 0);
      if (kind == 4) t.put("startedAt", "2026-12-02T10:00:00.000Z");
      if (kind == 5) for (int i = 0; i < 121; i++) t.getJSONArray("samples").put(t.getJSONArray("samples").get(0));
      assertThrows(Exception.class, () -> history.append(r.toString()));
      assertNull(memory.bytes);
    }
  }
  @Test public void oldHistoryWithoutTimelinesRemainsReadableAndFailedWritesPreserveIt() throws Exception {
    Memory memory = new Memory(); GameHistory history = new GameHistory(memory);
    JSONObject r = result(); r.remove("timeline"); history.append(r.toString());
    assertFalse(history.read().getJSONArray("games").getJSONObject(0).has("timeline"));
    byte[] previous = memory.bytes.clone(); memory.fail = true;
    assertThrows(IOException.class, () -> history.append(result().toString()));
    assertArrayEquals(previous, memory.bytes);
  }
}
