import { describe, expect, it } from "vitest";

import { perplexity } from "../../src/adapters/perplexity.js";
import { fieldwork } from "../../src/index.js";
import type { DecisionQuestion } from "../../src/types.js";
import { fakeFetch, nth } from "../helpers.js";

const schema = {
  properties: { sku: { type: "string" } },
  required: ["sku"],
  type: "object",
};

const client = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  return {
    calls,
    web: fieldwork({
      adapter: perplexity({ apiKey: "k", fetch, retries: 0 }),
    }),
  };
};

const message = (value: string, annotations: unknown[] = []) => ({
  content: [{ annotations, text: value, type: "output_text" }],
  type: "message",
});

describe("perplexity search", () => {
  it("sends Perplexity's field names, dates as MM/DD/YYYY and a bearer key", async () => {
    const { web, calls } = client({ body: { id: "s1", results: [] } });
    await web.search("tile", {
      country: "GB",
      includeDomains: ["tilebar.com"],
      language: ["EN", "fr"],
      lastUpdatedAfter: "2026-02-01",
      lastUpdatedBefore: "2026-02-28",
      limit: 5,
      maxTokens: 2000,
      maxTokensPerResult: 500,
      publishedAfter: "2026-01-31",
      publishedBefore: "2026-03-01",
      queries: ["porcelain tile", "ceramic tile"],
      recency: "month",
      searchType: "fast",
    });

    expect(nth(calls, 0).method).toBe("POST");
    expect(nth(calls, 0).url.pathname).toBe("/search");
    expect(nth(calls, 0).headers.authorization).toBe("Bearer k");
    expect(nth(calls, 0).body).toStrictEqual({
      country: "GB",
      last_updated_after_filter: "02/01/2026",
      last_updated_before_filter: "02/28/2026",
      max_results: 5,
      max_tokens: 2000,
      max_tokens_per_page: 500,
      query: ["tile", "porcelain tile", "ceramic tile"],
      search_after_date_filter: "01/31/2026",
      search_before_date_filter: "03/01/2026",
      search_domain_filter: ["tilebar.com"],
      search_language_filter: ["en", "fr"],
      search_recency_filter: "month",
      search_type: "fast",
    });
  });

  it("sends a single query as a string and one language as a list", async () => {
    const { web, calls } = client({ body: { id: "s1", results: [] } });
    await web.search("tile", { language: "de" });

    expect(nth(calls, 0).body).toStrictEqual({
      query: "tile",
      search_language_filter: ["de"],
    });
  });

  it("prefixes excluded domains with a minus", async () => {
    const { web, calls } = client({ body: { id: "s1", results: [] } });
    await web.search("tile", {
      excludeDomains: ["pinterest.com", "reddit.com"],
    });

    expect(nth(calls, 0).body).toMatchObject({
      search_domain_filter: ["-pinterest.com", "-reddit.com"],
    });
  });

  it("splits date and last_updated and reports the request id", async () => {
    const { web } = client({
      body: {
        id: "e38104d5",
        results: [
          {
            date: "2026-02-01",
            last_updated: "2026-05-21",
            snippet: "s",
            title: "A",
            url: "https://a.test",
          },
          { date: null, snippet: "", title: "B", url: "https://b.test" },
        ],
        server_time: null,
      },
    });

    const response = await web.search("tile");

    expect(response.results).toStrictEqual([
      {
        lastUpdatedAt: "2026-05-21",
        publishedAt: "2026-02-01",
        snippet: "s",
        title: "A",
        url: "https://a.test",
      },
      { title: "B", url: "https://b.test" },
    ]);
    expect(response.meta).toStrictEqual({ requestId: "e38104d5" });
    expect(response.raw).toMatchObject({ id: "e38104d5" });
  });

  it("refuses include and exclude domains together before sending", async () => {
    const { web, calls } = client();

    await expect(
      web.search("tile", {
        excludeDomains: ["pinterest.com"],
        includeDomains: ["tilebar.com"],
      })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("refuses more than five queries in all", async () => {
    const { web, calls } = client();

    await expect(
      web.search("a", { queries: ["b", "c", "d", "e", "f"] })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("allows more than 20 results only for people search", async () => {
    const { web, calls } = client({ body: { id: "s1", results: [] } });

    await expect(web.search("tile", { limit: 30 })).rejects.toMatchObject({
      code: "InvalidRequest",
    });

    await web.search("head of design", { limit: 30, searchType: "people" });

    expect(calls).toHaveLength(1);
    expect(nth(calls, 0).body).toMatchObject({
      max_results: 30,
      search_type: "people",
    });
  });

  it("refuses more than 50 results for people search", async () => {
    const { web, calls } = client();

    await expect(
      web.search("head of design", { limit: 51, searchType: "people" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });

  it("refuses a date that is not YYYY-MM-DD", async () => {
    const { web } = client();

    await expect(
      web.search("tile", { publishedAfter: "01/31/2026" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
  });
});

describe("perplexity answer", () => {
  const reply = {
    id: "resp_1",
    output: [
      {
        results: [{ id: 1, title: "X", url: "https://x.test" }],
        type: "search_results",
      },
      message("Porcelain is denser.", [
        {
          end_index: 5,
          start_index: 0,
          title: "A",
          type: "url_citation",
          url: "https://a.test",
        },
        {
          end_index: 9,
          start_index: 6,
          title: "A",
          type: "url_citation",
          url: "https://a.test",
        },
      ]),
    ],
    status: "completed",
    usage: {
      cost: { currency: "USD", total_cost: 0.0042 },
      input_tokens: 100,
      output_tokens: 20,
      total_tokens: 120,
    },
  };

  it("asks the Agent API synchronously at the fast effort", async () => {
    const { web, calls } = client({ body: reply });
    await web.answer("Is porcelain denser than ceramic?");

    expect(nth(calls, 0).method).toBe("POST");
    expect(nth(calls, 0).url.pathname).toBe("/v1/agent");
    expect(nth(calls, 0).body).toStrictEqual({
      effort: "fast",
      input: "Is porcelain denser than ceramic?",
    });
  });

  it("sends schema, instructions, effort and continueFrom in Perplexity's fields", async () => {
    const { web, calls } = client({
      body: { ...reply, output: [message('{"sku":"X1"}')] },
    });

    const answer = await web.answer("SKU?", {
      continueFrom: "resp_0",
      effort: "low@2026-10-24.0",
      instructions: "Be brief.",
      schema,
    });

    expect(nth(calls, 0).body).toStrictEqual({
      effort: "low@2026-10-24.0",
      input: "SKU?",
      instructions: "Be brief.",
      previous_response_id: "resp_0",
      response_format: {
        json_schema: { name: "output", schema },
        type: "json_schema",
      },
    });
    expect(answer.output).toMatchObject({ sku: "X1" });
  });

  it("reads more annotations than one call can take as arguments", async () => {
    const annotation = {
      end_index: 1,
      start_index: 0,
      title: "A",
      type: "url_citation",
      url: "https://a.test",
    };

    const { web } = client({
      body: {
        ...reply,
        output: [
          message(
            "Many.",
            Array.from({ length: 140_000 }, () => annotation)
          ),
        ],
      },
    });

    const answer = await web.answer("Many?");

    expect(answer.citations).toStrictEqual([
      { title: "A", url: "https://a.test" },
    ]);
  });

  it("returns the cited sources, not everything retrieved, with cost and tokens", async () => {
    const { web } = client({ body: reply });
    const answer = await web.answer("Is porcelain denser than ceramic?");

    expect(answer.answer).toBe("Porcelain is denser.");
    expect(answer.citations).toStrictEqual([
      { title: "A", url: "https://a.test" },
    ]);
    expect(answer.continuationId).toBe("resp_1");
    expect(answer.meta).toStrictEqual({
      requestId: "resp_1",
      usage: {
        costUsd: 0.0042,
        units: { inputTokens: 100, outputTokens: 20, totalTokens: 120 },
      },
    });
    expect(answer.raw).toMatchObject({ id: "resp_1" });
  });

  it("warns when the answer stopped early", async () => {
    const { web } = client({ body: { ...reply, status: "incomplete" } });
    const answer = await web.answer("q");

    expect(answer.meta?.warnings).toStrictEqual([
      "perplexity stopped before finishing the answer",
    ]);
  });

  it("throws when the response failed", async () => {
    const { web } = client({
      body: {
        error: { message: "model overloaded", type: "overloaded" },
        id: "resp_2",
        output: [],
        status: "failed",
      },
    });

    await expect(web.answer("q")).rejects.toMatchObject({
      code: "ProviderError",
      retryable: true,
    });
  });
});

describe("perplexity decide", () => {
  const questions = {
    defect: { question: "Does the review report a defect?", type: "yesno" },
    mood: {
      choices: ["positive", "mixed", "negative"],
      question: "What is the sentiment?",
      type: "choice",
    },
    severity: {
      question: "How severe is it?",
      scale: { "1": "Cosmetic", "2": "Inconvenient", "3": "Unusable" },
      type: "score",
    },
  } satisfies Record<string, DecisionQuestion>;

  const reply = {
    answers: {
      defect: { noul: 0.94, type: "noul" },
      mood: {
        choice: "mixed",
        confidence: 0.92,
        probabilities: { mixed: 0.95, negative: 0.03, positive: 0.02 },
        type: "choice",
      },
      severity: {
        confidence: 0.78,
        legend: { "0": "Cosmetic", "1": "Inconvenient", "2": "Unusable" },
        probabilities: { "0": 0.01, "1": 0.2, "2": 0.79 },
        score: 1.78,
        type: "score",
      },
    },
    model: "pplx-decider-latest",
    usage: { input_tokens: 367, output_tokens: 3 },
  };

  it("maps yesno, choice and score to noul, choice and score", async () => {
    const { web, calls } = client({ body: reply });
    await web.decide({ review: "The battery died." }, questions);

    expect(nth(calls, 0).method).toBe("POST");
    expect(nth(calls, 0).url.pathname).toBe("/v1/decisions");
    expect(nth(calls, 0).headers.authorization).toBe("Bearer k");
    expect(nth(calls, 0).body).toStrictEqual({
      model: "pplx-decider-latest",
      questions: {
        defect: {
          instructions: "Does the review report a defect?",
          type: "noul",
        },
        mood: {
          criteria: { mixed: null, negative: null, positive: null },
          instructions: "What is the sentiment?",
          type: "choice",
        },
        severity: {
          criteria: ["Cosmetic", "Inconvenient", "Unusable"],
          instructions: "How severe is it?",
          type: "score",
        },
      },
      state: { review: "The battery died." },
    });
  });

  it("sends the chosen decider model and a text context as state", async () => {
    const { web, calls } = client({ body: reply });
    await web.decide("The battery died.", questions, {
      model: "pplx-decider-flash-v1.3",
    });

    expect(nth(calls, 0).body).toMatchObject({
      model: "pplx-decider-flash-v1.3",
      state: "The battery died.",
    });
  });

  it("returns probabilities keyed by the caller's names and scores", async () => {
    const { web } = client({ body: reply });
    const decisions = await web.decide("The battery died.", questions);

    expect(decisions.answers).toStrictEqual({
      defect: { probability: 0.94 },
      mood: {
        choice: "mixed",
        confidence: 0.92,
        probabilities: { mixed: 0.95, negative: 0.03, positive: 0.02 },
      },
      severity: {
        choice: "3",
        confidence: 0.78,
        probabilities: { "1": 0.01, "2": 0.2, "3": 0.79 },
      },
    });
    expect(decisions.citations).toStrictEqual([]);
    expect(decisions.meta).toStrictEqual({
      usage: { units: { inputTokens: 367, outputTokens: 3 } },
    });
    expect(decisions.raw).toMatchObject({ model: "pplx-decider-latest" });
  });

  it("answers only the questions asked and fails naming any left unanswered", async () => {
    const extra = {
      ...reply,
      answers: { ...reply.answers, unasked: { noul: 0.5, type: "noul" } },
    };

    const partial = {
      ...reply,
      answers: { mood: reply.answers.mood },
    };

    const { web } = client({ body: extra }, { body: partial });
    const decisions = await web.decide("The battery died.", questions);

    expect(Object.keys(decisions.answers)).toStrictEqual([
      "defect",
      "mood",
      "severity",
    ]);
    await expect(
      web.decide("The battery died.", questions)
    ).rejects.toMatchObject({
      cause: partial,
      code: "ProviderError",
      message: "perplexity returned no complete answer for defect, severity",
      provider: "perplexity",
    });
  });

  it("fails naming any question answered without its probability or choice", async () => {
    const body = {
      ...reply,
      answers: {
        defect: { confidence: 0.5, type: "noul" },
        mood: { confidence: 0.4, probabilities: {}, type: "choice" },
        severity: reply.answers.severity,
      },
    };

    const { web } = client({ body });

    await expect(
      web.decide("The battery died.", questions)
    ).rejects.toMatchObject({
      cause: body,
      code: "ProviderError",
      message: "perplexity returned no complete answer for defect, mood",
      provider: "perplexity",
    });
  });

  it("refuses a context that is not text, an object or a list", async () => {
    const { web, calls } = client();

    await expect(web.decide(null, questions)).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    expect(calls).toHaveLength(0);
  });
});

describe("perplexity capabilities", () => {
  it("offers search, answer, research and decide only", () => {
    const { web } = client();

    expect(web.capabilities).toMatchObject({
      act: false,
      answer: true,
      crawl: false,
      decide: true,
      extract: false,
      images: false,
      map: false,
      parse: false,
      read: false,
      research: true,
      search: true,
    });
  });
});
