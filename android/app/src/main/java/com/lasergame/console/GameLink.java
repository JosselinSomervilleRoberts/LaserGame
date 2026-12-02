package com.lasergame.console;
import java.util.Objects;

/** A late reply from a lost Wi-Fi network cannot revive that connection. */
final class GameLink<T> {
  // Capture intent before queueing: a new network, address or advertised identity fences it out.
  static final class Ticket<T> {
    final T network;
    final String origin;
    final String route;
    final int expectedHost;
    final long generation;
    Ticket(T network, String origin, int expectedHost, long generation, String route) {
      this.network = network;
      this.origin = origin;
      this.expectedHost = expectedHost;
      this.generation = generation;
      this.route = route;
    }
  }
  private T network;
  private long generation;
  private int host;
  private String origin;
  private String route;
  private int expectedHost;
  synchronized Ticket<T> select(T candidate) {
    return select(candidate, ApiPolicy.ORIGIN);
  }
  synchronized Ticket<T> select(T candidate, String endpoint) {
    return select(candidate, endpoint, 0);
  }
  synchronized Ticket<T> select(T candidate, String endpoint, int expected) {
    return select(candidate, endpoint, expected, "wifi");
  }
  synchronized Ticket<T> select(T candidate, String endpoint, int expected, String kind) {
    if (!Objects.equals(candidate, network) || !Objects.equals(endpoint, origin)
        || expected != expectedHost || !Objects.equals(kind, route)) {
      network = candidate;
      origin = endpoint;
      expectedHost = expected;
      host = 0;
      generation++;
      route = kind;
    }
    return new Ticket<>(network, origin, expectedHost, generation, route);
  }
  synchronized boolean current(Ticket<T> ticket) {
    return ticket.generation == generation && Objects.equals(ticket.network, network)
        && Objects.equals(ticket.origin, origin) && network != null;
  }
  synchronized boolean confirm(Ticket<T> ticket, int reportedHost) {
    if (!current(ticket) || !ApiPolicy.hostId(reportedHost)
        || (ticket.expectedHost != 0 && ticket.expectedHost != reportedHost))
      return false;
    host = reportedHost;
    return true;
  }
  synchronized void lost(T candidate) {
    if (Objects.equals(candidate, network))
      clear();
  }
  synchronized void lostEndpoint(T candidate, String endpoint) {
    if (Objects.equals(candidate, network) && Objects.equals(endpoint, origin))
      clear();
  }
  synchronized void fail(Ticket<T> ticket) {
    if (current(ticket))
      clear();
  }
  synchronized void clear() {
    network = null;
    origin = null;
    route = null;
    expectedHost = 0;
    host = 0;
    generation++;
  }
  synchronized int host() {
    return host;
  }
  synchronized Ticket<T> ticket() {
    return connected() ? new Ticket<>(network, origin, expectedHost, generation, route) : null;
  }
  synchronized String origin() {
    return origin;
  }
  synchronized String route() {
    return route;
  }
  synchronized boolean connected() {
    return network != null && ApiPolicy.hostId(host);
  }
}
