# Packed monitor fixtures

These synthetic frames cover 32/40-device LGM1 compatibility and 40-device
LGM2 profiles, with fresh and stale readings. They contain no hardware secrets.
The `.hex` files are serialized monitor frames; `.json` files are the exact
normalized results expected from both the Node and Java decoders.

Treat these as generated reference data, not hand-edited examples. When changing
the wire contract, compare actual C++ serialization with both decoders, regenerate
the affected frame/result pairs, and run `make test` plus the Android unit suite.
Keep the LGM1 pairs until legacy monitoring support is deliberately removed.
