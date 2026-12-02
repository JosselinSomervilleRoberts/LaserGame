package com.lasergame.console;

import android.net.Network;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;

/** Android owns mDNS. Only resolved private endpoints on the selected Wi-Fi are accepted. */
final class HomeDiscovery {
  interface Listener {
    boolean active();
    boolean allowed(Network network, String address, int port);
    void removed(Network network, String origin);
  }
  private static final String TYPE = "_lasergame._tcp.";
  private final NsdManager manager;
  private final Listener listener;
  // NSD state lives on the main handler; worker threads only read synchronized endpoints.
  private final Handler main = new Handler(Looper.getMainLooper());
  private final HomeEndpoints<Network> endpoints = new HomeEndpoints<>();
  private final Map<Integer, NsdServiceInfo> services = new HashMap<>();
  private final ArrayDeque<NsdServiceInfo> queue = new ArrayDeque<>();
  private Network network;
  private NsdManager.DiscoveryListener discovery;
  private boolean closed;
  private final ResolveFence resolution = new ResolveFence();
  private NsdManager.ResolveListener pendingResolve;
  private final android.net.wifi.WifiManager.MulticastLock multicast;
  private long multicastWindow;
  private long epoch, lastStart, lastRefresh;
  HomeDiscovery(NsdManager manager, android.net.wifi.WifiManager wifi, Listener listener) {
    this.manager = manager;
    this.listener = listener;
    multicast = wifi == null ? null : wifi.createMulticastLock("LaserGame-home-discovery");
    if (multicast != null) multicast.setReferenceCounted(false);
  }
  void follow(Network candidate) {
    main.post(() -> {
      if (closed || endpoints.paused() || !listener.active())
        return;
      long now = SystemClock.elapsedRealtime();
      if (Objects.equals(candidate, network) && discovery != null)
        return;
      if (Objects.equals(candidate, network) && now - lastStart < 5000)
        return;
      stopNow();
      network = candidate;
      epoch = endpoints.follow(candidate);
      lastStart = now;
      start(candidate, epoch);
    });
  }
  String origin(Network candidate) {
    return endpoints.first(candidate);
  }
  String origin(Network candidate,int expectedHost) {
    return endpoints.first(candidate,expectedHost);
  }
  int host(Network candidate, String origin) {
    return endpoints.host(candidate, origin);
  }
  void lost(Network candidate) {
    main.post(() -> {
      if (Objects.equals(candidate, network))
        stopNow();
    });
  }
  void pause() {
    main.post(() -> {
      endpoints.pause();
      stopNow();
    });
  }
  void resume() {
    main.post(() -> {
      if (!closed && listener.active())
        endpoints.resume();
    });
  }
  void close() {
    main.post(() -> {
      closed = true;
      stopNow();
    });
  }
  void refresh(Network candidate) {
    main.post(() -> {
      if (closed || !listener.active() || endpoints.paused() || !Objects.equals(candidate, network)
          || SystemClock.elapsedRealtime() - lastRefresh < 5000)
        return;
      lastRefresh = SystemClock.elapsedRealtime();
      receiveMulticast();
      for (NsdServiceInfo info : services.values()) enqueue(info, candidate, epoch);
    });
  }
  private boolean current(Network candidate, long token) {
    return !closed && listener.active() && endpoints.current(candidate, token);
  }
  void refreshNow(Network candidate) {
    main.post(() -> {
      if (closed || !listener.active() || endpoints.paused())
        return;
      stopNow();
      network = candidate;
      epoch = endpoints.follow(candidate);
      lastStart = lastRefresh = SystemClock.elapsedRealtime();
      start(candidate, epoch);
    });
  }
  private void start(Network candidate, long token) {
    receiveMulticast();
    NsdManager.DiscoveryListener callbacks = new NsdManager.DiscoveryListener() {
      public void onDiscoveryStarted(String type) {}
      public void onDiscoveryStopped(String type) {
        main.post(() -> {
          if (current(candidate, token))
            discovery = null;
        });
      }
      public void onStartDiscoveryFailed(String type, int code) {
        main.post(() -> {
          if (current(candidate, token))
            discovery = null;
        });
      }
      public void onStopDiscoveryFailed(String type, int code) {}
      public void onServiceFound(NsdServiceInfo info) {
        main.post(() -> {
          if (!current(candidate, token)
              || ApiPolicy.serviceGun(info.getServiceName(), info.getServiceType()) == 0)
            return;
          if (Build.VERSION.SDK_INT >= 33 && info.getNetwork() != null
              && !candidate.equals(info.getNetwork()))
            return;
          services.put(ApiPolicy.serviceGun(info.getServiceName(), info.getServiceType()), info);
          enqueue(info, candidate, token);
        });
      }
      public void onServiceLost(NsdServiceInfo info) {
        main.post(() -> {
          if (!current(candidate, token))
            return;
          services.remove(ApiPolicy.serviceGun(info.getServiceName(), info.getServiceType()));
          String old =
              endpoints.remove(candidate, token, info.getServiceName(), info.getServiceType());
          if (old != null)
            listener.removed(candidate, old);
        });
      }
    };
    discovery = callbacks;
    try {
      if (Build.VERSION.SDK_INT >= 33)
        manager.discoverServices(
            TYPE, NsdManager.PROTOCOL_DNS_SD, candidate, r -> main.post(r), callbacks);
      else
        manager.discoverServices(TYPE, NsdManager.PROTOCOL_DNS_SD, callbacks);
    } catch (IllegalArgumentException | IllegalStateException error) {
      discovery = null;
    }
  }
  private void enqueue(NsdServiceInfo info, Network candidate, long token) {
    if (!current(candidate, token) || queue.size() >= 9)
      return;
    for (NsdServiceInfo queued : queue)
      if (queued.getServiceName().equals(info.getServiceName()))
        return;
    queue.add(info);
    resolveNext(candidate, token);
  }
  private void resolveNext(Network candidate, long token) {
    if (resolution.busy() || queue.isEmpty() || !current(candidate, token))
      return;
    NsdServiceInfo requested = queue.remove();
    final long attempt = resolution.begin(SystemClock.elapsedRealtime());
    receiveMulticast();
    final NsdManager.ResolveListener callbacks = new NsdManager.ResolveListener() {
      public void onResolveFailed(NsdServiceInfo info, int code) {
        main.post(() -> finished(null, requested, candidate, token, attempt));
      }
      public void onServiceResolved(NsdServiceInfo info) {
        main.post(() -> finished(info, requested, candidate, token, attempt));
      }
    };
    pendingResolve = callbacks;
    try {
      manager.resolveService(requested, callbacks);
      main.postDelayed(() -> {
        if (!current(candidate, token)
            || !resolution.expired(attempt, SystemClock.elapsedRealtime())) return;
        cancelResolve();
        finished(null, requested, candidate, token, attempt);
      }, 8000);
    } catch (IllegalArgumentException | IllegalStateException error) {
      finished(null, requested, candidate, token, attempt);
    }
  }
  private void finished(
      NsdServiceInfo info, NsdServiceInfo requested, Network candidate, long token, long attempt) {
    if (!current(candidate, token) || !resolution.complete(attempt))
      return;
    pendingResolve = null;
    if (info != null
        && services.containsKey(ApiPolicy.serviceGun(requested.getServiceName(), requested.getServiceType()))
        && ApiPolicy.serviceGun(info.getServiceName(), info.getServiceType())
            == ApiPolicy.serviceGun(requested.getServiceName(), requested.getServiceType())) {
      java.util.List<java.net.InetAddress> addresses;
      addresses = HomeEndpoints.addresses(
          Build.VERSION.SDK_INT >= 34 ? info.getHostAddresses() : java.util.List.of(), info.getHost());
      for (java.net.InetAddress host : addresses) {
        String address = host.getHostAddress();
        if (!listener.allowed(candidate, address, info.getPort()))
          continue;
        String old = endpoints.put(candidate, token, info.getServiceName(), info.getServiceType(),
            address, info.getPort());
        String next = ApiPolicy.origin(address, info.getPort());
        if (old != null && !old.equals(next))
          listener.removed(candidate, old);
        break;
      }
    }
    resolveNext(candidate, token);
  }
  private void stopNow() {
    cancelResolve();
    resolution.clear();
    releaseMulticast();
    if (discovery != null)
      try {
        manager.stopServiceDiscovery(discovery);
      } catch (IllegalArgumentException | IllegalStateException ignored) {
      }
    discovery = null;
    network = null;
    endpoints.clear();
    services.clear();
    queue.clear();
  }
  private void cancelResolve() {
    if (pendingResolve != null && Build.VERSION.SDK_INT >= 34)
      try { manager.stopServiceResolution(pendingResolve); }
      catch (IllegalArgumentException | IllegalStateException ignored) {}
    pendingResolve = null;
  }
  private void receiveMulticast() {
    if (multicast == null) return;
    try {
      if (!multicast.isHeld()) multicast.acquire();
      long window = ++multicastWindow;
      main.postDelayed(() -> { if (window == multicastWindow) releaseMulticast(); }, 8000);
    } catch (SecurityException ignored) {}
  }
  private void releaseMulticast() {
    multicastWindow++;
    if (multicast != null && multicast.isHeld()) multicast.release();
  }
}
