package com.lasergame.console;
import static org.junit.Assert.*;

import org.junit.Test;
public class ApiPolicyTest {
  @org.junit.Test public void mainFollowingIsALocalPostOnly(){
    assertTrue(ApiPolicy.allowed("/api/follow-main","POST"));assertFalse(ApiPolicy.allowed("/api/follow-main","GET"));
    assertFalse(ApiPolicy.allowedBinary("/api/follow-main","POST"));
  }
  @Test
  public void bundledRosterModuleLoadsWithoutAllowingRemoteOrUnlistedAssets() {
    assertEquals("text/html", ApiPolicy.assetType("/"));
    assertEquals("text/css", ApiPolicy.assetType("/style.css"));
    for (String file : new String[] {"app.js", "transport.mjs", "model.mjs", "demo.mjs",
             "updates.mjs", "control-wire.mjs", "arena.mjs", "history.mjs", "equipment-config.mjs", "lcd-icons.mjs", "lcd-icon-view.mjs"})
      assertEquals("text/javascript", ApiPolicy.assetType("/" + file));
    for (String path :
        new String[] {"/config/guns.json", "/private.json", "../equipment-config.mjs",
            "https://example.com/app.js", "/equipment-config.mjs/", "/unknown.mjs"})
      assertNull(ApiPolicy.assetType(path));
    assertNull(ApiPolicy.assetType(null));
  }
  @Test
  public void radioDeviceIdentityIsBoundedAndRoleSpecific() {
    assertTrue(ApiPolicy.device("gun", 5, "32:32:32:32:32:05"));
    assertTrue(ApiPolicy.device("target", 254, "32:32:32:32:50:fe"));
    assertTrue(ApiPolicy.device("gun", 15, "32:32:32:32:32:0f"));
    assertFalse(ApiPolicy.device("gun", 16, "32:32:32:32:32:10"));
    assertFalse(ApiPolicy.device("target", 255, "32:32:32:32:50:ff"));
    assertFalse(ApiPolicy.device("gun", 5, "32:32:32:32:50:05"));
    assertFalse(ApiPolicy.device("other", 5, "32:32:32:32:32:05"));
    assertFalse(ApiPolicy.allowed("/api/config", "POST"));
  }
  @Test
  public void localPathsOnly() {
    assertTrue(ApiPolicy.allowed("/api/devices", "GET"));
    assertFalse(ApiPolicy.allowed("/api/match", "POST"));
    assertFalse(ApiPolicy.allowed("http://example.com", "GET"));
    assertFalse(ApiPolicy.allowed("/api/match", "GET"));
    assertFalse(ApiPolicy.allowed("/restart", "POST"));
    assertFalse(ApiPolicy.allowed("/api/devices", "POST"));
    assertFalse(ApiPolicy.allowed("/api/monitor", "GET"));
    assertTrue(ApiPolicy.allowed("/api/presets", "GET"));
    assertTrue(ApiPolicy.allowed("/api/presets", "POST"));
    assertFalse(ApiPolicy.allowed("/api/presets", "DELETE"));
    assertFalse(ApiPolicy.allowedBinary("/api/presets", "POST"));
  }
  @Test
  public void packedControlsHaveOneRouteAndNoFirmwareUploadAccess() {
    assertTrue(ApiPolicy.allowedBinary("/api/command", "POST"));
    assertFalse(ApiPolicy.allowed("/api/command", "POST"));
    assertFalse(ApiPolicy.allowedBinary("/api/command", "GET"));
    for (String path : new String[] {"/api/ota/status", "/api/ota/fleet", "/api/dispatch",
             "/api/image", "/api/chunk", "/api/firmware", "/api/command?path=/restart",
             "http://192.168.4.1/api/command"}) {
      for (String method : new String[] {"GET", "POST"}) {
        assertFalse(ApiPolicy.allowed(path, method));
        assertFalse(ApiPolicy.allowedBinary(path, method));
      }
    }
  }
  @Test
  public void firmwareCapabilityStillRequiresABoundedVersion() {
    assertEquals(401, ApiPolicy.firmwareCode("4.1"));
    assertEquals(400, ApiPolicy.firmwareCode("4.0"));
    assertEquals(500, ApiPolicy.firmwareCode("5.0"));
    assertEquals(65535, ApiPolicy.firmwareCode("655.35"));
    for (String label : new String[] {"v4.1", "4.100", "999.99", "4.1 extra", "4", "", "-4.1"})
      assertEquals(0, ApiPolicy.firmwareCode(label));
    assertEquals(0, ApiPolicy.firmwareCode(null));
    assertTrue(ApiPolicy.controlCapability(4, "4.8"));
    assertFalse(ApiPolicy.controlCapability(3, "4.3"));
    assertFalse(ApiPolicy.controlCapability(3, "4.2"));
    assertFalse(ApiPolicy.controlCapability(2, "4.3"));
    assertFalse(ApiPolicy.controlCapability(1, "4.1"));
    for (Object marker : new Object[] {"3", true, 1.5, 1, 0})
      assertFalse(ApiPolicy.controlCapability(marker, "4.3"));
    assertFalse(ApiPolicy.controlCapability(null, "4.3"));
  }
  @Test
  public void discoveredHostIdentity() {
    assertTrue(ApiPolicy.hostId(5));
    assertFalse(ApiPolicy.hostId(0));
    assertTrue(ApiPolicy.hostId(15));
    assertFalse(ApiPolicy.hostId(16));
  }
  @Test
  public void connectedArenaSubnetOnly() {
    assertTrue(ApiPolicy.arenaAddress("192.168.4.210", 24));
    assertFalse(ApiPolicy.arenaAddress("192.168.1.210", 24));
    assertFalse(ApiPolicy.arenaAddress("192.168.4.210", 16));
    assertFalse(ApiPolicy.arenaAddress("192.168.4.255", 24));
    assertFalse(ApiPolicy.arenaAddress("bad-address", 24));
  }
  @Test
  public void homeEndpointsArePrivateSameSubnetAndHttpOnly() {
    assertTrue(ApiPolicy.localEndpoint("192.168.1.143", 24, "192.168.1.14", 80));
    assertTrue(ApiPolicy.localEndpoint("10.5.1.9", 16, "10.5.2.8", 80));
    assertTrue(ApiPolicy.localEndpoint("172.31.1.9", 24, "172.31.1.8", 80));
    assertFalse(ApiPolicy.localEndpoint("192.168.1.143", 24, "192.168.2.14", 80));
    assertFalse(ApiPolicy.localEndpoint("192.168.1.143", 24, "8.8.8.8", 80));
    assertFalse(ApiPolicy.localEndpoint("192.168.1.143", 24, "192.168.1.14", 443));
    assertFalse(ApiPolicy.localEndpoint("192.168.1.143", 24, "192.168.1.143", 80));
    assertFalse(ApiPolicy.localEndpoint("192.168.1.143", 24, "192.168.1.0", 80));
    assertFalse(ApiPolicy.localEndpoint("192.168.1.143", 24, "192.168.1.255", 80));
    for (String invalid : new String[] {"127.0.0.1", "100.64.1.2", "172.32.1.1", "bad",
             "192.168.01.1", "192.168.1.256", "::1"})
      assertFalse(ApiPolicy.privateAddress(invalid));
    assertEquals("192.168.1.14", ApiPolicy.originAddress("http://192.168.1.14"));
    for (String invalid : new String[] {"https://192.168.1.14", "http://8.8.8.8",
             "http://example.com", "http://user@192.168.1.14", "http://192.168.1.14/api",
             "http://192.168.1.14?x=1", "http://192.168.1.14#x"})
      assertNull(ApiPolicy.originAddress(invalid));
  }
  @Test
  public void onlyLaserGameServiceIdentityIsAccepted() {
    assertEquals(5, ApiPolicy.serviceGun("lasergame-gun-5", "_lasergame._tcp."));
    assertEquals(0, ApiPolicy.serviceGun("lasergame-gun-0", "_lasergame._tcp."));
    assertEquals(15, ApiPolicy.serviceGun("lasergame-gun-15", "_lasergame._tcp."));
    assertEquals(0, ApiPolicy.serviceGun("lasergame-gun-16", "_lasergame._tcp."));
    assertEquals(0, ApiPolicy.serviceGun("lasergame-gun-5", "_http._tcp."));
    assertEquals(0, ApiPolicy.serviceGun("someone-else", "_lasergame._tcp."));
  }
}
