package com.lasergame.console;

import android.app.Activity;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.os.Bundle;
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
  private static final Map<String, String> ASSETS = Map.of("/", "text/html", "/style.css",
      "text/css", "/app.js", "text/javascript", "/transport.mjs", "text/javascript", "/model.mjs",
      "text/javascript", "/demo.mjs", "text/javascript", "/updates.mjs", "text/javascript",
      "/control-wire.mjs", "text/javascript", "/arena.mjs", "text/javascript");
  private WebView web;
  private ConnectivityManager connectivity;
  private final GameLink<Network> link = new GameLink<>();
  private ConnectivityManager.NetworkCallback monitor;
  private HomeDiscovery home;
  private volatile boolean enabled = true, destroyed = false;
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
    home = new HomeDiscovery(
        (android.net.nsd.NsdManager) getSystemService(NSD_SERVICE), new HomeDiscovery.Listener() {
          public boolean active() {
            return enabled && !destroyed;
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
        String type = ASSETS.get(uri.getPath());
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
    return enabled && address != null && localEndpoint(ticket.network, address, 80);
  }
  private GameLink.Ticket<Network> selectNetwork() throws ApiFailure {
    if (!enabled)
      throw new ApiFailure("NOT_CONNECTED", "Press Connect to resume game data");
    // Re-enumerate every request: Android assigns a new handle after rejoin.
    // Wi-Fi settings, including static IP, remain owned by the user/OS.
    for (Network network : connectivity.getAllNetworks()) {
      if (wifi(network) && arena(connectivity.getLinkProperties(network))) {
        home.pause();
        return link.select(network, ApiPolicy.ORIGIN);
      }
    }
    for (Network network : connectivity.getAllNetworks())
      if (wifi(network) && localWifi(connectivity.getLinkProperties(network))) {
        home.resume();
        home.follow(network);
        String origin = home.origin(network);
        if (origin != null && localEndpoint(network, ApiPolicy.originAddress(origin), 80))
          return link.select(network, origin, home.host(network, origin));
        home.refresh(network);
        link.clear();
        throw new ApiFailure("HOME_DISCOVERY",
            "Looking for a gun on this Wi-Fi. Keep Main powered on and connected to the same home "
            + "network.");
      }
    link.clear();
    home.pause();
    throw new ApiFailure("WIFI_NOT_JOINED",
        "Join a gun or your home Wi-Fi in Android settings. Mobile data can stay on.");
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
      if (destroyed || !ApiPolicy.allowed(path, method) || body == null
          || body.getBytes(StandardCharsets.UTF_8).length > 512) {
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
      boolean connecting = "/api/connect".equals(path);
      if (connecting)
        enabled = true;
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
      try {
        controlWorker.execute(() -> handleBinary(id, command, intended));
      } catch (java.util.concurrent.RejectedExecutionException ignored) {
        error(id, "BUSY", "A connection request is still pending; the command was not sent");
      }
    }
  }
  private void handle(
      int id, String path, String method, String body, GameLink.Ticket<Network> intended) {
    GameLink.Ticket<Network> ticket = null;
    try {
      if ("/api/source".equals(path)) {
        int host = link.host();
        String origin = link.origin();
        reply(id, 200,
            "{\"preview\":true,\"connected\":" + link.connected()
                + ",\"transport\":\"wifi\",\"origin\":"
                + (origin == null ? "null" : JSONObject.quote(origin))
                + ",\"hostPlayer\":" + (host == 0 ? "null" : host) + ",\"ssid\":"
                + (host == 0 || !ApiPolicy.ORIGIN.equals(origin)
                        ? "null"
                        : JSONObject.quote("LaserGame-" + host))
                + "}");
        return;
      }
      boolean connecting = "/api/connect".equals(path);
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
            result = new Result(200, new JSONObject(MonitorWire.decode(result.bytes)).toString());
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
        controlProof = new ControlWire.Proof(ticket.generation,
            ApiPolicy.controlCapability(data.opt("controlVersion"), data.optString("firmware")));
      } else if (!link.current(ticket))
        throw new ApiFailure(
            "WIFI_CHANGED", "Wi-Fi changed. Control was not confirmed; it will not be repeated.");
      reply(id, connecting ? 200 : result.status,
          connecting ? "{\"connected\":true,\"transport\":\"wifi\"}" : result.text);
    } catch (ApiFailure failure) {
      if (ticket != null)
        link.fail(ticket);
      error(id, failure.code, failure.getMessage());
    } catch (SocketTimeoutException failure) {
      if (ticket != null) {
        link.fail(ticket);
        home.refresh(ticket.network);
      }
      error(id, "TIMEOUT", "The gun API timed out. Rediscovering it on the current Wi-Fi.");
    } catch (IOException failure) {
      if (ticket != null) {
        link.fail(ticket);
        home.refresh(ticket.network);
      }
      error(id, "NETWORK_UNREACHABLE",
          "Gun unavailable. Keep it powered and on the same Wi-Fi; the app will reconnect "
          + "automatically.");
    } catch (Exception failure) {
      if (ticket != null)
        link.fail(ticket);
      error(id, "INVALID_RESPONSE", "Invalid game API response");
    }
  }
  private void handleBinary(
      int id, ControlWire.Command command, GameLink.Ticket<Network> intended) {
    try {
      if (intended == null)
        throw new ApiFailure(
            "NOT_CONNECTED", "Connect to a live gun before sending controls; nothing was sent");
      if (!link.current(intended) || !routeCurrent(intended))
        throw new ApiFailure(
            "WIFI_CHANGED", "Wi-Fi changed before the control was sent; it was not repeated");
      ControlWire.Proof proof = controlProof;
      if (!proof.allows(intended.generation))
        throw new ApiFailure("FIRMWARE_UPDATE_REQUIRED",
            "Wait for a confirmed firmware 4.1 control API before sending commands");
      Result result = requestOnWifi(
          intended, "/api/command", "POST", command.bytes, ControlWire.MIME, ControlWire.ACK_BYTES);
      if (!link.current(intended) || !routeCurrent(intended))
        throw new ApiFailure(
            "WIFI_CHANGED", "Wi-Fi changed. The control was not confirmed or repeated");
      if (!ControlWire.ACK_MIME.equals(result.mime))
        throw new ApiFailure("INVALID_RESPONSE",
            "Invalid control acknowledgement content type; the command was not repeated");
      Map<String, Object> ack;
      try {
        ack = ControlWire.ack(result.bytes, result.status, command.requestId);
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
    final String text, mime;
    final byte[] bytes;
    Result(int status, String text) {
      this(status, text.getBytes(StandardCharsets.UTF_8), null);
    }
    Result(int status, byte[] bytes, String contentType) {
      this.status = status;
      this.bytes = bytes;
      text = new String(bytes, StandardCharsets.UTF_8);
      mime = contentType == null ? "" : contentType.split(";", 2)[0].trim();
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
      throw new ApiFailure("RESPONSE_TOO_LARGE", "The source returned more than 40 devices");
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
        return new Result(status, output.toByteArray(), connection.getContentType());
      }
    } finally {
      connection.disconnect();
    }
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
