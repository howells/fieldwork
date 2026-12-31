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
      100,
      "search"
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
      forModel(
        { markdown: "m".repeat(600), title: "t".repeat(500) },
        600,
        "read"
      )
    ).toStrictEqual({ markdown: "m".repeat(600), title: "t".repeat(500) });
  });

  it("spends budget on excerpts and snippets before full markdown", () => {
    const page = forModel(
      {
        excerpts: ["e".repeat(700)],
        markdown: "m".repeat(1000),
      },
      800,
      "read"
    );

    expect(page.excerpts).toStrictEqual(["e".repeat(700)]);
    expect(page.markdown).toBe(
      `${"m".repeat(100)}\n\n[cut: 100 of 1000 characters shown]`
    );
    expect(page.truncated).toStrictEqual([
      { length: 1000, path: "markdown", shown: 100 },
    ]);
  });

  it("reserves excerpts first and shares the rest between page bodies", () => {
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
      1400,
      "readMany"
    );

    expect(batch.pages).toStrictEqual([
      {
        excerpts: ["a".repeat(600)],
        markdown: `${"m".repeat(100)}\n\n[cut: 100 of 1000 characters shown]`,
        url: "https://a.test",
      },
      {
        excerpts: ["b".repeat(600)],
        markdown: `${"n".repeat(100)}\n\n[cut: 100 of 1000 characters shown]`,
        url: "https://b.test",
      },
    ]);
    expect(batch.truncated).toStrictEqual([
      { length: 1000, path: "pages[0].markdown", shown: 100 },
      { length: 1000, path: "pages[1].markdown", shown: 100 },
    ]);
  });

  it("redistributes unused shares and keeps short text free in a batch", () => {
    const pages = [
      { markdown: "a".repeat(9000), raw: { markdown: "raw".repeat(900) } },
      { markdown: "b".repeat(600) },
      { markdown: "c".repeat(500) },
      { url: "https://d.test" },
      { markdown: "e".repeat(9000), html: "h".repeat(1000) },
    ];

    const batch = forModel({ pages }, 2101, "readMany");

    expect(batch.truncated).toStrictEqual([
      { length: 9000, path: "pages[0].markdown", shown: 751 },
      { length: 9000, path: "pages[4].markdown", shown: 750 },
      { length: 1000, path: "pages[4].html", shown: 0 },
    ]);
    expect(batch.pages).toMatchObject([
      { markdown: expect.stringMatching(/^a{751}\n/u) },
      pages[1],
      pages[2],
      pages[3],
      { markdown: expect.stringMatching(/^e{750}\n/u) },
    ]);
    expect(batch.pages).not.toHaveProperty("[0].raw");
    expect(pages[0]?.markdown).toHaveLength(9000);
  });

  it("shares a tiny budget without overspending and leaves document pages in order", () => {
    const pages = Array.from({ length: 3 }, () => ({
      markdown: "a".repeat(800),
    }));

    expect(forModel({ pages }, 2, "readMany").truncated).toStrictEqual([
      { length: 800, path: "pages[0].markdown", shown: 1 },
      { length: 800, path: "pages[1].markdown", shown: 1 },
      { length: 800, path: "pages[2].markdown", shown: 0 },
    ]);
    expect(forModel({ pages }, 2, "parse").truncated).toStrictEqual([
      { length: 800, path: "pages[0].markdown", shown: 2 },
      { length: 800, path: "pages[1].markdown", shown: 0 },
      { length: 800, path: "pages[2].markdown", shown: 0 },
    ]);
    expect(forModel({ pages }, 2400, "readMany")).toStrictEqual({ pages });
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
      2000,
      "search"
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
