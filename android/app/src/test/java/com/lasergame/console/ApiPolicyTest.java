package com.lasergame.console;
import org.junit.Test;
import static org.junit.Assert.*;
public class ApiPolicyTest {
    @Test public void radioDeviceIdentityIsBoundedAndRoleSpecific() {
        assertTrue(ApiPolicy.device("gun",5,"32:32:32:32:32:05"));
        assertTrue(ApiPolicy.device("target",254,"32:32:32:32:50:fe"));
        assertFalse(ApiPolicy.device("gun",10,"32:32:32:32:32:0a"));
        assertFalse(ApiPolicy.device("target",255,"32:32:32:32:50:ff"));
        assertFalse(ApiPolicy.device("gun",5,"32:32:32:32:50:05"));
        assertFalse(ApiPolicy.device("other",5,"32:32:32:32:32:05"));
        assertTrue(ApiPolicy.allowed("/api/config","POST"));
    }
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
    @Test public void homeEndpointsArePrivateSameSubnetAndHttpOnly(){
        assertTrue(ApiPolicy.localEndpoint("192.168.1.143",24,"192.168.1.14",80));
        assertTrue(ApiPolicy.localEndpoint("10.5.1.9",16,"10.5.2.8",80));
        assertTrue(ApiPolicy.localEndpoint("172.31.1.9",24,"172.31.1.8",80));
        assertFalse(ApiPolicy.localEndpoint("192.168.1.143",24,"192.168.2.14",80));
        assertFalse(ApiPolicy.localEndpoint("192.168.1.143",24,"8.8.8.8",80));
        assertFalse(ApiPolicy.localEndpoint("192.168.1.143",24,"192.168.1.14",443));
        assertFalse(ApiPolicy.localEndpoint("192.168.1.143",24,"192.168.1.143",80));
        assertFalse(ApiPolicy.localEndpoint("192.168.1.143",24,"192.168.1.0",80));
        assertFalse(ApiPolicy.localEndpoint("192.168.1.143",24,"192.168.1.255",80));
        for(String invalid:new String[]{"127.0.0.1","100.64.1.2","172.32.1.1","bad","192.168.01.1","192.168.1.256","::1"})assertFalse(ApiPolicy.privateAddress(invalid));
        assertEquals("192.168.1.14",ApiPolicy.originAddress("http://192.168.1.14"));
        for(String invalid:new String[]{"https://192.168.1.14","http://8.8.8.8","http://example.com","http://user@192.168.1.14","http://192.168.1.14/api","http://192.168.1.14?x=1","http://192.168.1.14#x"})assertNull(ApiPolicy.originAddress(invalid));
    }
    @Test public void onlyLaserGameServiceIdentityIsAccepted(){
        assertEquals(5,ApiPolicy.serviceGun("lasergame-gun-5","_lasergame._tcp."));
        assertEquals(0,ApiPolicy.serviceGun("lasergame-gun-0","_lasergame._tcp."));
        assertEquals(0,ApiPolicy.serviceGun("lasergame-gun-10","_lasergame._tcp."));
        assertEquals(0,ApiPolicy.serviceGun("lasergame-gun-5","_http._tcp."));
        assertEquals(0,ApiPolicy.serviceGun("someone-else","_lasergame._tcp."));
    }
}
