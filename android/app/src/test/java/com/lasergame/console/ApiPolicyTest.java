package com.lasergame.console;
import org.junit.Test;
import static org.junit.Assert.*;
public class ApiPolicyTest {
    @Test public void localPathsOnly() {
        assertTrue(ApiPolicy.allowed("/api/devices", "GET"));
        assertTrue(ApiPolicy.allowed("/api/match", "POST"));
        assertFalse(ApiPolicy.allowed("http://example.com", "GET"));
        assertFalse(ApiPolicy.allowed("/api/match", "GET"));
        assertFalse(ApiPolicy.allowed("/restart", "POST"));
        assertFalse(ApiPolicy.allowed("/api/devices", "POST"));
    }
    @Test public void exactGunIdentity() {
        assertTrue(ApiPolicy.ssid("LaserGame-5"));
        assertFalse(ApiPolicy.ssid("LaserGame-0"));
        assertFalse(ApiPolicy.ssid("LaserGame-10"));
        assertFalse(ApiPolicy.ssid("Home-WiFi"));
    }
    @Test public void credentialsBounded() {
        assertTrue(ApiPolicy.wifiPassword("test-password"));
        assertFalse(ApiPolicy.wifiPassword("short"));
        assertFalse(ApiPolicy.password("x".repeat(64)));
        assertFalse(ApiPolicy.password("bad\0password"));
        assertFalse(ApiPolicy.password("é".repeat(32)));
    }
}
