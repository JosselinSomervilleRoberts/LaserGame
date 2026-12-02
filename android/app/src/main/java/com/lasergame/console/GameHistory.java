package com.lasergame.console;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Private local results only. Invalid existing data is never permission to erase it. */
final class GameHistory {
  static final int MAX_GAMES = 200, MAX_BYTES = 5 * 1024 * 1024, MAX_RESULT = 65536;
  interface Storage {
    byte[] read() throws IOException;
    void write(byte[] bytes) throws IOException;
  }
  private final Storage storage;
  GameHistory(Storage storage) {
    this.storage = storage;
  }

  synchronized JSONObject read() throws Exception {
    byte[] bytes = storage.read();
    if (bytes == null)
      return document(List.of());
    require(bytes.length <= MAX_BYTES, "History file exceeded 5 MiB");
    String text = StandardCharsets.UTF_8.newDecoder()
                      .onMalformedInput(CodingErrorAction.REPORT)
                      .onUnmappableCharacter(CodingErrorAction.REPORT)
                      .decode(ByteBuffer.wrap(bytes))
                      .toString();
    JSONObject data = new JSONObject(text);
    require(number(data, "version", 1, 1, false) == 1, "Invalid history version");
    JSONArray games = data.getJSONArray("games");
    require(games.length() <= MAX_GAMES, "Too many history records");
    List<JSONObject> valid = new ArrayList<>();
    Set<String> ids = new HashSet<>();
    for (int i = 0; i < games.length(); i++) {
      JSONObject game = validate(games.getJSONObject(i));
      require(ids.add(game.getString("id")), "Duplicate history IDs");
      valid.add(game);
    }
    return document(valid);
  }

  synchronized JSONObject append(String body) throws Exception {
    require(body != null && body.length() <= MAX_RESULT
            && body.getBytes(StandardCharsets.UTF_8).length <= MAX_RESULT,
        "Result exceeded 64 KiB");
    JSONObject next = validate(new JSONObject(body)), data = read();
    List<JSONObject> games = new ArrayList<>();
    JSONArray existing = data.getJSONArray("games");
    int duplicate = -1;
    for (int i = 0; i < existing.length(); i++) {
      JSONObject game = existing.getJSONObject(i);
      if (game.getString("id").equals(next.getString("id")))
        duplicate = i;
      games.add(game);
    }
    if (duplicate >= 0) {
      JSONObject old = games.get(duplicate);
      require(old.getInt("match") == next.getInt("match")
              && old.getString("mode").equals(next.getString("mode"))
              && old.getInt("version") == next.getInt("version")
              && participants(old).equals(participants(next)),
          "Game ID was reused for another match");
      require(!old.getBoolean("outcomeComplete") || next.getBoolean("outcomeComplete"),
          "Complete outcome cannot regress");
      require(!old.getBoolean("statsComplete") || next.getBoolean("statsComplete"),
          "Complete statistics cannot regress");
      require(
          !old.getBoolean("outcomeComplete") || sameWinner(old.opt("winner"), next.opt("winner")),
          "Complete winner cannot change");
      JSONObject enriched = new JSONObject(old.toString());
      if (!old.has("timeline") && next.has("timeline"))
        enriched.put("timeline", next.get("timeline"));
      JSONArray merged = enriched.getJSONArray("players"), incoming = next.getJSONArray("players");
      List<JSONObject> players = new ArrayList<>();
      for (int i = 0; i < merged.length(); i++) {
        JSONObject player = merged.getJSONObject(i), update = incoming.getJSONObject(i);
        for (String key :
            new String[] {"team", "score", "kills", "deaths", "shots", "lives", "alive", "enabled"})
          if (player.isNull(key) && !update.isNull(key))
            player.put(key, update.get(key));
        players.add(player);
      }
      boolean complete = old.getBoolean("outcomeComplete") || next.getBoolean("outcomeComplete");
      enriched.put("outcomeComplete", complete)
          .put("statsComplete", old.getBoolean("statsComplete") || next.getBoolean("statsComplete"))
          .put("winner",
              winner(players, old.getString("mode"), complete, old.getInt("version") >= 2));
      // The terminal identity/profile/date and already known measurements are immutable.
      next = validate(enriched);
      if (next.toString().equals(old.toString()))
        return new JSONObject().put("saved", false).put("game", old);
      games.set(duplicate, next);
    } else
      games.add(next);
    games.sort(Comparator.comparing((JSONObject game) -> game.optString("endedAt")).reversed());
    while (games.size() > MAX_GAMES) games.remove(games.size() - 1);
    byte[] bytes = document(games).toString().getBytes(StandardCharsets.UTF_8);
    while (bytes.length > MAX_BYTES && games.size() > 1) {
      games.remove(games.size() - 1);
      bytes = document(games).toString().getBytes(StandardCharsets.UTF_8);
    }
    require(bytes.length <= MAX_BYTES, "History file exceeded 5 MiB");
    storage.write(bytes);
    return new JSONObject().put("saved", true).put("game", next);
  }

  static JSONObject validate(JSONObject input) throws Exception {
    require(
        input != null && Boolean.FALSE.equals(input.opt("demo")), "Invalid result version/demo");
    int version = number(input, "version", 1, 3, false).intValue(),playersMax=version==3?15:9,teamsMax=version==3?16:8;
    require(version >= 2
            ? "all-teams".equals(input.opt("teamPolicy"))
            : !input.has("teamPolicy") || "zero-is-solo".equals(input.opt("teamPolicy")),
        "Invalid result team policy");
    String id = string(input, "id"), mode = string(input, "mode");
    require(id.matches("[a-zA-Z0-9:_-]{1,96}") && (mode.equals("score") || mode.equals("lives")),
        "Invalid result identity");
    int match = number(input, "match", 1, 65535, false).intValue();
    boolean outcome = bool(input, "outcomeComplete"), stats = bool(input, "statsComplete");
    JSONObject rules = rules(input.getJSONObject("rules"));
    require(mode.equals(rules.getString("mode")), "Result rule mode differs");
    JSONArray sourceTeams = input.getJSONArray("teams"), teams = new JSONArray();
    require(sourceTeams.length() == teamsMax, "Invalid result team count");
    for (int i = 0; i < teamsMax; i++) {
      JSONObject team = sourceTeams.getJSONObject(i);
      require(number(team, "id", 0, teamsMax-1, false) == i, "Invalid team identity");
      String name = name(team, "name"), color = string(team, "color");
      require(color.matches("#[0-9a-f]{6}"), "Invalid team color");
      teams.put(new JSONObject()
              .put("id", i)
              .put("name", name)
              .put("color", color)
              .put("lightsOff", bool(team, "lightsOff")));
    }
    JSONArray sourcePlayers = input.getJSONArray("players");
    require(
        sourcePlayers.length() >= 1 && sourcePlayers.length() <= playersMax, "Invalid participant count");
    List<JSONObject> players = new ArrayList<>();
    Set<Integer> ids = new HashSet<>();
    for (int i = 0; i < sourcePlayers.length(); i++) {
      JSONObject player = sourcePlayers.getJSONObject(i);
      int playerId = number(player, "id", 1, playersMax, false).intValue();
      require(ids.add(playerId), "Duplicate participant");
      JSONObject valid = new JSONObject()
                             .put("id", playerId)
                             .put("name", name(player, "name"))
                             .put("team", nullable(number(player, "team", 0, teamsMax-1, true)));
      valid
          .put("score",
              nullable(number(player, "score", Integer.MIN_VALUE, Integer.MAX_VALUE, true)))
          .put("kills", nullable(number(player, "kills", 0, 65535, true)))
          .put("deaths", nullable(number(player, "deaths", 0, 65535, true)))
          .put("shots", nullable(number(player, "shots", 0, 0xffffffffL, true)))
          .put("lives", nullable(number(player, "lives", 0, 255, true)))
          .put("alive", nullableBoolean(player, "alive"))
          .put("enabled", nullableBoolean(player, "enabled"));
      require(!outcome
              || !valid.isNull("team") && !valid.isNull(mode.equals("score") ? "score" : "lives"),
          "Incomplete outcome cannot claim complete");
      require(!stats || !valid.isNull("kills") && !valid.isNull("deaths") && !valid.isNull("shots"),
          "Incomplete statistics cannot claim complete");
      players.add(valid);
    }
    players.sort(Comparator.comparingInt(player -> player.optInt("id")));
    Object winner = winner(players, mode, outcome, version >= 2);
    require(input.has("winner") && sameWinner(winner, input.opt("winner")),
        "Winner differs from recorded outcome");
    String started = date(input, "startedAt", true), ended = date(input, "endedAt", false);
    require(started == null || !Instant.parse(ended).isBefore(Instant.parse(started)),
        "Result ends before start");
    // Build the approved schema rather than copying arbitrary client fields or credentials.
    JSONObject result = new JSONObject()
                            .put("version", version)
                            .put("id", id)
                            .put("match", match)
                            .put("mode", mode)
                            .put("demo", false)
                            .put("startedAt", nullable(started))
                            .put("endedAt", ended)
                            .put("outcomeComplete", outcome)
                            .put("statsComplete", stats)
                            .put("rules", rules)
                            .put("teams", teams)
                            .put("players", new JSONArray(players))
                            .put("winner", winner);
    if (version >= 2)
      result.put("teamPolicy", "all-teams");
    if (input.has("timeline") && !input.isNull("timeline"))
      result.put("timeline", timeline(input.getJSONObject("timeline"), players, ended,playersMax));
    return result;
  }

  /** Console observations, not firmware event timestamps. Never import arbitrary extras. */
  private static JSONObject timeline(JSONObject input, List<JSONObject> players, String ended,int playersMax)
      throws Exception {
    require(number(input, "version", 1, 1, false) == 1, "Invalid timeline version");
    long step = number(input, "stepMs", 2000, 86400000, false);
    String started = date(input, "startedAt", false);
    JSONArray sourceIds = input.getJSONArray("players"), ids = new JSONArray();
    require(sourceIds.length() == players.size(), "Timeline participants differ");
    for (int i = 0; i < players.size(); i++) {
      int id = players.get(i).getInt("id");
      require(((Number) timelineNumber(sourceIds.get(i), 1, playersMax, false)).intValue() == id,
          "Timeline participants differ");
      ids.put(id);
    }
    JSONArray source = input.getJSONArray("samples"), samples = new JSONArray();
    require(source.length() >= 1 && source.length() <= 120, "Timeline exceeded 120 samples");
    long previous = -1;
    long[][] bounds = {{0, playersMax>9?15:7}, {Integer.MIN_VALUE, Integer.MAX_VALUE}, {0, 65535},
        {0, 65535}, {0, 0xffffffffL}, {0, 255}};
    for (int i = 0; i < source.length(); i++) {
      JSONArray sample = source.getJSONArray(i), next = new JSONArray();
      require(sample.length() == players.size() + 1, "Invalid timeline sample width");
      long at = ((Number) timelineNumber(sample.get(0), 0, 86400000, false)).longValue();
      require(at > previous && (i != 0 || at == 0), "Timeline timestamps must increase from zero");
      previous = at;
      next.put(at);
      for (int p = 0; p < players.size(); p++) {
        JSONArray row = sample.getJSONArray(p + 1), valid = new JSONArray();
        require(row.length() == 6, "Invalid timeline measurements");
        for (int c = 0; c < 6; c++)
          valid.put(timelineNumber(row.get(c), bounds[c][0], bounds[c][1], true));
        next.put(valid);
      }
      samples.put(next);
    }
    require(Instant.parse(started).toEpochMilli() + previous
            <= Instant.parse(ended).toEpochMilli() + 1000,
        "Timeline extends beyond game end");
    return new JSONObject().put("version", 1).put("startedAt", started).put("stepMs", step)
        .put("players", ids).put("samples", samples);
  }
  private static Object timelineNumber(Object item, long min, long max, boolean optional) {
    if (optional && item == JSONObject.NULL)
      return JSONObject.NULL;
    require(item instanceof Number, "Invalid timeline number");
    double real = ((Number) item).doubleValue();
    long integer = ((Number) item).longValue();
    require(Double.isFinite(real) && real == integer && integer >= min && integer <= max,
        "Invalid timeline number");
    return integer;
  }

  static JSONObject rules(JSONObject value) throws Exception {
    String mode = string(value, "mode");
    require(mode.equals("score") || mode.equals("lives"), "Invalid rule mode");
    JSONObject result =
        new JSONObject()
            .put("mode", mode)
            .put("respawnMs", number(value, "respawnMs", 0, 600000, false))
            .put("reloadMs", number(value, "reloadMs", 100, 60000, false))
            .put("fireIntervalMs", number(value, "fireIntervalMs", 80, 5000, false))
            .put("ammoMax", number(value, "ammoMax", 1, 99, false))
            .put("lives", number(value, "lives", mode.equals("lives") ? 1 : 0, 255, false))
            .put("minutes", number(value, "minutes", mode.equals("score") ? 1 : 0, 255, false))
            .put("lights", bool(value, "lights"))
            .put("friendlyFire", bool(value, "friendlyFire"))
            .put("ammoUnlimited", bool(value, "ammoUnlimited"))
            .put("holdToFire", bool(value, "holdToFire"))
            // Existing local results predate these two opt-outs. Preserve their audible behavior.
            .put("disableShootingSound",
                value.has("disableShootingSound") && bool(value, "disableShootingSound"))
            .put("disableKillConfirmationSound",
                value.has("disableKillConfirmationSound")
                    && bool(value, "disableKillConfirmationSound"))
            // Old history/presets keep strict IR validation unless explicitly opted in.
            .put("irCorrection", value.has("irCorrection") && bool(value, "irCorrection"))
            .put("unsafeIr", value.has("unsafeIr") && bool(value, "unsafeIr"));
    require(!result.getBoolean("unsafeIr") || mode.equals("lives"), "Unsafe IR is Lives-only");
    if(value.has("irDecoder")){
      long decoder=number(value,"irDecoder",0,3,false);
      require(decoder!=3||result.getBoolean("unsafeIr"),"Confirmed IR is Unsafe Lives-only");
      if(decoder!=0)result.put("irDecoder",decoder);
    }
    for (String key : new String[] {"killFront", "killBack", "deathFront", "deathBack"})
      result.put(key, number(value, key, -32768, 32767, false));
    return result;
  }
  private static Object winner(
      List<JSONObject> players, String mode, boolean complete, boolean allTeams) throws Exception {
    if (!complete)
      return JSONObject.NULL;
    Map<String, Long> totals = new LinkedHashMap<>();
    for (JSONObject player : players) {
      String metric = mode.equals("score") ? "score" : "lives";
      if (player.isNull(metric))
        return JSONObject.NULL;
      if (player.isNull("team"))
        return JSONObject.NULL;
      int team = player.getInt("team");
      String side = team == 0 && !allTeams ? "player:" + player.getInt("id") : "team:" + team;
      totals.put(side, totals.getOrDefault(side, 0L) + player.getLong(metric));
    }
    List<Map.Entry<String, Long>> ranked = new ArrayList<>(totals.entrySet());
    ranked.sort(Map.Entry.<String, Long>comparingByValue().reversed());
    if (mode.equals("lives"))
      ranked.removeIf(side -> side.getValue() <= 0);
    if (ranked.isEmpty() || mode.equals("lives") && ranked.size() != 1
        || mode.equals("score") && ranked.size() > 1
            && ranked.get(0).getValue().equals(ranked.get(1).getValue()))
      return JSONObject.NULL;
    String[] side = ranked.get(0).getKey().split(":");
    return new JSONObject().put("kind", side[0]).put("id", Integer.parseInt(side[1]));
  }
  private static boolean sameWinner(Object left, Object right) {
    if (left == JSONObject.NULL || left == null)
      return right == JSONObject.NULL || right == null;
    if (!(left instanceof JSONObject) || !(right instanceof JSONObject))
      return false;
    JSONObject a = (JSONObject) left, b = (JSONObject) right;
    return b.opt("kind") instanceof String && b.opt("id") instanceof Number
        && a.optString("kind").equals(b.optString("kind"))
        && ((Number) b.opt("id")).doubleValue() == a.optInt("id", -1);
  }
  private static List<Integer> participants(JSONObject game) throws Exception {
    List<Integer> ids = new ArrayList<>();
    JSONArray players = game.getJSONArray("players");
    for (int i = 0; i < players.length(); i++) ids.add(players.getJSONObject(i).getInt("id"));
    return ids;
  }
  private static JSONObject document(List<JSONObject> games) throws Exception {
    return new JSONObject().put("version", 1).put("games", new JSONArray(games));
  }
  private static Object nullable(Object value) {
    return value == null ? JSONObject.NULL : value;
  }
  private static Object nullableBoolean(JSONObject value, String key) {
    require(value.has(key), "Missing " + key);
    Object item = value.opt(key);
    require(item == JSONObject.NULL || item instanceof Boolean, "Invalid " + key);
    return item;
  }
  private static boolean bool(JSONObject value, String key) {
    Object item = value.opt(key);
    require(item instanceof Boolean, "Invalid " + key);
    return (Boolean) item;
  }
  private static Long number(JSONObject value, String key, long min, long max, boolean optional) {
    require(value.has(key), "Missing " + key);
    Object item = value.opt(key);
    if (optional && item == JSONObject.NULL)
      return null;
    require(item instanceof Number, "Invalid " + key);
    double real = ((Number) item).doubleValue();
    long integer = ((Number) item).longValue();
    require(Double.isFinite(real) && real == integer && integer >= min && integer <= max,
        "Invalid " + key);
    return integer;
  }
  private static String string(JSONObject value, String key) {
    Object item = value.opt(key);
    require(item instanceof String, "Invalid " + key);
    return (String) item;
  }
  private static String name(JSONObject value, String key) {
    String result = string(value, key);
    require(result.matches("[A-Z0-9 _-]{1,7}"), "Invalid " + key);
    return result;
  }
  private static String date(JSONObject value, String key, boolean optional) {
    require(value.has(key), "Missing " + key);
    if (optional && value.isNull(key))
      return null;
    String text = string(value, key);
    require(text.length() <= 40
            && text.matches(
                "\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(?:\\.\\d+)?(?:Z|[+-]\\d\\d:\\d\\d)"),
        "Invalid date");
    Instant instant = OffsetDateTime.parse(text).toInstant();
    return DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT)
        .withZone(ZoneOffset.UTC)
        .format(Instant.ofEpochMilli(instant.toEpochMilli()));
  }
  private static void require(boolean condition, String message) {
    if (!condition)
      throw new IllegalArgumentException(message);
  }
}
