package com.lasergame.console;
import static org.junit.Assert.*;
import java.net.InetAddress;
import java.util.List;
import org.junit.Test;
public class ResolveFenceTest {
  @Test public void timeoutCancellationAndLateCallbacksCannotBlockOrReplaceNewDiscovery() {
    ResolveFence f = new ResolveFence(); long first = f.begin(1000);
    assertTrue(f.busy()); assertFalse(f.expired(first, 8999)); assertTrue(f.expired(first, 9000));
    assertTrue(f.complete(first)); long next = f.begin(9001); assertFalse(f.complete(first));
    assertTrue(f.current(next)); f.clear(); assertFalse(f.complete(next));
    long third = f.begin(10000); assertTrue(f.complete(third)); assertFalse(f.busy());
  }
  @Test public void legacyIpv4RemainsAvailableWithEmptyOrIpv6OnlyModernAddresses() throws Exception {
    InetAddress v4 = InetAddress.getByName("192.168.1.181"), v6 = InetAddress.getByName("fe80::1");
    assertEquals(List.of(v4), HomeEndpoints.addresses(List.of(), v4));
    assertEquals(List.of(v4, v6), HomeEndpoints.addresses(List.of(v6, v4), v4));
    assertEquals(List.of(), HomeEndpoints.addresses(null, null));
  }
}
