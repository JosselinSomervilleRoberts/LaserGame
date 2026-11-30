package com.lasergame.console;

import static org.junit.Assert.*;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class GameHistoryTest {
  static JSONObject result(String id) throws Exception {
    JSONObject rules = new JSONObject()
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
                           .put("killFront", 100)
                           .put("killBack", 100)
                           .put("deathFront", -50)
                           .put("deathBack", -50);
    JSONArray teams = new JSONArray();
    String[] names = {"SOLO", "RED", "BLUE", "GREEN", "YELLOW", "PURPLE", "ORANGE", "CYAN"};
    for (int i = 0; i < 8; i++)
      teams.put(new JSONObject()
              .put("id", i)
              .put("name", names[i])
              .put("color", "#112233")
              .put("lightsOff", false));
    JSONObject player = new JSONObject()
                            .put("id", 1)
                            .put("name", "MICHAEL")
                            .put("team", 0)
                            .put("score", 100)
                            .put("kills", 1)
                            .put("deaths", 0)
                            .put("shots", JSONObject.NULL)
                            .put("lives", JSONObject.NULL)
                            .put("alive", true)
                            .put("enabled", true);
    return new JSONObject()
        .put("version", 1)
        .put("id", id)
        .put("match", 7)
        .put("mode", "score")
        .put("demo", false)
        .put("startedAt", JSONObject.NULL)
        .put("endedAt", "2026-11-30T12:00:00.000Z")
        .put("outcomeComplete", true)
        .put("statsComplete", false)
        .put("rules", rules)
        .put("teams", teams)
        .put("players", new JSONArray().put(player))
        .put("winner", new JSONObject().put("kind", "player").put("id", 1));
  }
  @Test
  public void oldLocalRulesKeepSoundsEnabledButMalformedOptOutsAreRejected() throws Exception {
    JSONObject game = result("old");
    JSONObject rules = GameHistory.validate(game).getJSONObject("rules");
    assertFalse(rules.getBoolean("disableShootingSound"));
    assertFalse(rules.getBoolean("disableKillConfirmationSound"));
    game.getJSONObject("rules")
        .put("disableShootingSound", true)
        .put("disableKillConfirmationSound", true);
    rules = GameHistory.validate(game).getJSONObject("rules");
    assertTrue(rules.getBoolean("disableShootingSound"));
    assertTrue(rules.getBoolean("disableKillConfirmationSound"));
    game.getJSONObject("rules").put("disableShootingSound", "true");
    assertThrows(IllegalArgumentException.class, () -> GameHistory.validate(game));
  }
  static final class Memory implements GameHistory.Storage {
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
  @Test
  public void knownScoreWinnerDoesNotInventUnknownShotAccuracyAndStripsCredentials()
      throws Exception {
    JSONObject input = result("0500000001000001");
    input.put("password", "private");
    input.getJSONObject("rules").put("secret", "private");
    input.getJSONArray("players").getJSONObject(0).put("authorization", "private");
    JSONObject valid = GameHistory.validate(input);
    assertEquals(1, valid.getJSONObject("winner").getInt("id"));
    assertTrue(valid.getJSONArray("players").getJSONObject(0).isNull("shots"));
    assertFalse(valid.toString().contains("private"));
    assertFalse(valid.toString().contains("password"));
  }
  @Test
  public void livesWithMultipleSurvivingSidesAreAlwaysADraw() throws Exception {
    JSONObject game = result("lives");
    game.put("mode", "lives");
    game.getJSONObject("rules").put("mode", "lives").put("minutes", 0).put("lives", 5);
    JSONObject first = game.getJSONArray("players").getJSONObject(0);
    first.put("lives", 4);
    JSONObject second =
        new JSONObject(first.toString()).put("id", 2).put("name", "PAM").put("lives", 1);
    game.getJSONArray("players").put(second);
    game.put("winner", JSONObject.NULL);
    assertTrue(GameHistory.validate(game).isNull("winner"));
    game.put("winner", new JSONObject().put("kind", "player").put("id", 1));
    assertThrows(IllegalArgumentException.class, () -> GameHistory.validate(game));
    second.put("lives", 0);
    assertEquals(1, GameHistory.validate(game).getJSONObject("winner").getInt("id"));
  }
  @Test
  public void idempotencyAndCompletenessUpgradesNeverRegress() throws Exception {
    Memory memory = new Memory();
    GameHistory history = new GameHistory(memory);
    JSONObject partial = result("id");
    partial.put("outcomeComplete", false).put("winner", JSONObject.NULL);
    partial.getJSONArray("players").getJSONObject(0).put("score", JSONObject.NULL);
    assertTrue(history.append(partial.toString()).getBoolean("saved"));
    assertFalse(history.append(partial.toString()).getBoolean("saved"));
    assertEquals(1, memory.writes);
    JSONObject complete = result("id");
    complete.put("statsComplete", true);
    complete.getJSONArray("players").getJSONObject(0).put("shots", 10);
    assertTrue(history.append(complete.toString()).getBoolean("saved"));
    assertEquals(2, memory.writes);
    assertThrows(IllegalArgumentException.class, () -> history.append(result("id").toString()));
    assertThrows(IllegalArgumentException.class, () -> history.append(partial.toString()));
  }
  @Test
  public void corruptionAndInterruptedWritesPreservePreviousBytes() throws Exception {
    Memory memory = new Memory();
    GameHistory history = new GameHistory(memory);
    history.append(result("first").toString());
    byte[] saved = memory.bytes.clone();
    memory.fail = true;
    assertThrows(IOException.class, () -> history.append(result("second").toString()));
    assertArrayEquals(saved, memory.bytes);
    memory.fail = false;
    memory.bytes = "not-json".getBytes(StandardCharsets.UTF_8);
    byte[] corrupt = memory.bytes.clone();
    assertThrows(Exception.class, () -> history.append(result("third").toString()));
    assertArrayEquals(corrupt, memory.bytes);
    memory.bytes = new byte[GameHistory.MAX_BYTES + 1];
    assertThrows(Exception.class, history::read);
  }
  @Test
  public void limitsTypesAndStableIdentityAreCheckedBeforeWriting() throws Exception {
    Memory memory = new Memory();
    GameHistory history = new GameHistory(memory);
    JSONObject game = result("id");
    history.append(game.toString());
    JSONObject reused = result("id").put("match", 8);
    assertThrows(IllegalArgumentException.class, () -> history.append(reused.toString()));
    JSONObject fake =
        result("fake").put("winner", new JSONObject().put("kind", "player").put("id", "1"));
    assertThrows(IllegalArgumentException.class, () -> GameHistory.validate(fake));
    JSONObject invalidDemo = result("fake").put("demo", true);
    assertThrows(IllegalArgumentException.class, () -> GameHistory.validate(invalidDemo));
    assertThrows(IllegalArgumentException.class, () -> history.append(" ".repeat(65537)));
    JSONObject wrong = result("wrong");
    wrong.getJSONArray("players").getJSONObject(0).put("shots", -1);
    assertThrows(IllegalArgumentException.class, () -> GameHistory.validate(wrong));
  }
  @Test
  public void unknownTeamIsNotInventedAsSoloOrACompleteWinner() throws Exception {
    JSONObject game = result("team_unknown");
    game.getJSONArray("players").getJSONObject(0).put("team", JSONObject.NULL);
    assertThrows(IllegalArgumentException.class, () -> GameHistory.validate(game));
    game.put("outcomeComplete", false).put("winner", JSONObject.NULL);
    JSONObject valid = GameHistory.validate(game);
    assertTrue(valid.getJSONArray("players").getJSONObject(0).isNull("team"));
    assertTrue(valid.isNull("winner"));
  }
  @Test
  public void enrichmentPreservesTheTerminalProfileDateAndKnownValues() throws Exception {
    Memory memory = new Memory();
    GameHistory history = new GameHistory(memory);
    JSONObject old = result("frozen");
    old.put("outcomeComplete", false).put("winner", JSONObject.NULL);
    old.getJSONArray("players").getJSONObject(0).put("score", JSONObject.NULL);
    history.append(old.toString());
    JSONObject update = result("frozen").put("endedAt", "2026-11-30T13:00:00Z");
    update.getJSONObject("rules").put("killFront", 900);
    update.getJSONArray("teams").getJSONObject(0).put("color", "#abcdef");
    update.getJSONArray("players").getJSONObject(0).put("name", "RENAMED").put("alive", false);
    JSONObject saved = history.append(update.toString()).getJSONObject("game");
    assertEquals("2026-11-30T12:00:00.000Z", saved.getString("endedAt"));
    assertEquals(100, saved.getJSONObject("rules").getInt("killFront"));
    assertEquals("MICHAEL", saved.getJSONArray("players").getJSONObject(0).getString("name"));
    assertTrue(saved.getJSONArray("players").getJSONObject(0).getBoolean("alive"));
  }
  @Test
  public void datesNormalizeToUtcAndTheNewestTwoHundredRemain() throws Exception {
    Memory memory = new Memory();
    GameHistory history = new GameHistory(memory);
    JSONObject date = result("date").put("endedAt", "2026-11-30T10:00:00-02:00");
    assertEquals("2026-11-30T12:00:00.000Z", GameHistory.validate(date).getString("endedAt"));
    for (int i = 0; i < 201; i++)
      history.append(result("game_" + i)
              .put("endedAt", Instant.ofEpochMilli(1796036400000L + i * 1000L).toString())
              .toString());
    JSONArray games = history.read().getJSONArray("games");
    assertEquals(200, games.length());
    assertEquals("game_200", games.getJSONObject(0).getString("id"));
    assertTrue(memory.bytes.length <= GameHistory.MAX_BYTES);
  }
  private static JSONObject policyResult(String id, int version) throws Exception {
    JSONObject game = result(id).put("version", version);
    JSONObject first = game.getJSONArray("players").getJSONObject(0);
    JSONObject second = new JSONObject(first.toString()).put("id", 2).put("name", "PAM");
    JSONObject third = new JSONObject(first.toString())
                           .put("id", 3)
                           .put("name", "JIM")
                           .put("team", 1)
                           .put("score", 150);
    game.getJSONArray("players").put(second).put(third);
    game.put("winner", new JSONObject().put("kind", "team").put("id", version == 2 ? 0 : 1));
    if (version == 2)
      game.put("teamPolicy", "all-teams");
    return game;
  }
  @Test
  public void newTeamZeroAggregatesWhileLegacySoloOutcomesStaySeparate() throws Exception {
    JSONObject legacy = GameHistory.validate(policyResult("legacy", 1));
    JSONObject modern = GameHistory.validate(policyResult("modern", 2));
    assertEquals(1, legacy.getJSONObject("winner").getInt("id"));
    assertFalse(legacy.has("teamPolicy"));
    assertEquals(0, modern.getJSONObject("winner").getInt("id"));
    assertEquals("team", modern.getJSONObject("winner").getString("kind"));
    assertEquals("all-teams", modern.getString("teamPolicy"));
    // A custom SOLO-labelled catalogue does not turn team zero back into singleton players.
    assertEquals("SOLO", modern.getJSONArray("teams").getJSONObject(0).getString("name"));
    Memory memory = new Memory();
    GameHistory history = new GameHistory(memory);
    history.append(legacy.toString());
    history.append(modern.toString());
    JSONObject document = new GameHistory(memory).read();
    assertEquals(1, document.getInt("version"));
    assertEquals(2, document.getJSONArray("games").length());
    JSONObject storedLegacy = document.getJSONArray("games").getJSONObject(0);
    if (storedLegacy.getInt("version") != 1)
      storedLegacy = document.getJSONArray("games").getJSONObject(1);
    assertEquals(legacy.toString(), storedLegacy.toString());
  }
  @Test
  public void historyPolicyIsExplicitAndImmutableForEachGameId() throws Exception {
    Memory memory = new Memory();
    GameHistory history = new GameHistory(memory);
    history.append(policyResult("same", 1).toString());
    byte[] old = memory.bytes.clone();
    assertThrows(
        IllegalArgumentException.class, () -> history.append(policyResult("same", 2).toString()));
    assertArrayEquals(old, memory.bytes);
    for (Object policy : new Object[] {"zero-is-solo", true, JSONObject.NULL}) {
      JSONObject bad = policyResult("bad", 2).put("teamPolicy", policy);
      assertThrows(IllegalArgumentException.class, () -> GameHistory.validate(bad));
    }
    JSONObject missing = policyResult("missing", 2);
    missing.remove("teamPolicy");
    assertThrows(IllegalArgumentException.class, () -> GameHistory.validate(missing));
    JSONObject disguised = policyResult("legacy", 1).put("teamPolicy", "all-teams");
    assertThrows(IllegalArgumentException.class, () -> GameHistory.validate(disguised));
    JSONObject wrong = policyResult("winner", 2)
                           .put("winner", new JSONObject().put("kind", "player").put("id", 1));
    assertThrows(IllegalArgumentException.class, () -> GameHistory.validate(wrong));
  }
  @Test
  public void newLivesResultsAllowTeamZeroWinnerButNeverInventUnknownAffiliation()
      throws Exception {
    JSONObject game = policyResult("lives", 2).put("mode", "lives");
    game.getJSONObject("rules").put("mode", "lives").put("lives", 5).put("minutes", 0);
    JSONArray players = game.getJSONArray("players");
    players.getJSONObject(0).put("lives", 1);
    players.getJSONObject(1).put("lives", 0);
    players.getJSONObject(2).put("lives", 0);
    assertEquals(0, GameHistory.validate(game).getJSONObject("winner").getInt("id"));
    players.getJSONObject(0).put("team", JSONObject.NULL);
    assertThrows(IllegalArgumentException.class, () -> GameHistory.validate(game));
    game.put("outcomeComplete", false).put("winner", JSONObject.NULL);
    assertTrue(GameHistory.validate(game).isNull("winner"));
  }
}
