import { describe, expect, it, vi } from "vitest";

import type { GatewayCall } from "../src/gateway/execute.js";
import { createFieldworkGateway } from "../src/gateway/http.js";
import { callMetrics } from "../src/gateway/metrics.js";
import { ACCESS_KEY, fixture, request } from "./gateway-helpers.js";

const metricsKey = "separate-metrics-secret-for-tests-only";
const query = "a private search";
const url = "https://example.test/page";

const loggedGateway = (key = metricsKey) => {
  const { clients } = fixture("private page ".repeat(100));
  const entries: GatewayCall[] = [];

  const handle = createFieldworkGateway({
    agents: [{ apiKey: ACCESS_KEY, id: "test" }],
    clients,
    defaults: { read: "firecrawl", search: "exa" },
    metricsKey: key,
    onCall: (entry) => {
      entries.push(entry);
    },
  });

  return { entries, handle };
};

describe("private gateway metrics", () => {
  it("matches search results to reads without logging the query, URL or content", async () => {
    const { entries, handle } = loggedGateway();
    const search = await handle(request("/api/v1/tools/search_web", { query }));

    const read = await handle(
      request("/api/v1/tools/read_page", { maxCharacters: 100, url })
    );

    const [first, second] = entries;

    expect([search.status, read.status]).toStrictEqual([200, 200]);
    await expect(search.text()).resolves.not.toMatch(
      /queryId|urlIds|requestFingerprint/u
    );
    expect(first).toMatchObject({
      metrics: {
        queryId: expect.any(String),
        returnedResults: 1,
        resultUrlIds: second?.metrics?.urlIds,
      },
      provider: "exa",
      requestId: search.headers.get("x-request-id"),
      transport: "http",
    });
    expect(second?.metrics).toMatchObject({
      cutFields: 1,
      omittedCharacters: 1200,
      requestedUrls: 1,
      returnedPages: 1,
      urlIds: [expect.any(String)],
    });
    expect(JSON.stringify(entries)).not.toMatch(
      /example\.test|a private search|private page|separate-metrics|test-agent-access/u
    );
  });

  it("matches exact retrieval options independently of timeout, budget and property order", async () => {
    const { entries, handle } = loggedGateway();

    const inputs = [
      { limit: 2, maxCharacters: 250, query },
      { provider: "exa", query, limit: 2, timeout: 1000 },
      { limit: 3, query },
      { limit: 2, query, content: true },
    ];

    const responses = await Promise.all(
      inputs.map(
        async (args) => await handle(request("/api/v1/tools/search_web", args))
      )
    );

    const ids = responses.map(
      (response) =>
        entries.find(
          (entry) => entry.requestId === response.headers.get("x-request-id")
        )?.metrics?.requestFingerprint
    );

    expect(responses.map((response) => response.status)).toStrictEqual([
      200, 200, 200, 200,
    ]);
    expect(ids[0]).toMatch(/^[\w-]{43}$/u);
    expect(ids[0]).toBe(ids[1]);
    expect(new Set(ids).size).toBe(3);
    expect(new Set(entries.map((entry) => entry.metrics?.queryId)).size).toBe(
      1
    );
  });

  it("matches queries across providers and isolates independent keys", () => {
    const original = callMetrics(
      metricsKey,
      "search_web",
      "exa",
      { limit: 2, query },
      { results: [] }
    );

    const alternate = callMetrics(
      metricsKey,
      "search_web",
      "brave",
      { limit: 2, query },
      { results: [] }
    );

    expect(alternate.requestFingerprint).not.toBe(original.requestFingerprint);
    expect(alternate.queryId).toBe(original.queryId);
    expect(
      callMetrics(ACCESS_KEY, "search_web", "exa", { query }, undefined).queryId
    ).not.toBe(alternate.queryId);
  });

  it("counts failed and empty pages, warnings and partial responses without storing their text", () => {
    const metrics = callMetrics(
      metricsKey,
      "read_pages",
      "firecrawl",
      { maxAge: 0, query, resume: "private-job", urls: [url, url, url] },
      {
        failed: [{ error: "private error", url }],
        meta: { warnings: ["private warning"] },
        pages: [
          { excerpts: ["private excerpt"] },
          { markdown: " ", statusCode: 404 },
        ],
        status: "partial",
        truncated: [{ length: 5000, path: "private field", shown: 1000 }],
      }
    );

    expect(metrics).toMatchObject({
      badStatusPages: 1,
      cutFields: 1,
      emptyPages: 1,
      failedPages: 1,
      maxAge: 0,
      omittedCharacters: 4000,
      partial: true,
      requestedUrls: 3,
      resumed: true,
      returnedPages: 2,
      warnings: 1,
    });
    expect(metrics.requestFingerprint).toBeUndefined();
    expect(JSON.stringify(metrics)).not.toMatch(/private|example\.test/u);
  });

  it("counts only visible page text and excerpts, ignoring cut notes by path", () => {
    const note = "\n\n[cut: 0 of 900 characters shown]";
    const hidden = { length: 900, shown: 0 };

    const metrics = callMetrics(
      metricsKey,
      "read_pages",
      "exa",
      { urls: [url] },
      {
        pages: [
          { markdown: note },
          { excerpts: ["private passage"], markdown: note },
          {
            excerpts: [note],
            markdown: "  \n\n[cut: 2 of 800 characters shown]",
          },
          { markdown: note },
          { markdown: " " },
          { excerpts: [note, "private passage"] },
        ],
        truncated: [
          { ...hidden, path: "pages[0].markdown" },
          { ...hidden, path: "pages[1].markdown" },
          { ...hidden, path: "pages[2].excerpts[0]" },
          { length: 800, path: "pages[2].markdown", shown: 2 },
          { ...hidden, path: "pages[5].excerpts[0]" },
        ],
      }
    );

    expect(metrics).toMatchObject({
      cutFields: 5,
      emptyPages: 3,
      emptyPagesAfterCut: 2,
      returnedPages: 6,
    });
    expect(JSON.stringify(metrics)).not.toMatch(
      /passage|cut:|markdown|excerpts/u
    );
  });

  it("counts requested Kitesurf HTML as page content without retaining it", () => {
    const metrics = callMetrics(
      metricsKey,
      "read_page",
      "kitesurf",
      { format: "raw", url },
      { rawHtml: "<h1>Private heading</h1>" }
    );

    expect(metrics).toMatchObject({ emptyPages: 0, returnedPages: 1 });
    expect(JSON.stringify(metrics)).not.toContain("Private heading");
  });

  it.each([
    ["exa", "markdown"],
    ["kitesurf", "rawHtml"],
  ] as const)("uses the top-level %s cut path for %s", (provider, path) => {
    const metrics = callMetrics(
      metricsKey,
      "read_page",
      provider,
      path === "rawHtml" ? { format: "raw", url } : { url },
      {
        [path]: "\n\n[cut: 0 of 900 characters shown]",
        truncated: [{ length: 900, path, shown: 0 }],
      }
    );

    expect(metrics).toMatchObject({ emptyPages: 1, emptyPagesAfterCut: 1 });
  });

  it("does not fingerprint upload content, file names or unrelated output fields", () => {
    const first = callMetrics(
      metricsKey,
      "parse_document",
      "reducto",
      { contentBase64: "private bytes", name: "private.pdf" },
      { markdown: "private text" }
    );

    const second = callMetrics(
      metricsKey,
      "parse_document",
      "reducto",
      { contentBase64: "other bytes", name: "other.pdf" },
      { markdown: "other text" }
    );

    expect(first).toStrictEqual(second);
    expect(first.requestFingerprint).toBeUndefined();
    expect(JSON.stringify(first)).not.toContain("private");
  });

  it("limits fingerprint work on untrusted inputs and omits unknown tool and provider names", async () => {
    const { entries, handle } = loggedGateway();
    await handle(
      request("/api/v1/tools/private_label", {
        provider: "private-provider",
        query,
      })
    );
    await handle(
      request("/api/v1/tools/read_pages", {
        provider: "private-provider",
        urls: Array.from({ length: 101 }, () => url),
      })
    );

    expect(entries[0]).toMatchObject({ outcome: "error", tool: "unknown" });
    expect(entries[0]?.metrics?.queryId).toBeUndefined();
    expect(JSON.stringify(entries)).not.toMatch(/private|example\.test/u);

    const links = callMetrics(
      metricsKey,
      "read_pages",
      "exa",
      { urls: Array.from({ length: 101 }, () => url) },
      undefined
    );

    expect(links.requestedUrls).toBe(101);
    expect(links.urlIds).toHaveLength(100);
  });

  it("keeps fingerprints opt-in on self-hosted gateways", async () => {
    const { handle, log } = fixture();
    await handle(request("/api/v1/tools/read_page", { url }));

    expect(log[0]?.metrics).toBeUndefined();
  });

  it("reports metrics failures without breaking a tool", async () => {
    const broken = loggedGateway("too-short");
    const errors = vi.spyOn(process.stderr, "write").mockReturnValue(true);

    try {
      const response = await broken.handle(
        request("/api/v1/tools/search_web", { query })
      );

      expect(response.status).toBe(200);
      expect(broken.entries).toMatchObject([{ outcome: "success" }]);
      expect(broken.entries[0]?.metrics).toBeUndefined();
      expect(errors.mock.calls[0]?.[0]).toContain("metrics failed");
      expect(JSON.stringify(errors.mock.calls)).not.toMatch(
        /a private search|too-short/u
      );
    } finally {
      errors.mockRestore();
    }
  });
});
