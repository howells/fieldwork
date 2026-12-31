import { afterEach, describe, expect, it, vi } from "vitest";

import { kitesurf } from "../../src/adapters/kitesurf.js";
import { fieldwork } from "../../src/index.js";
import { toolsFor } from "../../src/tools.js";
import { fakeFetch, nth } from "../helpers.js";

const ACCOUNT = "0123456789abcdef0123456789abcdef";
const KEY = `${ACCOUNT}:browser-token`;
const ROOT = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/browser-run`;
const URL_READ = "https://shop.test/tile";
const CODE = "async ({ send }) => { return 42; }";

const client = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  const web = fieldwork({
    adapter: kitesurf({ apiKey: KEY, fetch, retries: 0 }),
  });

  return { calls, web };
};

describe("Kitesurf", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("requires an account ID and a token, and keeps both out of errors", () => {
    vi.stubEnv("KITESURF_API_KEY", undefined);

    expect(() => kitesurf()).toThrow(/KITESURF_API_KEY/u);

    for (const apiKey of [
      "secret",
      "bogus:secret",
      `${ACCOUNT}:`,
      `${ACCOUNT}:a b`,
    ]) {
      expect(() => kitesurf({ apiKey })).toThrow(
        expect.objectContaining({
          code: "Unauthorized",
          message: expect.not.stringContaining(apiKey),
        })
      );
    }
  });

  it("selects the engine, separates credentials and reads the final page with its usage", async () => {
    vi.stubEnv("KITESURF_API_KEY", KEY);
    const finalUrl = "https://shop.test/blue";

    const body = {
      messages: [{ message: "notice" }],
      meta: { finalUrl, status: 200, title: "  Blue  " },
      result: "# Blue",
      success: true,
    };

    const { calls, fetch } = fakeFetch({
      body,
      headers: { "cf-ray": "id-LHR", "x-browser-ms-used": "175" },
    });

    const web = fieldwork({ adapter: kitesurf({ fetch }) });
    const page = await web.read(URL_READ);
    const call = nth(calls, 0);

    expect(call.url.href).toBe(`${ROOT}/markdown?browser=kitesurf`);
    expect(call.method).toBe("POST");
    expect(call.headers.authorization).toBe("Bearer browser-token");
    expect(call.body).toStrictEqual({ url: URL_READ });
    expect(page).toStrictEqual({
      markdown: "# Blue",
      meta: {
        requestId: "id-LHR",
        usage: { units: { browser_ms: 175 } },
        warnings: ["notice"],
      },
      raw: body,
      statusCode: 200,
      title: "Blue",
      url: finalUrl,
    });
  });

  it("returns rendered HTML directly with no Markdown conversion", async () => {
    const body = { result: "<span>blue</span>", success: true };
    const { web, calls } = client({ body });
    const page = await web.read(URL_READ, { format: "raw", links: false });

    expect(nth(calls, 0).url.href).toBe(`${ROOT}/content?browser=kitesurf`);
    expect(page).toMatchObject({
      raw: body,
      rawHtml: body.result,
      url: URL_READ,
    });
    expect(page).not.toHaveProperty("markdown");
    expect(page).not.toHaveProperty("links");
  });

  it.each([
    ["raw", "content", "rawHtml"],
    ["markdown", "markdown", "markdown"],
  ] as const)(
    "gets %s and links in a single snapshot after the selector appears",
    async (format, field, key) => {
      const body = {
        result: {
          [field]: "Blue",
          links: ["https://shop.test/spec.pdf", "", null],
        },
        success: true,
      };

      const { calls, web } = client({ body });

      const page = await web.read(URL_READ, {
        format,
        links: true,
        waitForSelector: ".finish",
      });

      expect(calls).toHaveLength(1);
      expect(nth(calls, 0).url.href).toBe(`${ROOT}/snapshot?browser=kitesurf`);
      expect(nth(calls, 0).body).toStrictEqual({
        formats: [field, "links"],
        url: URL_READ,
        waitForSelector: { selector: ".finish" },
      });
      expect(page).toMatchObject({
        [key]: "Blue",
        links: ["https://shop.test/spec.pdf"],
        raw: body,
      });
    }
  );

  it("refuses invalid input before making a call", async () => {
    const { calls, web } = client();

    await expect(web.read("file:///tmp/page")).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    await expect(
      web.read(URL_READ, { waitForSelector: " " })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    await expect(web.act(" ")).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    expect(calls).toHaveLength(0);
  });

  it.each([404, 410])(
    "maps an origin %i to NotFound even when Cloudflare returned 200",
    async (status) => {
      const { web } = client({
        body: { meta: { status }, result: "gone", success: true },
      });

      await expect(web.read(URL_READ)).rejects.toMatchObject({
        code: "NotFound",
        provider: "kitesurf",
        status,
      });
    }
  );

  it("refuses provider failures and incomplete responses", async () => {
    const { web } = client(
      { body: { errors: [{ message: "could not navigate" }], success: false } },
      { body: { result: { links: [] }, success: true } },
      { body: { success: true } }
    );

    await expect(web.read(URL_READ)).rejects.toThrow(/could not navigate/u);
    await expect(web.read(URL_READ, { links: true })).rejects.toMatchObject({
      code: "ProviderError",
    });
    await expect(web.read(URL_READ)).rejects.toMatchObject({
      code: "ProviderError",
    });
  });

  it("runs one CDP function and preserves its returned value and console", async () => {
    const body = {
      meta: {
        console: [
          { args: ["hello", 2, { blue: true }], level: "log" },
          { args: ["warning"], level: "warn" },
          { args: ["failed"], level: "error" },
        ],
        consoleTruncated: true,
      },
      result: 42,
      success: true,
    };

    const { calls, web } = client({ body });
    const run = await web.act(CODE, { timeout: 150_000 });

    expect(calls).toHaveLength(1);
    expect(nth(calls, 0).url.href).toBe(`${ROOT}/script?browser=kitesurf`);
    expect(nth(calls, 0).body).toStrictEqual({ code: CODE, timeout: 120_000 });
    expect(run).toStrictEqual({
      meta: { warnings: [expect.stringContaining("truncated")] },
      raw: body,
      result: 42,
      stderr: "warning\nfailed",
      stdout: 'hello 2 {"blue":true}',
    });
  });

  it("returns a script exception with prior console output, and throws unrelated 422 errors", async () => {
    const body = {
      errors: [{ code: 2000, message: "bad selector" }],
      meta: { console: [{ args: ["before"], level: "log" }] },
      success: false,
    };

    const { web } = client(
      { body, headers: { "x-browser-ms-used": "32" }, status: 422 },
      {
        body: {
          errors: [{ code: 1001, message: "bad request" }],
          success: false,
        },
        status: 422,
      }
    );

    await expect(web.act(CODE)).resolves.toStrictEqual({
      error: "bad selector",
      meta: { usage: { units: { browser_ms: 32 } } },
      raw: body,
      stderr: "",
      stdout: "before",
    });
    await expect(web.act(CODE)).rejects.toMatchObject({
      code: "InvalidRequest",
      status: 422,
    });
  });

  it("never repeats a script after an ambiguous failure", async () => {
    const { calls, web } = client({ body: {}, status: 503 });

    await expect(web.act(CODE, { retries: 2 })).rejects.toMatchObject({
      retryable: false,
      status: 503,
    });
    expect(calls).toHaveLength(1);
  });

  it("offers scripts only on request and never offers a reusable browser", () => {
    const { web } = client();

    expect(toolsFor(web).map((tool) => tool.name)).toStrictEqual(["read_page"]);
    expect(
      toolsFor(web, { allow: ["act", "browser"] }).map((tool) => tool.name)
    ).toStrictEqual(["read_page", "run_browser_script"]);
  });
});
