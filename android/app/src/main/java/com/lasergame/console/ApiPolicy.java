package com.lasergame.console;

/** Pure request allowlist. No arbitrary URLs can reach the native Wi-Fi bridge. */
final class ApiPolicy {
    static final String ORIGIN = "http://192.168.4.1";
    static boolean allowed(String path, String method) {
        return ("GET".equals(method) && ("/api/source".equals(path) || "/api/devices".equals(path))) ||
            ("POST".equals(method) && ("/api/connect".equals(path) || "/api/disconnect".equals(path) ||
             "/api/control".equals(path) || "/api/match".equals(path) || "/api/config".equals(path)));
    }
    static boolean hostId(int value) { return value >= 1 && value <= 9; }
    static boolean device(String kind,int id,String mac) {
        int maximum="gun".equals(kind)?9:"target".equals(kind)?254:0;
        if(id<1||id>maximum)return false;
        String suffix=Integer.toHexString(id);if(suffix.length()==1)suffix="0"+suffix;
        return ("32:32:32:32:"+("gun".equals(kind)?"32":"50")+":"+suffix).equals(mac);
    }
    static boolean arenaAddress(String address, int prefix) {
        if (address == null || prefix != 24) return false;
        String[] parts = address.split("\\.");
        if (parts.length != 4 || !"192".equals(parts[0]) || !"168".equals(parts[1]) || !"4".equals(parts[2])) return false;
        try { int last = Integer.parseInt(parts[3]); return last >= 2 && last <= 254; }
        catch (NumberFormatException ignored) { return false; }
    }
}
