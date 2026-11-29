package com.lasergame.console;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.net.wifi.WifiNetworkSpecifier;
import android.os.Build;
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
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final String APP_HOST = "app.lasergame.invalid";
    private static final Map<String, String> ASSETS = Map.of(
        "/", "text/html", "/style.css", "text/css", "/app.js", "text/javascript",
        "/transport.mjs", "text/javascript", "/model.mjs", "text/javascript", "/demo.mjs", "text/javascript");
    private WebView web;
    private ConnectivityManager connectivity;
    private volatile Network gameNetwork;
    private volatile ConnectivityManager.NetworkCallback callback;
    private volatile String password = "", ssid = "LaserGame-1";
    private volatile boolean verified = false, destroyed = false;
    private final ThreadPoolExecutor worker = new ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(4));
    private volatile CountDownLatch permissionWait;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        connectivity = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        web = new WebView(this);
        web.setBackgroundColor(0xff141415);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.addJavascriptInterface(new NativeApi(), "LaserGameNative");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !internal(request.getUrl());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String type = ASSETS.get(uri.getPath());
                if (!internal(uri) || type == null || !"GET".equals(request.getMethod()))
                    return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", Map.of(), null);
                try {
                    return new WebResourceResponse(type, "UTF-8", getAssets().open("/".equals(uri.getPath()) ? "index.html" : uri.getPath().substring(1)));
                } catch (IOException error) { return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found", Map.of(), null); }
            }
        });
        setContentView(web);
        web.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        web.loadUrl("https://" + APP_HOST + "/");
    }
    private static boolean internal(Uri uri) { return "https".equals(uri.getScheme()) && APP_HOST.equals(uri.getHost()) && (uri.getPort() == -1 || uri.getPort() == 443); }
    private String permission() { return Build.VERSION.SDK_INT >= 33 ? Manifest.permission.NEARBY_WIFI_DEVICES : Manifest.permission.ACCESS_FINE_LOCATION; }
    private boolean ensurePermission() throws InterruptedException {
        if (checkSelfPermission(permission()) == PackageManager.PERMISSION_GRANTED) return true;
        CountDownLatch wait = new CountDownLatch(1);
        permissionWait = wait;
        runOnUiThread(() -> requestPermissions(Build.VERSION.SDK_INT >= 33 ? new String[]{permission()} :
            new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, 1));
        boolean answered = wait.await(25, TimeUnit.SECONDS);
        permissionWait = null;
        return answered && checkSelfPermission(permission()) == PackageManager.PERMISSION_GRANTED;
    }
    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == 1 && permissionWait != null) permissionWait.countDown();
    }
    private synchronized void disconnect() {
        verified = false; gameNetwork = null; password = "";
        if (callback != null) {
            try { connectivity.unregisterNetworkCallback(callback); } catch (IllegalArgumentException ignored) { }
            callback = null;
        }
    }
    private void reply(int id, int status, String text) {
        if (destroyed) return;
        runOnUiThread(() -> {
            if (!destroyed) web.evaluateJavascript("window.laserGameReply(" + id + "," + status + "," + JSONObject.quote(text) + ")", null);
        });
    }
    private void error(int id, String code, String message) { reply(id, 502, "{\"error\":{\"code\":" + JSONObject.quote(code) + ",\"message\":" + JSONObject.quote(message) + "}}"); }
    private final class NativeApi {
        @JavascriptInterface public void exportSnapshot(String text) {
            if (destroyed || text == null || text.length() > 65536) return;
            runOnUiThread(() -> {
                android.content.Intent send = new android.content.Intent(android.content.Intent.ACTION_SEND);
                send.setType("application/json"); send.putExtra(android.content.Intent.EXTRA_TEXT, text);
                startActivity(android.content.Intent.createChooser(send, "Export diagnostics"));
            });
        }
        @JavascriptInterface public void request(int id, String path, String method, String body) {
            if (destroyed || !ApiPolicy.allowed(path, method) || body == null || body.getBytes(StandardCharsets.UTF_8).length > 512) {
                error(id, "INVALID_REQUEST", "Invalid local API request"); return;
            }
            try { worker.execute(() -> handle(id, path, method, body)); }
            catch (java.util.concurrent.RejectedExecutionException ignored) { error(id, "BUSY", "A connection request is still pending"); }
        }
    }
    private void handle(int id, String path, String method, String body) {
        try {
            if ("/api/source".equals(path)) {
                reply(id, 200, "{\"preview\":true,\"connected\":" + verified + ",\"transport\":\"wifi\",\"hostPlayer\":" + ssid.substring(ssid.length() - 1) + ",\"ssid\":" + JSONObject.quote(ssid) + "}"); return;
            }
            if ("/api/disconnect".equals(path)) { disconnect(); reply(id, 200, "{}"); return; }
            if ("/api/connect".equals(path)) { connect(id, new JSONObject(body)); return; }
            if (!verified || gameNetwork == null) { error(id, "NOT_CONNECTED", "Select a host gun and connect"); return; }
            Result result = requestOnWifi(gameNetwork, path, method, body);
            if ("/api/devices".equals(path)) validate(result);
            reply(id, result.status, result.text);
        } catch (ApiFailure failure) { error(id, failure.code, failure.getMessage()); }
        catch (SocketTimeoutException failure) { error(id, "TIMEOUT", "The gun API timed out over Wi-Fi"); }
        catch (SecurityException failure) { disconnect(); error(id, "WIFI_PERMISSION", "Allow nearby Wi-Fi access in Android settings"); }
        catch (IOException failure) { error(id, "NETWORK_UNREACHABLE", "Cannot reach the gun on Wi-Fi. Check its IP settings and power; mobile data can stay on."); }
        catch (InterruptedException failure) { Thread.currentThread().interrupt(); disconnect(); error(id, "CANCELLED", "Connection cancelled"); }
        catch (Exception failure) { error(id, "INVALID_RESPONSE", "Invalid game API request or response"); }
    }
    private void connect(int id, JSONObject input) throws Exception {
        disconnect();
        String requestedSsid = input.optString("ssid"), apiPassword = input.optString("password"), wifiPassword = input.optString("wifiPassword", apiPassword);
        if (!ApiPolicy.ORIGIN.equals(input.optString("url")) || !ApiPolicy.ssid(requestedSsid) ||
            !ApiPolicy.password(apiPassword) || !ApiPolicy.wifiPassword(wifiPassword))
            throw new ApiFailure("INVALID_CONFIG", "Use host gun 1–9, the local API address and a Wi-Fi password of 8–63 characters");
        if (!ensurePermission()) throw new ApiFailure("WIFI_PERMISSION", "Wi-Fi permission was not granted");
        ssid = requestedSsid; password = apiPassword;
        // Reuse a manually connected network, including the static-IP workaround.
        // Asking Android to join again could discard that working configuration.
        for (Network existing : connectivity.getAllNetworks()) {
            NetworkCapabilities capabilities = connectivity.getNetworkCapabilities(existing);
            android.net.LinkProperties links = connectivity.getLinkProperties(existing);
            if (capabilities == null || !capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || links == null) continue;
            boolean local = links.getLinkAddresses().stream().anyMatch(address ->
                address.getPrefixLength() == 24 && address.getAddress().getHostAddress().startsWith("192.168.4."));
            if (!local) continue;
            try {
                Result snapshot = requestOnWifi(existing, "/api/devices", "GET", "");
                validate(snapshot); validateHost(snapshot, ssid);
                ConnectivityManager.NetworkCallback monitor = new ConnectivityManager.NetworkCallback() {
                    @Override public void onLost(Network lost) {
                        if (callback == this && existing.equals(lost)) { gameNetwork = null; verified = false; password = ""; }
                    }
                };
                callback = monitor; gameNetwork = existing;
                connectivity.registerNetworkCallback(new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), monitor);
                verified = true; reply(id, 200, "{\"connected\":true,\"transport\":\"wifi\"}"); return;
            } catch (Exception failure) { disconnect(); throw failure; }
        }
        CountDownLatch wait = new CountDownLatch(1);
        NetworkRequest request = new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .setNetworkSpecifier(new WifiNetworkSpecifier.Builder().setSsid(ssid).setWpa2Passphrase(wifiPassword).build()).build();
        ConnectivityManager.NetworkCallback candidate = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network network) {
                if (callback != this) return;
                gameNetwork = network; wait.countDown();
            }
            @Override public void onUnavailable() { wait.countDown(); }
            @Override public void onLost(Network network) {
                if (callback == this && network.equals(gameNetwork)) { gameNetwork = null; verified = false; password = ""; }
            }
        };
        callback = candidate;
        try {
            connectivity.requestNetwork(request, candidate, 25000);
            if (!wait.await(27, TimeUnit.SECONDS) || gameNetwork == null)
                throw new ApiFailure("WIFI_UNAVAILABLE", "Wi-Fi was cancelled or did not obtain an IP. Keep the gun powered; check Android IP settings.");
            Result snapshot = requestOnWifi(gameNetwork, "/api/devices", "GET", "");
            validate(snapshot);
            validateHost(snapshot, ssid);
            if (gameNetwork == null) throw new ApiFailure("WIFI_LOST", "Gun Wi-Fi disconnected during setup");
            verified = true;
            reply(id, 200, "{\"connected\":true,\"transport\":\"wifi\"}");
        } catch (Exception failure) { disconnect(); throw failure; }
    }
    private static final class Result {
        final int status; final String text;
        Result(int status, String text) { this.status = status; this.text = text; }
    }
    private static final class ApiFailure extends Exception {
        final String code;
        ApiFailure(String code, String message) { super(message); this.code = code; }
    }
    private static void validate(Result result) throws Exception {
        if (result.status == 401 || result.status == 403) throw new ApiFailure("AUTH_FAILED", "The gun rejected the API password");
        if (result.status != 200) throw new ApiFailure("API_UNAVAILABLE", "Gun API returned HTTP " + result.status);
        JSONObject data = new JSONObject(result.text);
        if (!data.has("demo") || data.getBoolean("demo") || data.optInt("protocol") != 4 || data.optJSONArray("devices") == null)
            throw new ApiFailure("PROTOCOL_MISMATCH", "This is not real protocol-v4 game data");
    }
    private static void validateHost(Result result, String ssid) throws Exception {
        if (new JSONObject(result.text).optInt("hostPlayer") != Integer.parseInt(ssid.substring(ssid.length() - 1)))
            throw new ApiFailure("HOST_MISMATCH", "This network reports a different host gun. Check the selected ID.");
    }
    private Result requestOnWifi(Network network, String path, String method, String body) throws Exception {
        // Bind this socket, not the process. Cellular remains the default internet route.
        HttpURLConnection connection = (HttpURLConnection) network.openConnection(new URL(ApiPolicy.ORIGIN + path));
        try {
            connection.setConnectTimeout(3000); connection.setReadTimeout(3000); connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod(method);
            connection.setRequestProperty("Authorization", "Basic " + android.util.Base64.encodeToString(("admin:" + password).getBytes(StandardCharsets.UTF_8), android.util.Base64.NO_WRAP));
            if ("POST".equals(method)) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
                connection.setRequestProperty("X-LaserGame-Control", "1");
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                connection.setFixedLengthStreamingMode(bytes.length);
                try (java.io.OutputStream stream = connection.getOutputStream()) { stream.write(bytes); }
            }
            int status = connection.getResponseCode();
            java.io.InputStream input = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            if (input == null) return new Result(status, "{}");
            try (java.io.InputStream stream = input; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(3);
                byte[] chunk = new byte[4096]; int count;
                while (true) {
                    long remaining = deadline - System.nanoTime();
                    if (remaining <= 0) throw new SocketTimeoutException();
                    connection.setReadTimeout((int) Math.max(1, TimeUnit.NANOSECONDS.toMillis(remaining)));
                    count = stream.read(chunk);
                    if (count == -1) break;
                    if (output.size() + count > 65536) throw new ApiFailure("RESPONSE_TOO_LARGE", "Gun reply exceeded 64 KB");
                    output.write(chunk, 0, count);
                }
                return new Result(status, output.toString(StandardCharsets.UTF_8.name()));
            }
        } finally { connection.disconnect(); }
    }
    @Override protected void onDestroy() {
        destroyed = true; disconnect(); worker.shutdownNow();
        web.removeJavascriptInterface("LaserGameNative"); web.destroy();
        super.onDestroy();
    }
}
