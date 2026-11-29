package com.lasergame.console;
import java.util.Objects;

/** A late reply from a lost Wi-Fi network cannot revive that connection. */
final class GameLink<T> {
    static final class Ticket<T> {
        final T network; final long generation;
        Ticket(T network, long generation) { this.network = network; this.generation = generation; }
    }
    private T network;
    private long generation;
    private int host;
    synchronized Ticket<T> select(T candidate) {
        if (!Objects.equals(candidate, network)) { network = candidate; host = 0; generation++; }
        return new Ticket<>(network, generation);
    }
    synchronized boolean current(Ticket<T> ticket) { return ticket.generation == generation && Objects.equals(ticket.network, network) && network != null; }
    synchronized boolean confirm(Ticket<T> ticket, int reportedHost) {
        if (!current(ticket) || !ApiPolicy.hostId(reportedHost)) return false;
        host = reportedHost; return true;
    }
    synchronized void lost(T candidate) { if (Objects.equals(candidate, network)) clear(); }
    synchronized void fail(Ticket<T> ticket) { if (current(ticket)) clear(); }
    synchronized void clear() { network = null; host = 0; generation++; }
    synchronized int host() { return host; }
    synchronized Ticket<T> ticket() { return connected() ? new Ticket<>(network,generation) : null; }
    synchronized boolean connected() { return network != null && ApiPolicy.hostId(host); }
}
