package com.lasergame.console;
import static org.junit.Assert.*;

import org.junit.Test;
public class GameLinkTest {
  @Test
  public void homeAddressChangeInvalidatesQueuedControlOnSameWifi() {
    GameLink<String> link = new GameLink<>();
    GameLink.Ticket<String> before = link.select("home", "http://192.168.1.14", 5);
    assertTrue(link.confirm(before, 5));
    GameLink.Ticket<String> after = link.select("home", "http://192.168.1.17", 5);
    assertTrue(link.confirm(after, 5));
    assertFalse(link.current(before));
    assertEquals("http://192.168.1.17", link.ticket().origin);
    link.lostEndpoint("home", "http://192.168.1.14");
    assertTrue(link.connected());
    link.lostEndpoint("home", "http://192.168.1.17");
    assertFalse(link.connected());
  }
  @Test
  public void discoveredServiceAndReportedHostMustAgree() {
    GameLink<String> link = new GameLink<>();
    GameLink.Ticket<String> ticket = link.select("home", "http://192.168.1.14", 5);
    assertFalse(link.confirm(ticket, 9));
    assertFalse(link.connected());
    assertTrue(link.confirm(ticket, 5));
  }
  @Test
  public void queuedControlCannotMoveToRejoinedWifi() {
    GameLink<String> link = new GameLink<>();
    assertNull(link.ticket());
    assertTrue(link.confirm(link.select("wifi-1"), 5));
    GameLink.Ticket<String> command = link.ticket();
    assertNotNull(command);
    assertTrue(link.current(command));
    link.lost("wifi-1");
    assertTrue(link.confirm(link.select("wifi-2"), 5));
    assertFalse(link.current(command));
    assertTrue(link.current(link.ticket()));
  }
  @Test
  public void rejoinRecoversWithoutAppRestart() {
    GameLink<String> link = new GameLink<>();
    GameLink.Ticket<String> first = link.select("wifi-1");
    assertTrue(link.confirm(first, 5));
    link.lost("wifi-1");
    assertFalse(link.connected());
    GameLink.Ticket<String> second = link.select("wifi-2");
    assertTrue(link.confirm(second, 5));
    assertTrue(link.connected());
    assertEquals(5, link.host());
    assertFalse(link.confirm(first, 5));
  }
  @Test
  public void lateLostOrFailedCallbackCannotClearNewNetwork() {
    GameLink<String> link = new GameLink<>();
    GameLink.Ticket<String> first = link.select("wifi-1"), second = link.select("wifi-2");
    assertTrue(link.confirm(second, 6));
    link.lost("wifi-1");
    link.fail(first);
    assertTrue(link.connected());
    assertEquals(6, link.host());
  }
  @Test
  public void timeoutRetriesSameNetworkWithFreshGeneration() {
    GameLink<String> link = new GameLink<>();
    GameLink.Ticket<String> first = link.select("wifi");
    link.confirm(first, 5);
    link.fail(first);
    assertFalse(link.connected());
    assertTrue(link.confirm(link.select("wifi"), 5));
    assertFalse(link.confirm(first, 5));
  }
  @Test
  public void invalidHostAndCancelledReplyCannotConnect() {
    GameLink<String> link = new GameLink<>();
    GameLink.Ticket<String> first = link.select("wifi");
    assertFalse(link.confirm(first, 16));
    link.clear();
    assertFalse(link.confirm(first, 5));
    assertFalse(link.connected());
  }
}
