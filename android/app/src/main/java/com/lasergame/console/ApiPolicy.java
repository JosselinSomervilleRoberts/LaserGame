package com.lasergame.console;

/** Pure request allowlist. No arbitrary URLs can reach the native Wi-Fi bridge. */
final class ApiPolicy {
    static final String ORIGIN = "http://192.168.4.1";
    static boolean allowed(String path, String method) {
        return ("GET".equals(method) && ("/api/source".equals(path) || "/api/devices".equals(path))) ||
            ("POST".equals(method) && ("/api/connect".equals(path) || "/api/disconnect".equals(path) ||
             "/api/control".equals(path) || "/api/match".equals(path) || "/api/maintenance".equals(path)));
    }
    static boolean ssid(String value) { return value != null && value.matches("LaserGame-[1-9]"); }
    static boolean password(String value) {
        return value != null && value.length() >= 1 && value.getBytes(java.nio.charset.StandardCharsets.UTF_8).length <= 63 && value.indexOf('\0') < 0;
    }
    static boolean wifiPassword(String value) { return password(value) && value.length() >= 8; }
}
