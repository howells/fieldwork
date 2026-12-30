import { describe, expect, it } from "vitest";

import { dataforseo } from "../../src/adapters/dataforseo.js";
import { fieldwork } from "../../src/index.js";
import type { JsonObject } from "../../src/json.js";
import { fakeFetch, nth } from "../helpers.js";

const client = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  return {
    calls,
    web: fieldwork({
      adapter: dataforseo({
        apiKey: "user@example.com:secret",
        fetch,
        retries: 0,
      }),
    }),
  };
};

const envelope = (
  result: JsonObject[],
  overrides: {
    cost?: number;
    id?: string;
    status_code?: number;
    status_message?: string;
    task_status?: number;
    task_message?: string;
  } = {}
) => ({
  cost: overrides.cost ?? 0.002,
  status_code: overrides.status_code ?? 20_000,
  status_message: overrides.status_message ?? "Ok.",
  tasks: [
    {
      cost: overrides.cost ?? 0.002,
      id: overrides.id ?? "task-123",
      result,
      status_code: overrides.task_status ?? 20_000,
      status_message: overrides.task_message ?? "Ok.",
    },
  ],
});

describe("dataforseo adapter: reverseImage", () => {
  it("posts a task, polls through 40602 queue status, and normalizes organic and visual matches", async () => {
    const { web, calls } = client(
      {
        body: envelope([], {
          cost: 0.0012,
          id: "rev-job-1",
          task_message: "Task Created.",
          task_status: 20_100,
        }),
      },
      {
        body: envelope([], {
          cost: 0,
          id: "rev-job-1",
          task_message: "Task In Queue.",
          task_status: 40_602,
        }),
      },
      {
        body: envelope(
          [
            {
              items: [
                {
                  items: [
                    {
                      alt: "Visual hit",
                      image_url: "https://cdn.dfs.test/thumb.jpg",
                      type: "images_element",
                      url: "https://visual.test/post",
                    },
                  ],
                  title: "Visual matches",
                  type: "images",
                },
                {
                  description: "Wikimedia file page.",
                  domain: "commons.wikimedia.org",
                  images: [{ image_url: "https://tbn.test/wiki.jpg" }],
                  timestamp: "2025-05-01 00:00:00 +00:00",
                  title: "File:Sample.jpg",
                  type: "organic",
                  url: "https://commons.wikimedia.org/wiki/File:Sample.jpg",
                  website_name: "Wikimedia Commons",
                },
              ],
            },
          ],
          { cost: 0.0012, id: "rev-job-1" }
        ),
      }
    );

    const response = await web.reverseImage("https://a.test/photo.jpg", {
      country: "GB",
      interval: 1,
      priority: 2,
    });

    expect(calls).toHaveLength(3);
    expect(nth(calls, 0).url.pathname).toBe(
      "/v3/serp/google/search_by_image/task_post"
    );
    expect(nth(calls, 0).body).toStrictEqual([
      {
        image_url: "https://a.test/photo.jpg",
        language_code: "en",
        location_code: 2826,
        priority: 2,
      },
    ]);
    expect(nth(calls, 1).url.pathname).toBe(
      "/v3/serp/google/search_by_image/task_get/advanced/rev-job-1"
    );
    expect(response.results).toStrictEqual([
      {
        description: "Wikimedia file page.",
        publishedAt: "2025-05-01 00:00:00 +00:00",
        siteName: "Wikimedia Commons",
        sourceUrl: "https://commons.wikimedia.org/wiki/File:Sample.jpg",
        thumbnailUrl: "https://tbn.test/wiki.jpg",
        title: "File:Sample.jpg",
      },
      {
        sourceUrl: "https://visual.test/post",
        thumbnailUrl: "https://cdn.dfs.test/thumb.jpg",
        title: "Visual hit",
      },
    ]);
  });

  it("resumes an existing task without calling task_post", async () => {
    const resumed = client({
      body: envelope([], {
        id: "existing-99",
        task_message: "No Search Results.",
        task_status: 40_102,
      }),
    });

    const out = await resumed.web.reverseImage("https://a.test/ignored.jpg", {
      interval: 1,
      resume: "existing-99",
    });

    expect(resumed.calls).toHaveLength(1);
    expect(nth(resumed.calls, 0).url.pathname).toBe(
      "/v3/serp/google/search_by_image/task_get/advanced/existing-99"
    );
    expect(out.results).toStrictEqual([]);
    expect(out.meta?.warnings).toStrictEqual(["No Search Results."]);
  });

  it("carries jobId and clears retryable when a polled task fails", async () => {
    const failing = client(
      {
        body: envelope([], {
          id: "job-err",
          task_status: 20_100,
        }),
      },
      {
        body: envelope([], {
          id: "job-err",
          task_message: "Internal Error.",
          task_status: 50_000,
        }),
      }
    );

    await expect(
      failing.web.reverseImage("https://a.test/photo.jpg", { interval: 1 })
    ).rejects.toMatchObject({
      code: "ProviderError",
      jobId: "job-err",
      retryable: false,
    });
  });

  it("refuses start-only options alongside resume and preserves cause on start failure", async () => {
    const refused = client();

    await expect(
      refused.web.reverseImage("https://a.test/x.jpg", {
        country: "GB",
        priority: 2,
        resume: "existing-99",
      })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(refused.calls).toHaveLength(0);

    const startErrorBody = {
      status_code: 40_210,
      status_message: "Insufficient Funds.",
      tasks: [],
    };

    const failedStart = client({ body: startErrorBody });

    await expect(
      failedStart.web.reverseImage("https://a.test/x.jpg")
    ).rejects.toMatchObject({
      cause: startErrorBody,
      code: "RateLimited",
      retryable: false,
    });
  });

  it("refuses non-http URLs and invalid priority before sending", async () => {
    const { web, calls } = client();

    await expect(web.reverseImage("ftp://a.test/x.jpg")).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    await expect(
      // @ts-expect-error priority must be 1 or 2
      web.reverseImage("https://a.test/x.jpg", { priority: 3 })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });
});

describe("dataforseo adapter: answer, usage & errors", () => {
  it("calls the ChatGPT LLM scraper and deduplicates cited sources", async () => {
    const { web, calls } = client({
      body: envelope(
        [
          {
            markdown: "Framework Laptop 13 has four expansion slots.",
            sources: [
              {
                snippet: "Four modular bays.",
                title: "Framework Specs",
                url: "https://frame.work/laptop13",
              },
              {
                title: "Duplicate",
                url: "https://frame.work/laptop13",
              },
            ],
          },
        ],
        { cost: 0.004, id: "ans-1" }
      ),
    });

    const gpt = await web.answer("Framework Laptop 13 ports", {
      forceWebSearch: true,
    });

    expect(nth(calls, 0).url.pathname).toBe(
      "/v3/ai_optimization/chat_gpt/llm_scraper/live/advanced"
    );
    expect(nth(calls, 0).body).toStrictEqual([
      {
        force_web_search: true,
        keyword: "Framework Laptop 13 ports",
        language_code: "en",
        location_code: 2840,
      },
    ]);
    expect(gpt.answer).toBe("Framework Laptop 13 has four expansion slots.");
    expect(gpt.citations).toStrictEqual([
      {
        excerpts: ["Four modular bays."],
        title: "Framework Specs",
        url: "https://frame.work/laptop13",
      },
    ]);
    expect(gpt.meta).toStrictEqual({
      requestId: "ans-1",
      usage: { costUsd: 0.004 },
    });
  });

  it("calls the Gemini LLM scraper and refuses ChatGPT-only options", async () => {
    const { web, calls } = client({
      body: envelope(
        [
          {
            markdown: "Gemini says four expansion cards.",
            sources: [
              {
                source_name: "Framework",
                url: "https://frame.work/laptop13pro",
              },
            ],
          },
        ],
        { cost: 0.004, id: "ans-2" }
      ),
    });

    const gem = await web.answer("Framework Laptop 13 ports", {
      engine: "gemini",
      language: "de",
    });

    expect(nth(calls, 0).url.pathname).toBe(
      "/v3/ai_optimization/gemini/llm_scraper/live/advanced"
    );
    expect(gem.answer).toBe("Gemini says four expansion cards.");
    expect(gem.citations).toStrictEqual([
      { title: "Framework", url: "https://frame.work/laptop13pro" },
    ]);
    await expect(
      // @ts-expect-error forceWebSearch is ChatGPT-only
      web.answer("ports", { engine: "gemini", forceWebSearch: true })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
  });

  it("throws ProviderError when LLM scraper returns no markdown or 40102", async () => {
    const empty = client({ body: envelope([{ sources: [] }]) });

    await expect(empty.web.answer("question")).rejects.toMatchObject({
      code: "ProviderError",
    });

    const noResults = client({
      body: envelope([], {
        task_message: "No Search Results.",
        task_status: 40_102,
      }),
    });

    await expect(noResults.web.answer("question")).rejects.toMatchObject({
      code: "ProviderError",
      retryable: false,
    });
  });

  it("reads account balance and daily spend from user_data without inventing period limits", async () => {
    const { web, calls } = client({
      body: {
        status_code: 20_000,
        status_message: "Ok.",
        tasks: [
          {
            id: "ud-1",
            result: [
              {
                money: {
                  balance: 0.95,
                  statistics: {
                    day: {
                      total: 0.05,
                      total_ai_optimization: 0.02,
                      total_serp: 0.03,
                    },
                  },
                  total: 1,
                },
              },
            ],
            status_code: 20_000,
            status_message: "Ok.",
          },
        ],
      },
    });

    const usage = await web.usage();

    expect(nth(calls, 0).method).toBe("GET");
    expect(nth(calls, 0).url.pathname).toBe("/v3/appendix/user_data");
    expect(usage).toMatchObject({
      breakdown: {
        total: 0.05,
        total_ai_optimization: 0.02,
        total_serp: 0.03,
      },
      remaining: 0.95,
    });
    expect(usage.limit).toBeUndefined();
    expect(usage.used).toBeUndefined();
  });

  it.each<[number, string, boolean]>([
    [40_100, "Unauthorized", false],
    [40_101, "ProviderError", true],
    [40_103, "ProviderError", true],
    [40_104, "Unauthorized", false],
    [40_105, "NotFound", false],
    [40_107, "Timeout", true],
    [40_200, "RateLimited", false],
    [40_201, "Unauthorized", false],
    [40_202, "RateLimited", true],
    [40_203, "RateLimited", false],
    [40_204, "Unauthorized", false],
    [40_205, "RateLimited", true],
    [40_206, "RateLimited", true],
    [40_207, "Unauthorized", false],
    [40_208, "Unauthorized", false],
    [40_209, "RateLimited", true],
    [40_210, "RateLimited", false],
    [40_400, "NotFound", false],
    [40_408, "NotFound", false],
    [40_501, "InvalidRequest", false],
    [50_000, "ProviderError", true],
    [50_401, "Timeout", true],
  ])(
    "maps DataForSEO status %i to %s (retryable=%s)",
    async (statusCode, expectedCode, retryable) => {
      const { web } = client({
        body: {
          status_code: statusCode,
          status_message: `Code ${statusCode}`,
          tasks: [],
        },
      });

      await expect(web.search("tile")).rejects.toMatchObject({
        code: expectedCode,
        retryable,
      });
    }
  );
});
