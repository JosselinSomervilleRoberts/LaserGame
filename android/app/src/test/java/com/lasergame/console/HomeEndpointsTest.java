package com.lasergame.console;
import static org.junit.Assert.*;

import org.junit.Test;
public class HomeEndpointsTest {
  @Test
  public void pausedDiscoveryCannotBeRestartedByLateFollow() {
    HomeEndpoints<String> state = new HomeEndpoints<>();
    long old = state.follow("home");
    state.put("home", old, "lasergame-gun-5", "_lasergame._tcp.", "192.168.1.14", 80);
    state.pause();
    assertTrue(state.paused());
    long late = state.follow("home");
    assertFalse(state.current("home", late));
    assertNull(state.first("home"));
    state.put("home", old, "lasergame-gun-5", "_lasergame._tcp.", "192.168.1.14", 80);
    assertNull(state.first("home"));
    state.resume();
    long resumed = state.follow("home");
    assertFalse(state.current("home", old));
    state.put("home", resumed, "lasergame-gun-5", "_lasergame._tcp.", "192.168.1.17", 80);
    assertEquals("http://192.168.1.17", state.first("home"));
  }
  @Test
  public void lateResolutionCannotPopulateRejoinedWifi() {
    HomeEndpoints<String> state = new HomeEndpoints<>();
    long old = state.follow("old"), current = state.follow("new");
    state.put("old", old, "lasergame-gun-5", "_lasergame._tcp.", "192.168.1.14", 80);
    assertNull(state.first("new"));
    state.put("new", current, "lasergame-gun-5", "_lasergame._tcp.", "192.168.1.14", 80);
    assertEquals("http://192.168.1.14", state.first("new"));
    state.remove("old", old, "lasergame-gun-5", "_lasergame._tcp.");
    assertEquals("http://192.168.1.14", state.first("new"));
    state.clear();
    state.put("new", current, "lasergame-gun-5", "_lasergame._tcp.", "192.168.1.14", 80);
    assertNull(state.first("new"));
  }
  @Test
  public void advertisedAddressChangesAndInvalidServicesAreBounded() {
    HomeEndpoints<String> state = new HomeEndpoints<>();
    long generation = state.follow("home");
    state.put("home", generation, "lasergame-gun-16", "_lasergame._tcp.", "192.168.1.14", 80);
    assertNull(state.first("home"));
    state.put("home", generation, "lasergame-gun-5", "_lasergame._tcp.", "8.8.8.8", 80);
    assertNull(state.first("home"));
    state.put("home", generation, "lasergame-gun-5", "_lasergame._tcp.", "192.168.1.14", 80);
    assertEquals(5, state.host("home", "http://192.168.1.14"));
    assertEquals("http://192.168.1.14",
        state.put("home", generation, "lasergame-gun-5", "_lasergame._tcp.", "192.168.1.17", 80));
    assertEquals("http://192.168.1.17", state.first("home"));
    assertEquals(0, state.host("home", "http://192.168.1.14"));
  }
}
