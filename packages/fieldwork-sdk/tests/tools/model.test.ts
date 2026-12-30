import { describe, expect, it } from "vitest";

import { forModel } from "../../src/tools/model.js";

describe("structured cuts", () => {
  it("records every cut with nested array and escaped object paths, including zero shown", () => {
    const page = forModel(
      {
        raw: { text: "d".repeat(900) },
        results: [{ text: "a".repeat(600) }, { text: "b".repeat(700) }],
        values: { "a.b": "c".repeat(800), raw: "kept" },
      },
      100
    );

    expect(page.truncated).toStrictEqual([
      { length: 600, path: "results[0].text", shown: 100 },
      { length: 700, path: "results[1].text", shown: 0 },
      { length: 800, path: 'values["a.b"]', shown: 0 },
    ]);
    expect(page).not.toHaveProperty("raw");
    expect(page.values).toMatchObject({ raw: "kept" });
  });

  it("omits metadata when the budget covers the long text and preserves short text", () => {
    expect(
      forModel({ markdown: "m".repeat(600), title: "t".repeat(500) }, 600)
    ).toStrictEqual({ markdown: "m".repeat(600), title: "t".repeat(500) });
  });

  it("spends budget on excerpts and snippets before full markdown", () => {
    const page = forModel(
      {
        excerpts: ["e".repeat(700)],
        markdown: "m".repeat(1000),
      },
      800
    );

    expect(page.excerpts).toStrictEqual(["e".repeat(700)]);
    expect(page.markdown).toBe(
      `${"m".repeat(100)}\n\n[cut: 100 of 1000 characters shown]`
    );
    expect(page.truncated).toStrictEqual([
      { length: 1000, path: "markdown", shown: 100 },
    ]);
  });

  it("budgets excerpts across every page before spending on an earlier page's full markdown", () => {
    const batch = forModel(
      {
        pages: [
          {
            excerpts: ["a".repeat(600)],
            markdown: "m".repeat(1000),
            url: "https://a.test",
          },
          {
            excerpts: ["b".repeat(600)],
            markdown: "n".repeat(1000),
            url: "https://b.test",
          },
        ],
      },
      1400
    );

    expect(batch.pages).toStrictEqual([
      {
        excerpts: ["a".repeat(600)],
        markdown: `${"m".repeat(200)}\n\n[cut: 200 of 1000 characters shown]`,
        url: "https://a.test",
      },
      {
        excerpts: ["b".repeat(600)],
        markdown: "\n\n[cut: 0 of 1000 characters shown]",
        url: "https://b.test",
      },
    ]);
    expect(batch.truncated).toStrictEqual([
      { length: 1000, path: "pages[0].markdown", shown: 200 },
      { length: 1000, path: "pages[1].markdown", shown: 0 },
    ]);
  });

  it("budgets answers and snippets across search results before full content and html", () => {
    const search = forModel(
      {
        answer: "x".repeat(600),
        results: [
          {
            content: "c".repeat(800),
            html: "h".repeat(800),
            snippet: "s".repeat(600),
          },
          {
            content: "d".repeat(800),
            snippet: "t".repeat(600),
          },
        ],
      },
      2000
    );

    expect(search.answer).toBe("x".repeat(600));
    expect(search.results).toStrictEqual([
      {
        content: `${"c".repeat(200)}\n\n[cut: 200 of 800 characters shown]`,
        html: "\n\n[cut: 0 of 800 characters shown]",
        snippet: "s".repeat(600),
      },
      {
        content: "\n\n[cut: 0 of 800 characters shown]",
        snippet: "t".repeat(600),
      },
    ]);
  });
});
