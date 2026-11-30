package com.lasergame.console;

/** Phone routing policy. USB stays a laptop transport, not an Android fallback. */
enum ConnectionMode {
  AUTO("auto", true, true),
  GUN("gun", true, false),
  HOME("home", false, true),
  USB("usb", false, false);

  final String wire;
  final boolean gun, home;

  ConnectionMode(String wire, boolean gun, boolean home) {
    this.wire = wire;
    this.gun = gun;
    this.home = home;
  }

  static ConnectionMode parse(String value) {
    for (ConnectionMode mode : values())
      if (mode.wire.equals(value))
        return mode;
    return null;
  }

  int priority(boolean arena, boolean privateWifi) {
    if (!privateWifi)
      return -1;
    if (arena)
      return gun ? 0 : -1;
    return home ? 1 : -1;
  }
}
