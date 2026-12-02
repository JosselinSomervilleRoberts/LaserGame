package com.lasergame.console;

/** Pure request allowlist. No arbitrary URLs can reach the native Wi-Fi bridge. */
final class ApiPolicy {
  static final String ORIGIN = "http://192.168.4.1";
  static String assetType(String path) {
    if (path == null)
      return null;
    switch (path) {
      case "/":
        return "text/html";
      case "/style.css":
        return "text/css";
      case "/app.js":
      case "/transport.mjs":
      case "/model.mjs":
      case "/demo.mjs":
      case "/updates.mjs":
      case "/control-wire.mjs":
      case "/arena.mjs":
      case "/history.mjs":
      case "/equipment-config.mjs":
      case "/lcd-icons.mjs":
      case "/lcd-icon-view.mjs":
      case "/timeline.mjs":
        return "text/javascript";
      default:
        return null;
    }
  }
  static boolean allowed(String path, String method) {
    return ("GET".equals(method)
               && ("/api/source".equals(path) || "/api/devices".equals(path)
                   || "/api/history".equals(path) || "/api/result".equals(path)
                   || "/api/presets".equals(path) || "/api/debug/inventory".equals(path)
                   || "/api/debug/log".equals(path) || "/api/debug/bundle".equals(path)))
        || ("POST".equals(method)
            && ("/api/connect".equals(path) || "/api/disconnect".equals(path)
                || "/api/refresh".equals(path) || "/api/history".equals(path)
                || "/api/presets".equals(path) || "/api/follow-main".equals(path)));
  }
  static boolean allowedBinary(String path, String method) {
    return "POST".equals(method) && "/api/command".equals(path);
  }
  static int firmwareCode(String label) {
    if (label == null || !label.matches("[0-9]{1,3}\\.[0-9]{1,2}"))
      return 0;
    String[] parts = label.split("\\.");
    int code = Integer.parseInt(parts[0]) * 100 + Integer.parseInt(parts[1]);
    return code <= 65535 ? code : 0;
  }
  static boolean controlCapability(Object marker, String firmware) {
    return marker instanceof Number && ((Number) marker).doubleValue() == 4
        && firmwareCode(firmware) >= 408;
  }
  static boolean hostId(int value) {
    return value >= 1 && value <= 15;
  }
  static boolean device(String kind, int id, String mac) {
    int maximum = "gun".equals(kind) ? 15 : "target".equals(kind) ? 254 : 0;
    if (id < 1 || id > maximum)
      return false;
    String suffix = Integer.toHexString(id);
    if (suffix.length() == 1)
      suffix = "0" + suffix;
    return ("32:32:32:32:" + ("gun".equals(kind) ? "32" : "50") + ":" + suffix).equals(mac);
  }
  static boolean arenaAddress(String address, int prefix) {
    if (address == null || prefix != 24)
      return false;
    String[] parts = address.split("\\.");
    if (parts.length != 4 || !"192".equals(parts[0]) || !"168".equals(parts[1])
        || !"4".equals(parts[2]))
      return false;
    try {
      int last = Integer.parseInt(parts[3]);
      return last >= 2 && last <= 254;
    } catch (NumberFormatException ignored) {
      return false;
    }
  }
  static long ipv4(String address) {
    if (address == null)
      return -1;
    String[] parts = address.split("\\.", -1);
    if (parts.length != 4)
      return -1;
    long value = 0;
    for (String part : parts) {
      if (!part.matches("0|[1-9][0-9]{0,2}"))
        return -1;
      int octet = Integer.parseInt(part);
      if (octet > 255)
        return -1;
      value = (value << 8) | octet;
    }
    return value;
  }
  static boolean privateAddress(String address) {
    long ip = ipv4(address);
    if (ip < 0)
      return false;
    return (ip >>> 24) == 10 || (ip >>> 20) == 0xac1 || (ip >>> 16) == 0xc0a8;
  }
  static boolean localEndpoint(String local, int prefix, String remote, int port) {
    if (port != 80 || prefix < 1 || prefix > 32 || !privateAddress(local)
        || !privateAddress(remote))
      return false;
    long mask = (0xffffffffL << (32 - prefix)) & 0xffffffffL;
    long source = ipv4(local), target = ipv4(remote);
    return source != target && (source & mask) == (target & mask)
        && (prefix > 30 || ((target & ~mask) != 0 && (target & ~mask) != (0xffffffffL ^ mask)));
  }
  static int serviceGun(String name, String type) {
    if (!"_lasergame._tcp.".equals(type) && !"_lasergame._tcp".equals(type))
      return 0;
    if (name == null || !name.matches("lasergame-gun-(?:[1-9]|1[0-5])"))
      return 0;
    return Integer.parseInt(name.substring("lasergame-gun-".length()));
  }
  static String origin(String address, int port) {
    return port == 80 && privateAddress(address) ? "http://" + address : null;
  }
  static String originAddress(String origin) {
    try {
      java.net.URI uri = new java.net.URI(origin);
      return "http".equals(uri.getScheme()) && privateAddress(uri.getHost())
              && (uri.getPort() == -1 || uri.getPort() == 80) && uri.getRawUserInfo() == null
              && uri.getRawQuery() == null && uri.getRawFragment() == null
              && (uri.getRawPath() == null || uri.getRawPath().isEmpty())
          ? uri.getHost()
          : null;
    } catch (Exception ignored) {
      return null;
    }
  }
}
