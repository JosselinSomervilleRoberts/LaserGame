# Cleanup audit

Rebased on merged main `9d42c80` after PRs #5 and #7. This revision keeps the
merged behavior: direct home OTA, independent gun/target releases and gameplay
floors, existing data/history readers, all baseline test cases, and the TCP/RAM
and command-scope guards. It does not restore the removed cache/relay transport.

Cleanup is limited to unambiguous internal names and eleven header paths.
Wire/capability strings, numeric values, layouts, credentials, release labels,
public properties and saved-data acceptance are unchanged. Ambiguous or
format-specific aliases remain rather than merging different implementations.

The earlier CI failure was a malformed test buffer: it claimed up to sixteen
bytes while providing a twelve-byte Packet. The Packet helper tests are kept;
report-decoder length tests now use a complete twenty-four-byte buffer.
Validation must include AddressSanitizer as well as UndefinedBehaviorSanitizer.

Local UBSan host tests pass all eleven C++ executables, forty-eight Python tests
and 516 JavaScript tests. Android passes 105 tests, lint and assembly with its
fourteen-asset closure; macOS builds. All five firmware environments pass their
unchanged budgets both without credentials and with public dummy credentials.
Pinned IR tests cover all 435 frames; TCP/traffic checks pass. The local Apple
ASan runtime hangs before main and is not counted as a pass; Ubuntu CI on the
exact PR commit is required before any merge.

No hardware actions or local-history changes are part of this rebase.
