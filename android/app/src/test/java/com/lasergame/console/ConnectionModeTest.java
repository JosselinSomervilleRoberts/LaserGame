package com.lasergame.console;

import static org.junit.Assert.*;

import org.junit.Test;

public class ConnectionModeTest {
  @Test
  public void autoPrefersGunAndExplicitModesNeverFallThrough() {
    assertEquals(0, ConnectionMode.AUTO.priority(true, true));
    assertEquals(1, ConnectionMode.AUTO.priority(false, true));
    assertEquals(-1, ConnectionMode.GUN.priority(false, true));
    assertEquals(-1, ConnectionMode.HOME.priority(true, true));
    for (ConnectionMode mode : ConnectionMode.values())
      assertEquals(-1, mode.priority(false, false));
    assertEquals(-1, ConnectionMode.USB.priority(true, true));
    assertEquals(-1, ConnectionMode.USB.priority(false, true));
  }

  @Test
  public void unsupportedAndMalformedModesAreNotSilentlyAuto() {
    assertEquals(ConnectionMode.USB, ConnectionMode.parse("usb"));
    assertEquals(ConnectionMode.HOME, ConnectionMode.parse("home"));
    assertNull(ConnectionMode.parse("wifi"));
    assertNull(ConnectionMode.parse("AUTO"));
    assertNull(ConnectionMode.parse(null));
  }

  @Test
  public void modeChangeCancelsQueuedControlsEvenOnTheSameWifi() {
    GameLink<String> link = new GameLink<>();
    GameLink.Ticket<String> before = link.select("wifi", "http://192.168.4.1");
    assertTrue(link.confirm(before, 5));
    link.clear();
    GameLink.Ticket<String> after = link.select("wifi", "http://192.168.4.1");
    assertTrue(link.confirm(after, 5));
    assertFalse(link.current(before));
    assertTrue(link.current(after));
    GameLink.Ticket<String> typed = link.select("wifi", "http://192.168.4.1", 0, "gun");
    assertTrue(link.confirm(typed, 5));
    GameLink.Ticket<String> home = link.select("wifi", "http://192.168.4.1", 0, "home");
    assertFalse(link.current(typed));
    assertEquals("home", home.route);
  }
}
