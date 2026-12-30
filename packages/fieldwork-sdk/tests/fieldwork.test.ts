import { env } from "node:process";

import { describe, expect, it } from "vitest";

import { exa } from "../src/adapters/exa.js";
import { firecrawl } from "../src/adapters/firecrawl.js";
import { parallel } from "../src/adapters/parallel.js";
import { perplexity } from "../src/adapters/perplexity.js";
import { tavily } from "../src/adapters/tavily.js";
import {
  fieldwork,
  FieldworkError,
  router,
  runtimeRouter,
} from "../src/index.js";
import { fakeFetch, nth } from "./helpers.js";

/** What a group capability the provider lacks looks like to an untyped caller. */
interface MissingGroup {
  then?: unknown;
  [Symbol.toPrimitive]?: unknown;
  create: () => Promise<never>;
}

describe("a Fieldwork instance", () => {
  it("exposes only the capabilities its provider offers", () => {
    const web = fieldwork({
      adapter: tavily({ apiKey: "k", fetch: fakeFetch().fetch, retries: 0 }),
    });

    expect(web.provider).toBe("tavily");
    expect(web.capabilities).toStrictEqual({
      act: false,
      answer: true,
      browser: false,
      crawl: true,
      decide: false,
      discover: false,
      download: false,
      extract: false,
      images: true,
      map: true,
      monitor: false,
      parse: false,
      product: false,
      read: true,
      readMany: true,
      research: true,
      reverseImage: false,
      search: true,
      usage: true,
    });
    expect(web.supports("act")).toBe(false);
  });

  it("refuses an unsupported capability at runtime instead of falling back", async () => {
    const { fetch, calls } = fakeFetch();

    const web = fieldwork({
      adapter: tavily({ apiKey: "k", fetch, retries: 0 }),
    });

    // @ts-expect-error Tavily has no browser, so act does not exist on this instance.
    // oxlint-disable-next-line typescript/no-unsafe-call -- calling the missing method is the point of the test
    const attempt = web.act("return 1");

    await expect(attempt).rejects.toMatchObject({
      code: "Unsupported",
      provider: "tavily",
    });
    expect(calls).toHaveLength(0);
  });

  it("keeps a missing group inert to await and inspection, while its methods refuse", async () => {
    const { fetch, calls } = fakeFetch();

    const web = fieldwork({
      adapter: tavily({ apiKey: "k", fetch, retries: 0 }),
    });

    // @ts-expect-error Tavily has no monitor, so the group does not exist on this instance.
    const group: MissingGroup = web.monitor;

    expect(group.then).toBeUndefined();
    expect(group[Symbol.toPrimitive]).toBeUndefined();
    await expect(Promise.resolve(group)).resolves.toBe(group);
    await expect(group.create()).rejects.toMatchObject({
      code: "Unsupported",
      provider: "tavily",
    });
    expect(calls).toHaveLength(0);
  });

  it("types each call with its provider's own options", () => {
    const web = fieldwork({
      adapter: exa({ apiKey: "k", fetch: fakeFetch().fetch, retries: 0 }),
    });

    // @ts-expect-error Exa search has no `topic`; that is a Tavily option.
    void web.search("tiles", { topic: "news" }).catch(() => null);

    // @ts-expect-error Exa has no crawl.
    expect(web.crawl).toBeTypeOf("function");
  });

  it("needs an API key", () => {
    const saved = env.EXA_API_KEY;
    delete env.EXA_API_KEY;

    expect(() => exa()).toThrow(FieldworkError);

    if (saved !== undefined) {
      env.EXA_API_KEY = saved;
    }
  });

  it("maps provider HTTP failures to normalized codes", async () => {
    const { fetch } = fakeFetch(
      {
        body: { error: "slow down" },
        headers: { "retry-after": "3" },
        status: 429,
      },
      { body: { detail: { error: "plan limit" } }, status: 432 },
      { body: { message: "bad key" }, status: 401 }
    );

    const web = fieldwork({
      adapter: tavily({ apiKey: "k", fetch, retries: 0 }),
    });

    await expect(web.search("a")).rejects.toMatchObject({
      code: "RateLimited",
      retryAfter: 3,
      status: 429,
    });
    await expect(web.search("a")).rejects.toMatchObject({
      code: "RateLimited",
      status: 432,
    });
    await expect(web.search("a")).rejects.toMatchObject({
      code: "Unauthorized",
      status: 401,
    });
  });
});

describe("routing by capability", () => {
  it("sends each capability to its named adapter and nothing else", async () => {
    const searchFetch = fakeFetch({
      body: {
        results: [{ excerpts: ["x"], title: "A", url: "https://a.test" }],
      },
    });

    const readFetch = fakeFetch({
      body: {
        data: { markdown: "# A", metadata: { url: "https://a.test" } },
        success: true,
      },
    });

    const web = fieldwork({
      adapter: router({
        read: firecrawl({ apiKey: "f", fetch: readFetch.fetch, retries: 0 }),
        search: parallel({ apiKey: "p", fetch: searchFetch.fetch, retries: 0 }),
      }),
    });

    const found = await web.search("a");
    const page = await web.read(nth(found.results, 0).url);

    expect(page.markdown).toBe("# A");
    expect(nth(searchFetch.calls, 0).url.hostname).toBe("api.parallel.ai");
    expect(nth(readFetch.calls, 0).url.hostname).toBe("api.firecrawl.dev");
    expect(web.capabilities.research).toBe(false);
    expect(Object.keys(web.raw).toSorted()).toStrictEqual([
      "firecrawl",
      "parallel",
    ]);
  });

  it("rejects a route to an adapter that lacks the capability", () => {
    expect(() =>
      router({
        // @ts-expect-error Perplexity has no crawl.
        crawl: perplexity({
          apiKey: "k",
          fetch: fakeFetch().fetch,
          retries: 0,
        }),
      })
    ).toThrow(/does not offer crawl/u);
  });

  it("checks routes built at run time when the router is built", () => {
    const routes = {
      crawl: perplexity({ apiKey: "k", fetch: fakeFetch().fetch, retries: 0 }),
    };

    expect(() => runtimeRouter(routes)).toThrow(/does not offer crawl/u);

    const web = fieldwork({
      adapter: runtimeRouter({
        read: firecrawl({ apiKey: "k", fetch: fakeFetch().fetch, retries: 0 }),
      }),
    });

    expect(web.providerFor("read")).toBe("firecrawl");
  });

  it("refuses a route key that is not a capability", () => {
    const reader = firecrawl({
      apiKey: "k",
      fetch: fakeFetch().fetch,
      retries: 0,
    });

    // A routes object from configuration, with a key that names no capability.
    const routes = { fetch: reader, read: reader };
    const call = () => runtimeRouter(routes);

    expect(call).toThrow(expect.objectContaining({ code: "InvalidRequest" }));
    expect(call).toThrow(/fetch is not a capability/u);
  });

  it("shares one adapter across routes but refuses two of one provider", () => {
    const shared = exa({ apiKey: "k", fetch: fakeFetch().fetch, retries: 0 });

    const web = fieldwork({
      adapter: router({ read: shared, search: shared }),
    });

    expect(Object.keys(web.raw)).toStrictEqual(["exa"]);
    expect(() =>
      router({
        read: exa({ apiKey: "a", fetch: fakeFetch().fetch, retries: 0 }),
        search: exa({ apiKey: "b", fetch: fakeFetch().fetch, retries: 0 }),
      })
    ).toThrow(/two exa adapters/u);
  });
});
