package com.lasergame.console;

import android.app.Activity;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

public class MainActivity extends Activity {
  private static final String APP_HOST = "app.lasergame.invalid";
  private WebView web;
  private ConnectivityManager connectivity;
  private final GameLink<Network> link = new GameLink<>();
  private ConnectivityManager.NetworkCallback monitor;
  private HomeDiscovery home;
  private boolean foreground = true;
  private GameHistory history;
  private RulePresets presets;
  private final DebugCache debug = new DebugCache();
  private volatile boolean enabled = true, destroyed = false;
  private static final class ConnectionOptions {
    final ConnectionMode mode;
    final String origin;
    final int expectedMain;
    final int expectedHost;
    final long expectedTerm;
    ConnectionOptions(ConnectionMode mode, String origin) {
      this(mode,origin,0,0);
    }
    ConnectionOptions(ConnectionMode mode,String origin,int expectedMain,long expectedTerm) {
      this(mode,origin,expectedMain,expectedMain,expectedTerm);
    }
    ConnectionOptions(ConnectionMode mode,String origin,int expectedHost,int expectedMain,long expectedTerm) {
      this.mode = mode;
      this.origin = origin;
      this.expectedMain=expectedMain;
      this.expectedHost=expectedHost;
      this.expectedTerm=expectedTerm;
    }
  }
  private volatile ConnectionOptions connection = new ConnectionOptions(ConnectionMode.AUTO, null);
  private volatile long connectionEpoch;
  private volatile boolean refreshDiscovery;
  private long lastManualRefresh;
  private volatile String connectionError;
  private static final class CachedReport {
    final long generation, capturedAt, receivedAt;
    final int host;
    final String origin, route, ssid, json;
    CachedReport(GameLink.Ticket<Network> ticket, int host, String json, String ssid) {
      generation = ticket.generation;
      origin = ticket.origin;
      route = ticket.route;
      this.host = host;
      this.json = json;
      this.ssid = ssid;
      capturedAt = System.currentTimeMillis();
      receivedAt = SystemClock.elapsedRealtime();
    }
  }
  private volatile CachedReport lastReport;
  private long compactGeneration = -1;
  private boolean compactRejected;
  // Only confirmed snapshots publish capability proof; ACKs never make a route live.
  private volatile ControlWire.Proof controlProof = new ControlWire.Proof(-1, false);
  // Keep real reports flowing during a slow radio-forwarded command. Controls stay serial.
  private final ThreadPoolExecutor worker =
      new ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(4));
  private final ThreadPoolExecutor controlWorker =
      new ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(4));

  @Override
  public void onCreate(Bundle state) {
    super.onCreate(state);
    connectivity = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
    history = new GameHistory(new AtomicHistoryStorage(getFilesDir()));
    presets = new RulePresets(new AtomicPresetsStorage(getFilesDir()));
    home = new HomeDiscovery(
        (android.net.nsd.NsdManager) getSystemService(NSD_SERVICE),
        (android.net.wifi.WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE), new HomeDiscovery.Listener() {
          public boolean active() {
            return enabled && !destroyed && foreground && connection.mode.home;
          }
          public boolean allowed(Network network, String address, int port) {
            return localEndpoint(network, address, port);
          }
          public void removed(Network network, String origin) {
            link.lostEndpoint(network, origin);
          }
        });
    monitor = new ConnectivityManager.NetworkCallback() {
      @Override
      public void onLost(Network network) {
        link.lost(network);
        home.lost(network);
      }
      @Override
      public void onLinkPropertiesChanged(Network network, android.net.LinkProperties properties) {
        if (!localWifi(properties)) {
          link.lost(network);
          home.lost(network);
        }
        GameLink.Ticket<Network> current = link.ticket();
        if (current != null && current.network.equals(network) && !routeCurrent(current))
          link.lost(network);
      }
    };
    connectivity.registerNetworkCallback(
        new NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build(),
        monitor);
    web = new WebView(this);
    web.setBackgroundColor(0xff141415);
    WebSettings settings = web.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setAllowFileAccess(false);
    settings.setAllowContentAccess(false);
    settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    web.addJavascriptInterface(new NativeApi(), "LaserGameNative");
    web.setWebViewClient(new WebViewClient() {
      @Override
      public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        return !internal(request.getUrl());
      }
      @Override
      public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        String type = ApiPolicy.assetType(uri.getPath());
        if (!internal(uri) || type == null || !"GET".equals(request.getMethod()))
          return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", Map.of(), null);
        try {
          return new WebResourceResponse(type, "UTF-8",
              getAssets().open(
                  "/".equals(uri.getPath()) ? "index.html" : uri.getPath().substring(1)));
        } catch (IOException error) {
          return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found", Map.of(), null);
        }
      }
    });
    setContentView(web);
    web.setOnApplyWindowInsetsListener((view, insets) -> {
      view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
          insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
      return insets;
    });
    web.loadUrl("https://" + APP_HOST + "/");
  }
  private static boolean internal(Uri uri) {
    return "https".equals(uri.getScheme()) && APP_HOST.equals(uri.getHost())
        && (uri.getPort() == -1 || uri.getPort() == 443);
  }
  private static boolean arena(android.net.LinkProperties properties) {
    return properties != null
        && properties.getLinkAddresses().stream().anyMatch(address
            -> ApiPolicy.arenaAddress(
                address.getAddress().getHostAddress(), address.getPrefixLength()));
  }
  private static boolean localWifi(android.net.LinkProperties properties) {
    return properties != null
        && properties.getLinkAddresses().stream().anyMatch(address
            -> address.getPrefixLength() > 0
                && ApiPolicy.privateAddress(address.getAddress().getHostAddress()));
  }
  private boolean wifi(Network network) {
    NetworkCapabilities capabilities = connectivity.getNetworkCapabilities(network);
    return capabilities != null && capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
        && !capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN);
  }
  private boolean localEndpoint(Network network, String address, int port) {
    android.net.LinkProperties properties = connectivity.getLinkProperties(network);
    return wifi(network) && properties != null
        && properties.getLinkAddresses().stream().anyMatch(local
            -> ApiPolicy.localEndpoint(
                local.getAddress().getHostAddress(), local.getPrefixLength(), address, port));
  }
  private boolean routeCurrent(GameLink.Ticket<Network> ticket) {
    String address = ApiPolicy.originAddress(ticket.origin);
    return enabled && !destroyed && address != null && localEndpoint(ticket.network, address, 80);
  }
  private GameLink.Ticket<Network> selectNetwork() throws ApiFailure {
    if (!enabled || destroyed)
      throw new ApiFailure("NOT_CONNECTED", "Press Connect to resume game data");
    // Re-enumerate every request: Android assigns a new handle after rejoin.
    // Wi-Fi settings, including static IP, remain owned by the user/OS.
    ConnectionOptions options = connection;
    for (Network network : connectivity.getAllNetworks()) {
      if (options.mode.gun && wifi(network) && arena(connectivity.getLinkProperties(network))) {
        String origin = options.origin == null ? ApiPolicy.ORIGIN : options.origin;
        if (!localEndpoint(network, ApiPolicy.originAddress(origin), 80))
          continue;
        home.pause();
        return link.select(network, origin, options.expectedHost, "gun");
      }
    }
    for (Network network : connectivity.getAllNetworks())
      if (options.mode.home && wifi(network) && localWifi(connectivity.getLinkProperties(network))
          && !arena(connectivity.getLinkProperties(network))) {
        if (options.origin != null) {
          if (localEndpoint(network, ApiPolicy.originAddress(options.origin), 80))
            return link.select(network, options.origin, options.expectedHost, "home");
          continue;
        }
        home.resume();
        if (refreshDiscovery) {
          home.refreshNow(network);
          refreshDiscovery = false;
        }
        home.follow(network);
        String origin = home.origin(network,options.expectedMain);
        if (origin != null && localEndpoint(network, ApiPolicy.originAddress(origin), 80))
          return link.select(network, origin, home.host(network, origin), "home");
        home.refresh(network);
        link.clear();
        throw new ApiFailure("HOME_DISCOVERY",
            "Looking for a gun on this Wi-Fi. Keep Main powered on and connected to the same home "
                + "network.");
      }
    link.clear();
    home.pause();
    if (options.origin != null)
      throw new ApiFailure(
          "ORIGIN_NOT_ON_WIFI", "The private gun address is not on the selected Wi-Fi.");
    throw new ApiFailure("WIFI_NOT_JOINED",
        options.mode == ConnectionMode.GUN ? "Join a gun Wi-Fi in Android settings."
            : options.mode == ConnectionMode.HOME
            ? "Join the same home Wi-Fi as Main."
            : "Join a gun or your home Wi-Fi in Android settings. Mobile data can stay on.");
  }
  private synchronized void configureConnection(String body, boolean refresh) throws Exception {
    JSONObject options = new JSONObject(body.isEmpty() ? "{}" : body);
    Object value = options.opt("mode");
    ConnectionMode mode = value == null ? connection.mode
        : value instanceof String       ? ConnectionMode.parse((String) value)
                                        : null;
    if (mode == null)
      throw new ApiFailure("INVALID_MODE", "Choose Auto, Gun Wi-Fi or Home Wi-Fi.");
    if (mode == ConnectionMode.USB)
      throw new ApiFailure(
          "UNSUPPORTED_MODE", "USB is a laptop connection; it is not supported on this phone.");
    String origin = options.has("mode") ? null : connection.origin;
    if (options.has("origin")) {
      if (options.isNull("origin"))
        origin = null;
      else {
        Object supplied = options.get("origin");
        if (!(supplied instanceof String))
          throw new ApiFailure("INVALID_ORIGIN", "Use a private IPv4 HTTP base address.");
        origin = ((String) supplied).isEmpty() ? null : (String) supplied;
      }
    }
    if (origin != null && ApiPolicy.originAddress(origin) == null)
      throw new ApiFailure(
          "INVALID_ORIGIN", "Use a private IPv4 HTTP base address without a path.");
    if (destroyed)
      throw new ApiFailure("NOT_CONNECTED", "The app is closing.");
    refresh = refresh || Boolean.TRUE.equals(options.opt("refresh"));
    long now = SystemClock.elapsedRealtime();
    if (refresh && mode == connection.mode && lastManualRefresh != 0
        && now - lastManualRefresh < 1500)
      throw new ApiFailure("BUSY", "Refresh is already pending.");
    if (mode != connection.mode || !java.util.Objects.equals(origin, connection.origin) || refresh
        || !enabled) {
      connection = new ConnectionOptions(mode, origin,options.has("mode")?0:connection.expectedHost,options.has("mode")?0:connection.expectedMain,options.has("mode")?0:connection.expectedTerm);
      connectionEpoch++;
      link.clear();
      controlProof = new ControlWire.Proof(-1, false);
      home.pause();
      refreshDiscovery = true;
    }
    if (refresh)
      lastManualRefresh = now;
    connectionError = null;
    enabled = true;
  }
  private synchronized void configureMainFollow(String body) throws Exception {
    JSONObject input=new JSONObject(body);
    Object previous=input.opt("previousMain"),next=input.opt("mainPlayer"),oldTerm=input.opt("previousTerm"),newTerm=input.opt("mainTerm");
    ControlWire.Proof old=ControlWire.Proof.snapshot(0,true,previous,oldTerm),wanted=ControlWire.Proof.snapshot(0,true,next,newTerm);
    if(!old.enabled||!wanted.enabled||old.mainId==wanted.mainId||old.mainTerm==0xffffffffL||wanted.mainTerm!=old.mainTerm+1)
      throw new ApiFailure("INVALID_MAIN_SCOPE","Invalid selected Main generation");
    CachedReport cached=lastReport;
    if(cached==null||!enabled||destroyed)throw new ApiFailure("NOT_CONNECTED","No prior Main report to scope rediscovery");
    JSONObject report=new JSONObject(cached.json);
    int observed=report.optInt("mainPlayer");long term=report.optLong("mainTerm");
    if(!((observed==old.mainId&&term==old.mainTerm)||(observed==wanted.mainId&&term==wanted.mainTerm)))
      throw new ApiFailure("MAIN_CHANGED","Main changed before rediscovery; selection was not repeated");
    boolean gun="gun".equals(cached.route);
    ConnectionMode mode=gun?ConnectionMode.GUN:ConnectionMode.HOME;
    connection=new ConnectionOptions(mode,gun?cached.origin:null,gun?cached.host:wanted.mainId,wanted.mainId,wanted.mainTerm);connectionEpoch++;
    link.clear();controlProof=new ControlWire.Proof(-1,false);home.pause();refreshDiscovery=true;connectionError=null;
  }
  private static String reportedSsid(JSONObject data, String route) {
    JSONObject wifi = data.optJSONObject("home".equals(route) ? "home" : "ap");
    if (wifi == null || ("home".equals(route) && !Boolean.TRUE.equals(wifi.opt("connected"))))
      return null;
    Object value = wifi.opt("ssid");
    return value instanceof String && !((String) value).isEmpty() ? (String) value : null;
  }
  private JSONObject sourceFacts() throws Exception {
    CachedReport cached = lastReport;
    GameLink.Ticket<Network> ticket = link.ticket();
    boolean live = ticket != null && cached != null && cached.generation == ticket.generation
        && routeCurrent(ticket) && SystemClock.elapsedRealtime() - cached.receivedAt < 4000;
    JSONObject route = live ? new JSONObject()
                                  .put("transport", "wifi")
                                  .put("kind", cached.route)
                                  .put("origin", cached.origin)
                                  .put("port", JSONObject.NULL)
                                  .put("hostPlayer", cached.host)
                                  .put("ssid", cached.ssid == null ? JSONObject.NULL : cached.ssid)
                            : null;
    JSONObject error = connectionError == null ? null : new JSONObject(connectionError);
    String status = live                                                    ? "connected"
        : !enabled                                                          ? "idle"
        : error == null || "HOME_DISCOVERY".equals(error.optString("code")) ? "searching"
                                                                            : "error";
    return new JSONObject()
        .put("mode", connection.mode.wire)
        .put("status", status)
        .put("needsConsent", false)
        .put("route", route == null ? JSONObject.NULL : route)
        .put("error", error == null ? JSONObject.NULL : error)
        .put("preview", true)
        .put("connected", live)
        .put("transport", "wifi")
        .put("origin", live ? cached.origin : JSONObject.NULL)
        .put("hostPlayer", live ? cached.host : JSONObject.NULL)
        .put("ssid", live && cached.ssid != null ? cached.ssid : JSONObject.NULL)
        .put("usbSupported", false);
  }
  private void reply(int id, int status, String text) {
    if (destroyed)
      return;
    runOnUiThread(() -> {
      if (!destroyed)
        web.evaluateJavascript(
            "window.laserGameReply(" + id + "," + status + "," + JSONObject.quote(text) + ")",
            null);
    });
  }
  private void error(int id, String code, String message) {
    reply(id, 502,
        "{\"error\":{\"code\":" + JSONObject.quote(code)
            + ",\"message\":" + JSONObject.quote(message) + "}}");
  }
  private final class NativeApi {
    @JavascriptInterface
    public boolean copyText(String text) {
      if (destroyed || text == null || text.length() > 65536
          || text.getBytes(StandardCharsets.UTF_8).length > 65536)
        return false;
      try {
        android.content.ClipboardManager clipboard =
            (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
        if (clipboard == null)
          return false;
        clipboard.setPrimaryClip(
            android.content.ClipData.newPlainText("LaserGame diagnostics", text));
        return true;
      } catch (RuntimeException failure) {
        return false;
      }
    }
    @JavascriptInterface
    public void exportSnapshot(String text) {
      if (destroyed || text == null || text.length() > 65536)
        return;
      runOnUiThread(() -> {
        android.content.Intent send =
            new android.content.Intent(android.content.Intent.ACTION_SEND);
        send.setType("application/json");
        send.putExtra(android.content.Intent.EXTRA_TEXT, text);
        startActivity(android.content.Intent.createChooser(send, "Export diagnostics"));
      });
    }
    @JavascriptInterface
    public void request(int id, String path, String method, String body) {
      int limit = "/api/history".equals(path) ? GameHistory.MAX_RESULT
          : "/api/presets".equals(path)       ? RulePresets.MAX_REQUEST
                                                : 512;
      if (destroyed || !ApiPolicy.allowed(path, method) || body == null || body.length() > limit
          || body.getBytes(StandardCharsets.UTF_8).length > limit) {
        error(id, "INVALID_REQUEST", "Invalid local API request");
        return;
      }
      if ("/api/disconnect".equals(path)) {
        enabled = false;
        link.clear();
        home.pause();
        reply(id, 200, "{}");
        return;
      }
      if("/api/follow-main".equals(path)){
        try{configureMainFollow(body);reply(id,200,"{\"queued\":true}");}
        catch(ApiFailure failure){error(id,failure.code,failure.getMessage());}
        catch(Exception failure){error(id,"INVALID_REQUEST","Invalid Main rediscovery scope");}
        return;
      }
      boolean connecting = "/api/connect".equals(path) || "/api/refresh".equals(path);
      if (connecting) {
        try {
          configureConnection(body, "/api/refresh".equals(path));
        } catch (ApiFailure failure) {
          error(id, failure.code, failure.getMessage());
          return;
        } catch (Exception failure) {
          error(id, "INVALID_REQUEST", "Invalid connection options");
          return;
        }
      }
      GameLink.Ticket<Network> intended =
          "POST".equals(method) && !connecting ? link.ticket() : null;
      try {
        worker.execute(() -> handle(id, path, method, body, intended));
      } catch (java.util.concurrent.RejectedExecutionException ignored) {
        error(id, "BUSY", "A connection request is still pending");
      }
    }
    @JavascriptInterface
    public void requestBinary(int id, String path, String method, String base64) {
      if (destroyed || !ApiPolicy.allowedBinary(path, method)) {
        error(id, "INVALID_REQUEST", "Invalid packed game control route");
        return;
      }
      final ControlWire.Command command;
      try {
        command = ControlWire.base64(base64);
      } catch (IllegalArgumentException invalid) {
        error(id, "INVALID_REQUEST", invalid.getMessage());
        return;
      }
      GameLink.Ticket<Network> intended = link.ticket();
      ControlWire.Proof scoped = controlProof;
      if (intended == null) {
        error(
            id, "NOT_CONNECTED", "Connect to a live gun before sending controls; nothing was sent");
        return;
      }
      if (command.version!=4 || !scoped.allows(intended.generation)) {
        error(id, "FIRMWARE_UPDATE_REQUIRED",
            "Wait for a confirmed firmware 4.8 control API before sending commands");
        return;
      }
      if (!scoped.matches(intended.generation, command.expectedMainId, command.expectedMainTerm)) {
        error(id, "MAIN_CHANGED", "Main changed before the control was queued; nothing was sent");
        return;
      }
      try {
        controlWorker.execute(() -> handleBinary(id, command, intended, scoped));
      } catch (java.util.concurrent.RejectedExecutionException ignored) {
        error(id, "BUSY", "A connection request is still pending; the command was not sent");
      }
    }
  }
  private void handle(
      int id, String path, String method, String body, GameLink.Ticket<Network> intended) {
    GameLink.Ticket<Network> ticket = null;
    long requestEpoch = connectionEpoch;
    if ("/api/result".equals(path)) {
      readHistorical(id);
      return;
    }
    if ("/api/presets".equals(path)) {
      try {
        JSONObject result = "GET".equals(method) ? presets.read() : presets.change(body);
        reply(id, 200, result.toString());
      } catch (IOException failure) {
        error(id, "PRESETS_STORAGE_FAILED", "Presets could not be read or saved");
      } catch (Exception failure) {
        error(id, "PRESETS_INVALID",
            failure.getMessage() == null ? "Invalid presets" : failure.getMessage());
      }
      return; // Local presets never open a gun socket or change its active rules.
    }
    if ("/api/history".equals(path) || path.startsWith("/api/debug/")) {
      try {
        JSONObject result;
        if ("/api/history".equals(path))
          result = "GET".equals(method) ? history.read() : history.append(body);
        else
          result = debug.read(path.substring("/api/debug/".length()), sourceFacts());
        reply(id, 200, result.toString());
      } catch (Exception failure) {
        error(id, "/api/history".equals(path) ? "INVALID_HISTORY" : "DEBUG_UNAVAILABLE",
            failure.getMessage() == null ? "Local data unavailable" : failure.getMessage());
      }
      return; // Local files/cached diagnostics never open a gun socket.
    }
    try {
      if ("/api/source".equals(path)) {
        reply(id, 200, sourceFacts().toString());
        return;
      }
      boolean connecting = "/api/connect".equals(path) || "/api/refresh".equals(path);
      boolean modifying = "POST".equals(method) && !connecting;
      if (modifying) {
        if (intended == null || !link.current(intended) || !routeCurrent(intended))
          throw new ApiFailure(
              "WIFI_CHANGED", "Wi-Fi changed before the control was sent; it was not repeated");
        ticket = intended;
      } else
        ticket = selectNetwork();
      String endpoint = connecting ? "/api/devices" : path;
      if ("POST".equals(method) && !connecting && !link.connected())
        throw new ApiFailure("NOT_CONNECTED", "Wait for a live gun report before sending controls");
      if (compactGeneration != ticket.generation) {
        compactGeneration = ticket.generation;
        compactRejected = false;
        controlProof = new ControlWire.Proof(ticket.generation, false);
      }
      Result result;
      boolean compact = "/api/devices".equals(endpoint) && !compactRejected;
      if (compact) {
        result = requestOnWifi(ticket, "/api/monitor", "GET", "");
        if (result.status == 404) {
          // This is a read-only fallback, never a repeated control.
          compactRejected = true;
          compact = false;
          result = requestOnWifi(ticket, endpoint, "GET", "");
        } else if (result.status == 200) {
          if (!MonitorWire.MIME.equals(result.mime))
            throw new ApiFailure("INVALID_RESPONSE", "Invalid compact monitor content type");
          // JSONObject(Map) wraps unknown Java nulls as JSONObject.NULL, including nested records.
          try {
            result = new Result(200, new JSONObject(MonitorWire.withResultPending(
                MonitorWire.decode(result.bytes), result.resultPendingHeader)).toString());
          } catch (IllegalArgumentException malformed) {
            throw new ApiFailure("INVALID_RESPONSE", malformed.getMessage());
          }
        }
      } else
        result =
            requestOnWifi(ticket, endpoint, connecting ? "GET" : method, connecting ? "" : body);
      if ("/api/devices".equals(endpoint)) {
        int host = validate(result);
        JSONObject data = new JSONObject(result.text);
        ConnectionOptions selected=connection;
        if(selected.expectedMain!=0&&(host!=selected.expectedHost||data.optInt("mainPlayer")!=selected.expectedMain||data.optLong("mainTerm")!=selected.expectedTerm))
          throw new ApiFailure("MAIN_FOLLOW_PENDING","Waiting for the exact selected Main. Join its Gun Wi-Fi or check home Wi-Fi.");
        data.put("origin", ticket.origin);
        int pages = data.optInt("pages", 1);
        if (!MonitorWire.validJsonPages(pages) || data.optInt("page", 0) != 0)
          throw new ApiFailure("INVALID_RESPONSE", "Invalid snapshot page count");
        org.json.JSONArray devices = data.getJSONArray("devices");
        if (pages > 1 && devices.length() > 8)
          throw new ApiFailure("INVALID_RESPONSE", "Invalid snapshot page size");
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (int i = 0; i < devices.length(); i++)
          seen.add(devices.getJSONObject(i).getString("mac"));
        for (int page = 1; page < pages; page++) {
          Result part = requestOnWifi(ticket, "/api/devices/" + page, "GET", "");
          if (validate(part) != host)
            throw new ApiFailure("WIFI_CHANGED", "Gun identity changed while reading reports");
          JSONObject next = new JSONObject(part.text);
          if (next.optLong("mainTerm") != data.optLong("mainTerm")
              || next.optInt("mainPlayer") != data.optInt("mainPlayer")
              || next.optInt("page", -1) != page || next.optInt("pages") != pages)
            throw new ApiFailure("MAIN_CHANGED", "Source changed while reading reports");
          org.json.JSONArray entries = next.getJSONArray("devices");
          if (entries.length() > 8 || devices.length() + entries.length() > MonitorWire.MAX_DEVICES)
            throw new ApiFailure("RESPONSE_TOO_LARGE", "Invalid snapshot page size");
          for (int i = 0; i < entries.length(); i++) {
            if (!seen.add(entries.getJSONObject(i).getString("mac")))
              throw new ApiFailure(
                  "SOURCE_CHANGED", "Device registry changed while reading reports");
            devices.put(entries.get(i));
          }
        }
        result = new Result(200, data.toString());
        if (result.text.getBytes(StandardCharsets.UTF_8).length > 65536)
          throw new ApiFailure("RESPONSE_TOO_LARGE", "Combined snapshot exceeded 64 KB");
        if (!link.confirm(ticket, host))
          throw new ApiFailure(
              "WIFI_CHANGED", "Wi-Fi changed during the request. Reconnecting automatically.");
        controlProof = ControlWire.Proof.report(ticket.generation, data);
        lastReport = new CachedReport(ticket, host, result.text, reportedSsid(data, ticket.route));
        debug.update(data, java.time.Instant.ofEpochMilli(lastReport.capturedAt).toString());
        connectionError = null;
      } else if (!link.current(ticket))
        throw new ApiFailure(
            "WIFI_CHANGED", "Wi-Fi changed. Control was not confirmed; it will not be repeated.");
      reply(id, connecting ? 200 : result.status,
          connecting ? sourceFacts().toString() : result.text);
    } catch (ApiFailure failure) {
      boolean currentAttempt =
          requestEpoch == connectionEpoch && (ticket == null || link.current(ticket));
      if (ticket != null)
        link.fail(ticket);
      if (currentAttempt)
        connectionError = newError(failure.code, failure.getMessage());
      error(id, failure.code, failure.getMessage());
    } catch (SocketTimeoutException failure) {
      boolean currentAttempt =
          requestEpoch == connectionEpoch && (ticket == null || link.current(ticket));
      if (ticket != null) {
        link.fail(ticket);
        home.refresh(ticket.network);
      }
      if (currentAttempt)
        connectionError = newError("TIMEOUT", "The gun API timed out.");
      error(id, "TIMEOUT", "The gun API timed out. Rediscovering it on the current Wi-Fi.");
    } catch (IOException failure) {
      boolean currentAttempt =
          requestEpoch == connectionEpoch && (ticket == null || link.current(ticket));
      if (ticket != null) {
        link.fail(ticket);
        home.refresh(ticket.network);
      }
      if (currentAttempt)
        connectionError = newError("NETWORK_UNREACHABLE", "Gun unavailable on this Wi-Fi.");
      error(id, "NETWORK_UNREACHABLE",
          "Gun unavailable. Keep it powered and on the same Wi-Fi; the app will reconnect "
              + "automatically.");
    } catch (Exception failure) {
      boolean currentAttempt =
          requestEpoch == connectionEpoch && (ticket == null || link.current(ticket));
      if (ticket != null)
        link.fail(ticket);
      if (currentAttempt)
        connectionError = newError("INVALID_RESPONSE", "Invalid game API response");
      error(id, "INVALID_RESPONSE", "Invalid game API response");
    }
  }
  private static String newError(String code, String message) {
    return "{\"code\":" + JSONObject.quote(code) + ",\"message\":" + JSONObject.quote(message)
        + "}";
  }
  private void readHistorical(int id) {
    GameLink.Ticket<Network> ticket = null;
    try {
      ticket = selectNetwork();
      Result result = requestOnWifi(
          ticket, "/api/result", "GET", new byte[0], MonitorWire.MIME, MonitorWire.MAX_BYTES);
      if (result.status != 200)
        throw new ApiFailure(
            "RESULT_UNAVAILABLE", "No readable frozen result (HTTP " + result.status + ")");
      if (!MonitorWire.MIME.equals(result.mime))
        throw new ApiFailure("INVALID_RESULT", "Frozen result has the wrong content type");
      JSONObject data = new JSONObject(MonitorWire.decode(result.bytes));
      JSONObject descriptor = data.optJSONObject("meta");
      if ((result.bytes[3] != 3 && result.bytes[3] != 4) || descriptor == null
          || !Boolean.TRUE.equals(descriptor.opt("descriptorKnown"))
          || !Boolean.TRUE.equals(descriptor.opt("gameEnded")))
        throw new ApiFailure("INVALID_RESULT", "Frozen result is not a confirmed ended game");
      if (!link.current(ticket) || !routeCurrent(ticket))
        throw new ApiFailure("WIFI_CHANGED", "Wi-Fi changed while reading the result");
      reply(id, 200, data.toString());
      // Deliberately do not confirm the live link, publish proof, or replace cached live reports.
    } catch (ApiFailure failure) {
      if (ticket != null && "WIFI_CHANGED".equals(failure.code))
        link.fail(ticket);
      error(id, failure.code, failure.getMessage());
    } catch (IOException failure) {
      if (ticket != null)
        link.fail(ticket);
      error(id, "NETWORK_UNREACHABLE", "Frozen result could not be read on this Wi-Fi");
    } catch (Exception failure) {
      error(id, "INVALID_RESULT", "Frozen result is corrupt or incompatible");
    }
  }
  private void handleBinary(int id, ControlWire.Command command, GameLink.Ticket<Network> intended,
      ControlWire.Proof scoped) {
    try {
      if (intended == null)
        throw new ApiFailure(
            "NOT_CONNECTED", "Connect to a live gun before sending controls; nothing was sent");
      if (!link.current(intended) || !routeCurrent(intended))
        throw new ApiFailure(
            "WIFI_CHANGED", "Wi-Fi changed before the control was sent; it was not repeated");
      if (!scoped.allows(intended.generation))
        throw new ApiFailure("FIRMWARE_UPDATE_REQUIRED",
            "Wait for a confirmed firmware 4.3 control API before sending commands");
      if (!scoped.matches(intended.generation, command.expectedMainId, command.expectedMainTerm)
          || !controlProof.sameAuthority(scoped))
        throw new ApiFailure(
            "MAIN_CHANGED", "Main changed before dispatch; the command was not sent");
      Result result = requestOnWifi(
          intended, "/api/command", "POST", command.bytes, ControlWire.MIME, ControlWire.ACK_BYTES);
      if (!link.current(intended) || !routeCurrent(intended))
        throw new ApiFailure(
            "WIFI_CHANGED", "Wi-Fi changed. The control was not confirmed or repeated");
      if (!controlProof.sameAuthority(scoped))
        throw new ApiFailure(
            "MAIN_CHANGED", "Main changed before confirmation; the command was not repeated");
      if (!ControlWire.ACK_MIME.equals(result.mime))
        throw new ApiFailure("INVALID_RESPONSE",
            "Invalid control acknowledgement content type; the command was not repeated");
      Map<String, Object> ack;
      try {
        ack = ControlWire.ack(result.bytes, result.status, command.requestId,command.version);
      } catch (IllegalArgumentException malformed) {
        throw new ApiFailure(
            "INVALID_RESPONSE", malformed.getMessage() + "; the command was not repeated");
      }
      reply(id, result.status, new JSONObject(ack).toString());
    } catch (ApiFailure failure) {
      if (intended != null && !"FIRMWARE_UPDATE_REQUIRED".equals(failure.code))
        link.fail(intended);
      error(id, failure.code, failure.getMessage());
    } catch (SocketTimeoutException failure) {
      if (intended != null) {
        link.fail(intended);
        home.refresh(intended.network);
      }
      error(id, "TIMEOUT", "No acknowledgement. The command may have applied; it was not repeated");
    } catch (IOException failure) {
      if (intended != null) {
        link.fail(intended);
        home.refresh(intended.network);
      }
      error(
          id, "NETWORK_UNREACHABLE", "Gun unavailable. The command was not confirmed or repeated");
    } catch (Exception failure) {
      if (intended != null)
        link.fail(intended);
      error(id, "INVALID_RESPONSE", "Invalid control reply; the command was not repeated");
    }
  }
  private static final class Result {
    final int status;
    final String text, mime, resultPendingHeader;
    final byte[] bytes;
    Result(int status, String text) {
      this(status, text.getBytes(StandardCharsets.UTF_8), null);
    }
    Result(int status, byte[] bytes, String contentType) {
      this(status, bytes, contentType, null);
    }
    Result(int status, byte[] bytes, String contentType, String resultPendingHeader) {
      this.status = status;
      this.bytes = bytes;
      text = new String(bytes, StandardCharsets.UTF_8);
      mime = contentType == null ? "" : contentType.split(";", 2)[0].trim();
      this.resultPendingHeader = resultPendingHeader;
    }
  }
  private static final class ApiFailure extends Exception {
    final String code;
    ApiFailure(String code, String message) {
      super(message);
      this.code = code;
    }
  }
  private static int validate(Result result) throws Exception {
    if (result.status == 401)
      throw new ApiFailure("FIRMWARE_UPDATE_REQUIRED",
          "Install gun firmware 4.0 for this app; game access uses the protected Wi-Fi");
    if (result.status == 503)
      throw new ApiFailure("HOST_BUSY", "The gun API is busy; waiting for a fresh report");
    if (result.status != 200)
      throw new ApiFailure("API_UNAVAILABLE", "Gun API returned HTTP " + result.status);
    JSONObject data = new JSONObject(result.text);
    int host = data.optInt("hostPlayer");
    if (!data.has("demo") || data.getBoolean("demo") || data.optInt("protocol") != 5
        || data.optJSONArray("devices") == null || !ApiPolicy.hostId(host))
      throw new ApiFailure(
          "PROTOCOL_MISMATCH", "This is not real protocol-v5 game data with a valid host identity");
    org.json.JSONArray devices = data.getJSONArray("devices");
    if (devices.length() > MonitorWire.MAX_DEVICES)
      throw new ApiFailure("RESPONSE_TOO_LARGE", "The source returned more than 48 devices");
    for (int i = 0; i < devices.length(); i++) {
      JSONObject device = devices.getJSONObject(i);
      Object value = device.opt("id");
      int deviceId = device.optInt("id", -1);
      if (!(value instanceof Number) || ((Number) value).doubleValue() != deviceId
          || !ApiPolicy.device(device.optString("kind"), deviceId, device.optString("mac")))
        throw new ApiFailure("INVALID_RESPONSE", "A device report has an invalid identity");
    }
    return host;
  }
  private Result requestOnWifi(
      GameLink.Ticket<Network> ticket, String path, String method, String body) throws Exception {
    return requestOnWifi(ticket, path, method, body.getBytes(StandardCharsets.UTF_8),
        "application/x-www-form-urlencoded",
        "/api/monitor".equals(path) ? MonitorWire.MAX_BYTES : 65536);
  }
  private Result requestOnWifi(GameLink.Ticket<Network> ticket, String path, String method,
      byte[] body, String contentType, int limit) throws Exception {
    if (!link.current(ticket) || !routeCurrent(ticket))
      throw new ApiFailure("WIFI_CHANGED", "The game route changed; request was not sent");
    // Bind this socket, not the process. Cellular remains the internet route.
    HttpURLConnection connection =
        (HttpURLConnection) ticket.network.openConnection(new URL(ticket.origin + path));
    try {
      int readWindow = "/api/command".equals(path) ? 7000 : 3000;
      connection.setConnectTimeout(3000);
      connection.setReadTimeout(readWindow);
      connection.setInstanceFollowRedirects(false);
      connection.setUseCaches(false);
      connection.setRequestMethod(method);
      if ("POST".equals(method)) {
        connection.setDoOutput(true);
        connection.setRequestProperty("Content-Type", contentType);
        connection.setRequestProperty("X-LaserGame-Control", "1");
        connection.setFixedLengthStreamingMode(body.length);
        try (java.io.OutputStream stream = connection.getOutputStream()) {
          if (!link.current(ticket) || !routeCurrent(ticket))
            throw new ApiFailure("WIFI_CHANGED",
                "Wi-Fi changed before the control body was sent; it was not repeated");
          stream.write(body);
        }
      }
      long deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(readWindow);
      int status = connection.getResponseCode();
      java.io.InputStream input =
          status >= 400 ? connection.getErrorStream() : connection.getInputStream();
      if (input == null)
        return new Result(status, "{}");
      try (java.io.InputStream stream = input;
          ByteArrayOutputStream output = new ByteArrayOutputStream()) {
        byte[] chunk = new byte[Math.min(4096, limit)];
        int count;
        while (true) {
          long remaining = deadline - System.nanoTime();
          if (remaining <= 0)
            throw new SocketTimeoutException();
          connection.setReadTimeout((int) Math.max(1, TimeUnit.NANOSECONDS.toMillis(remaining)));
          count = stream.read(chunk);
          if (count == -1)
            break;
          if (output.size() + count > limit)
            throw new ApiFailure("RESPONSE_TOO_LARGE", "Gun reply exceeded its size limit");
          output.write(chunk, 0, count);
        }
        return new Result(status, output.toByteArray(), connection.getContentType(),
            "/api/monitor".equals(path) ? connection.getHeaderField("X-LaserGame-Result-Pending") : null);
      }
    } finally {
      connection.disconnect();
    }
  }
  @Override
  protected void onStart() {
    super.onStart(); foreground = true;
    if (home != null) { home.resume(); refreshDiscovery = true; }
  }
  @Override
  protected void onStop() {
    foreground = false;
    if (home != null) home.pause();
    super.onStop();
  }
  @Override
  protected void onDestroy() {
    destroyed = true;
    enabled = false;
    link.clear();
    home.close();
    worker.shutdownNow();
    controlWorker.shutdownNow();
    connectivity.unregisterNetworkCallback(monitor);
    web.removeJavascriptInterface("LaserGameNative");
    web.destroy();
    super.onDestroy();
  }
}
