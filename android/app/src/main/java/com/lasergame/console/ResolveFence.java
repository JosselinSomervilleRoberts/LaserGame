package com.lasergame.console;

/** A timed-out or cancelled NSD callback cannot clear a newer resolution. */
final class ResolveFence {
  private long serial, active, started;
  long begin(long now) { active = ++serial; started = now; return active; }
  boolean busy() { return active != 0; }
  boolean current(long token) { return token != 0 && active == token; }
  boolean expired(long token, long now) { return current(token) && now - started >= 8000; }
  boolean complete(long token) { if (!current(token)) return false; active = 0; return true; }
  void clear() { active = 0; }
}
