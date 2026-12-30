import { afterEach, describe, expect, it, vi } from "vitest";

import { brave } from "../../src/adapters/brave.js";
import { fieldwork } from "../../src/index.js";
import { fakeFetch, nth } from "../helpers.js";

const setup = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  const web = fieldwork({
    adapter: brave({ apiKey: "k", fetch, retries: 0 }),
  });

  return { calls, web };
};

const chunk = (content: string) =>
  `data: ${JSON.stringify({
    choices: [{ delta: { content }, index: 0 }],
    id: "c1",
    object: "chat.completion.chunk",
  })}`;

describe("brave adapter", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("needs a key from the options or BRAVE_API_KEY", () => {
    vi.stubEnv("BRAVE_API_KEY", "");

    expect(() => brave()).toThrow(/BRAVE_API_KEY/u);

    vi.stubEnv("BRAVE_API_KEY", "from-env");

    expect(() => brave()).not.toThrow();
  });

  it("offers search, images and answer, and refuses the rest", async () => {
    const { web } = setup();

    expect(web.capabilities).toMatchObject({
      answer: true,
      images: true,
      read: false,
      research: false,
      search: true,
      usage: false,
    });

    // Untyped JavaScript can still reach for a method Brave lacks.
    const untyped: Pick<typeof web, "supports"> & {
      read?: (url: string) => Promise<object>;
    } = web;

    await expect(untyped.read?.("https://a.test")).rejects.toMatchObject({
      code: "Unsupported",
    });
  });

  describe("images", () => {
    const imageBody = {
      extra: { might_be_offensive: false },
      query: { altered: "oak wood", original: "oak" },
      results: [
        {
          properties: {
            height: 1200,
            placeholder: "https://imgs.test/p.jpg",
            url: "https://a.test/oak.jpg",
            width: 2000,
          },
          source: "a.test",
          thumbnail: {
            height: 300,
            src: "https://imgs.test/t.jpg",
            width: 500,
          },
          title: "Oak grain",
          type: "image_result",
          url: "https://a.test/page",
        },
        {
          thumbnail: { src: "https://imgs.test/x.jpg" },
          title: "Only a thumbnail",
        },
      ],
      type: "images",
    };

    it("sends an image search with Brave's parameters", async () => {
      const { web, calls } = setup({ body: imageBody });
      await web.images("oak", {
        country: "gb",
        language: "en",
        limit: 100,
        safesearch: "off",
        spellcheck: false,
      });

      expect(nth(calls, 0).method).toBe("GET");
      expect(nth(calls, 0).url.pathname).toBe("/res/v1/images/search");
      expect(nth(calls, 0).headers["x-subscription-token"]).toBe("k");
      expect(Object.fromEntries(nth(calls, 0).url.searchParams)).toStrictEqual({
        count: "100",
        country: "GB",
        q: "oak",
        safesearch: "off",
        search_lang: "en",
        spellcheck: "false",
      });
    });

    it("normalizes images and reports the ones without an image URL", async () => {
      const { web } = setup({ body: imageBody });
      const response = await web.images("oak");

      expect(response.results).toStrictEqual([
        {
          height: 1200,
          sourceUrl: "https://a.test/page",
          thumbnailUrl: "https://imgs.test/t.jpg",
          title: "Oak grain",
          url: "https://a.test/oak.jpg",
          width: 2000,
        },
      ]);
      expect(response.meta?.warnings).toStrictEqual([
        'brave searched the spell-corrected query "oak wood"',
        "1 results had no image URL and were left out",
      ]);
      expect(response.raw).toStrictEqual(imageBody);
    });
  });

  describe("answer", () => {
    const stream = [
      chunk("Oak is "),
      chunk('hard<citation>{"start_index":0,"end_index":11,"number":1,'),
      chunk('"url":"https://a.test/oak","favicon":"https://imgs.test/a.ico",'),
      chunk('"snippet":"Oak is a hardwood"}</citation>'),
      chunk(
        ' and durable.<citation>{"number":2,"url":"https://b.test/oak","snippet":"Durable"}</citation>'
      ),
      chunk(
        '<citation>{"number":3,"url":"https://a.test/oak","snippet":"Janka 1290"}</citation>'
      ),
      chunk(
        `<usage>${JSON.stringify({
          "X-Request-Queries": 1,
          "X-Request-Requests": 1,
          "X-Request-Tokens-In": 1200,
          "X-Request-Tokens-Out": 80,
          "X-Request-Total-Cost": 0.0122,
        })}</usage>`
      ),
      "data: [DONE]",
      "",
    ].join("\n\n");

    it("asks Brave's answer endpoint for a cited stream", async () => {
      const { web, calls } = setup({ text: stream });
      await web.answer("Is oak hard?", {
        country: "gb",
        language: "EN",
        maxTokens: 500,
        model: "brave",
        safesearch: "strict",
        searchContextSize: "high",
        userLocation: {
          city: "London",
          country: "gb",
          timezone: "Europe/London",
        },
      });

      expect(nth(calls, 0).method).toBe("POST");
      expect(nth(calls, 0).url.pathname).toBe("/res/v1/chat/completions");
      expect(nth(calls, 0).headers["x-subscription-token"]).toBe("k");
      expect(nth(calls, 0).body).toStrictEqual({
        country: "GB",
        enable_citations: true,
        language: "en",
        max_completion_tokens: 500,
        messages: [{ content: "Is oak hard?", role: "user" }],
        model: "brave",
        safesearch: "strict",
        stream: true,
        web_search_options: {
          search_context_size: "high",
          user_location: {
            approximate: {
              city: "London",
              country: "GB",
              timezone: "Europe/London",
            },
            type: "approximate",
          },
        },
      });
    });

    it("sends only the required fields by default", async () => {
      const { web, calls } = setup({ text: stream });
      await web.answer("Is oak hard?");

      expect(nth(calls, 0).body).toStrictEqual({
        enable_citations: true,
        messages: [{ content: "Is oak hard?", role: "user" }],
        stream: true,
      });
    });

    it("joins the stream, lifts out citations and reads the cost", async () => {
      const { web } = setup({ text: stream });
      const response = await web.answer("Is oak hard?");

      expect(response.answer).toBe("Oak is hard and durable.");
      expect(response.citations).toStrictEqual([
        {
          excerpts: ["Oak is a hardwood", "Janka 1290"],
          url: "https://a.test/oak",
        },
        { excerpts: ["Durable"], url: "https://b.test/oak" },
      ]);
      expect(response.meta).toStrictEqual({
        usage: {
          costUsd: 0.0122,
          units: { queries: 1, requests: 1, tokensIn: 1200, tokensOut: 80 },
        },
      });
      expect(response.raw).toBe(stream);
    });

    it("reads a usage tag whose JSON is itself a string", async () => {
      const body = [
        chunk("Yes."),
        chunk(
          `<usage>${JSON.stringify(JSON.stringify({ "X-Request-Total-Cost": 0.5 }))}</usage>`
        ),
        "data: [DONE]",
      ].join("\n\n");

      const { web } = setup({ text: body });
      const response = await web.answer("q");

      expect(response.answer).toBe("Yes.");
      expect(response.citations).toStrictEqual([]);
      expect(response.meta).toStrictEqual({ usage: { costUsd: 0.5 } });
    });

    it("reads a plain completion body when Brave sends one", async () => {
      const { web } = setup({
        body: {
          choices: [{ message: { content: "Yes.", role: "assistant" } }],
        },
      });

      const response = await web.answer("q");

      expect(response.answer).toBe("Yes.");
      expect(response.meta).toBeUndefined();
    });

    it("fails when the stream holds no answer text", async () => {
      const { web } = setup({ text: "data: [DONE]\n\n" });

      await expect(web.answer("q")).rejects.toMatchObject({
        code: "ProviderError",
        provider: "brave",
      });
    });

    it("maps a plan error to a Fieldwork error", async () => {
      const { web } = setup({
        body: { error: { detail: "Answers plan required", status: 402 } },
        status: 402,
      });

      await expect(web.answer("q")).rejects.toMatchObject({
        provider: "brave",
        status: 402,
      });
    });
  });
});
