import { afterEach, beforeEach, vi } from "vitest";

// Every test starts with a transport that throws before any network request.
// Executor integration tests pass their own fake fetch explicitly.
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Network disabled in benchmark tests");
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});
