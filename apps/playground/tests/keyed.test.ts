import { describe, expect, it } from "vitest";

import { keyed } from "@/lib/keyed";

describe("keys for repeated content", () => {
  it("distinguishes repeated lines and keeps their keys when another line moves", () => {
    const lines = ["}", "", "}", ""];
    const before = keyed(lines, String);
    const after = keyed(["title", ...lines], String);

    expect(new Set(before.map(({ key }) => key)).size).toBe(lines.length);
    expect(after.slice(1)).toStrictEqual(before);
  });
});
