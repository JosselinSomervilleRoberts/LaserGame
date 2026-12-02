package com.lasergame.console;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;

/** Bounded discovery state. Network generations fence late NSD callbacks. */
final class HomeEndpoints<T> {
  static java.util.List<java.net.InetAddress> addresses(
      java.util.List<java.net.InetAddress> modern, java.net.InetAddress legacy) {
    java.util.List<java.net.InetAddress> result = new java.util.ArrayList<>();
    if (legacy != null) result.add(legacy);
    if (modern != null) for (java.net.InetAddress address : modern)
      if (address != null && !result.contains(address) && result.size() < 16) result.add(address);
    return result;
  }
  private T network;
  private long generation;
  private boolean paused;
  private final TreeMap<Integer, String> endpoints = new TreeMap<>();
  synchronized long follow(T candidate) {
    if (paused)
      return generation;
    if (!Objects.equals(candidate, network)) {
      network = candidate;
      endpoints.clear();
      generation++;
    }
    return generation;
  }
  synchronized boolean current(T candidate, long epoch) {
    return !paused && network != null && Objects.equals(candidate, network) && epoch == generation;
  }
  synchronized String put(
      T candidate, long epoch, String name, String type, String address, int port) {
    int id = ApiPolicy.serviceGun(name, type);
    String origin = ApiPolicy.origin(address, port);
    if (!current(candidate, epoch) || id == 0 || origin == null)
      return null;
    return endpoints.put(id, origin);
  }
  synchronized String remove(T candidate, long epoch, String name, String type) {
    if (!current(candidate, epoch))
      return null;
    return endpoints.remove(ApiPolicy.serviceGun(name, type));
  }
  synchronized String first(T candidate) {
    return Objects.equals(candidate, network) && !endpoints.isEmpty()
        ? endpoints.firstEntry().getValue()
        : null;
  }
  synchronized String first(T candidate,int expectedHost) {
    return expectedHost==0?first(candidate):Objects.equals(candidate,network)?endpoints.get(expectedHost):null;
  }
  synchronized int host(T candidate, String origin) {
    if (!Objects.equals(candidate, network))
      return 0;
    for (Map.Entry<Integer, String> entry : endpoints.entrySet())
      if (entry.getValue().equals(origin))
        return entry.getKey();
    return 0;
  }
  synchronized void clear() {
    network = null;
    endpoints.clear();
    generation++;
  }
  synchronized void pause() {
    paused = true;
    clear();
  }
  synchronized void resume() {
    paused = false;
  }
  synchronized boolean paused() {
    return paused;
  }
}
