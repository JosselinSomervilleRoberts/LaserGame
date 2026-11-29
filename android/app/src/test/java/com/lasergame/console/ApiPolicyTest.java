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
    @Test public void discoveredHostIdentity() {
        assertTrue(ApiPolicy.hostId(5)); assertFalse(ApiPolicy.hostId(0)); assertFalse(ApiPolicy.hostId(10));
    }
    @Test public void connectedArenaSubnetOnly() {
        assertTrue(ApiPolicy.arenaAddress("192.168.4.210",24));
        assertFalse(ApiPolicy.arenaAddress("192.168.1.210",24));
        assertFalse(ApiPolicy.arenaAddress("192.168.4.210",16));
        assertFalse(ApiPolicy.arenaAddress("192.168.4.255",24));
        assertFalse(ApiPolicy.arenaAddress("bad-address",24));
    }
}
