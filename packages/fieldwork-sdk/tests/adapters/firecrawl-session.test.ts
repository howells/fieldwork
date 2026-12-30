import { describe, expect, it } from "vitest";

import { firecrawl } from "../../src/adapters/firecrawl.js";
import { fieldwork } from "../../src/index.js";
import { fakeFetch, nth } from "../helpers.js";

const client = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  return {
    calls,
    web: fieldwork({
      adapter: firecrawl({ apiKey: "k", fetch, retries: 0 }),
    }),
  };
};

const requests = (calls: { method: string; url: URL }[]) =>
  calls.map((call) => `${call.method} ${call.url.pathname}`);

describe("firecrawl act", () => {
  it("closes the browser session after running a script", async () => {
    const { web, calls } = client(
      { body: { id: "s1", success: true } },
      {
        body: {
          exitCode: 0,
          result: "",
          stderr: "",
          stdout: "4x4\n",
          success: true,
        },
      },
      { body: { creditsBilled: 2, success: true } }
    );

    const result = await web.act("console.log('4x4')", { ttl: 60 });

    expect(result).toMatchObject({
      exitCode: 0,
      meta: { usage: { credits: 2 } },
      stdout: "4x4\n",
    });
    expect(result.sessionId).toBeUndefined();
    expect(requests(calls)).toStrictEqual([
      "POST /v2/interact",
      "POST /v2/interact/s1/execute",
      "DELETE /v2/interact/s1",
    ]);
    expect(nth(calls, 0).body).toStrictEqual({ activityTtl: 60, ttl: 60 });
    expect(nth(calls, 1).body).toStrictEqual({
      code: "console.log('4x4')",
      language: "node",
    });
  });

  it("reports a failed or killed script instead of passing it off as success", async () => {
    const { web } = client(
      { body: { id: "s2", success: true } },
      {
        body: {
          error: "ReferenceError: x is not defined",
          exitCode: 1,
          stderr: "boom",
          stdout: "",
          success: true,
        },
      },
      { body: { success: true } },
      { body: { id: "s3", success: true } },
      { body: { exitCode: null, killed: true, stdout: "", success: false } },
      { body: { success: true } }
    );

    const failed = await web.act("x");

    expect(failed).toMatchObject({
      error: "ReferenceError: x is not defined",
      exitCode: 1,
      stderr: "boom",
    });

    const killed = await web.act("while(true){}", { timeout: 2000 });

    expect(killed.killed).toBe(true);
    expect(killed.error).toMatch(/did not succeed/u);
  });

  it("sends the script's time limit in seconds and gives the request room to report", async () => {
    const { web, calls } = client(
      { body: { id: "s4", success: true } },
      { body: { stdout: "", success: true } },
      { body: { success: true } }
    );

    await web.act("1", { language: "python", timeout: 2500 });

    expect(nth(calls, 1).body).toStrictEqual({
      code: "1",
      language: "python",
      timeout: 3,
    });
    await expect(web.act("1", { timeout: 301_000 })).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    expect(calls).toHaveLength(3);
  });

  it("keeps the session open and returns its id", async () => {
    const { web, calls } = client(
      { body: { id: "s5", success: true } },
      { body: { stdout: "a", success: true } }
    );

    const result = await web.act("1", {
      country: "de",
      keepSession: true,
      profile: { name: "p" },
    });

    expect(result.sessionId).toBe("s5");
    expect(requests(calls)).toStrictEqual([
      "POST /v2/interact",
      "POST /v2/interact/s5/execute",
    ]);
    expect(nth(calls, 0).body).toStrictEqual({
      location: { country: "DE" },
      profile: { name: "p" },
    });
  });

  it("runs in an existing session and leaves it open", async () => {
    const { web, calls } = client({ body: { stdout: "b", success: true } });
    const result = await web.act("1", { session: "s6" });

    expect(requests(calls)).toStrictEqual(["POST /v2/interact/s6/execute"]);
    expect(result.sessionId).toBe("s6");
  });

  it("closes a session it opened when the script request fails", async () => {
    const { web, calls } = client(
      { body: { id: "s7", success: true } },
      { body: { error: "bad gateway" }, status: 502 },
      { body: { success: true } }
    );

    await expect(web.act("1", { keepSession: true })).rejects.toMatchObject({
      status: 502,
    });
    expect(requests(calls).at(-1)).toBe("DELETE /v2/interact/s7");
  });

  it("reports a session it could not close, with its id", async () => {
    const { web } = client(
      { body: { id: "s8", success: true } },
      { body: { stdout: "c", success: true } },
      { body: { error: "unavailable" }, status: 503 }
    );

    const result = await web.act("1");

    expect(result.sessionId).toBe("s8");
    expect(result.meta?.warnings).toStrictEqual([
      expect.stringContaining("could not close session s8"),
    ]);
  });

  it("names a session it could not close when the script fails", async () => {
    const { web } = client(
      { body: { id: "s9", success: true } },
      { body: { error: "bad gateway" }, status: 502 },
      { body: { error: "unavailable" }, status: 503 }
    );

    await expect(web.act("1")).rejects.toMatchObject({
      message: expect.stringContaining("could not close session s9"),
      status: 502,
    });
  });

  it("refuses session settings for a session that already exists", async () => {
    const { web, calls } = client();

    await expect(
      web.act("1", { session: "s8", ttl: 60 })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect(calls).toHaveLength(0);
  });
});

describe("firecrawl browser", () => {
  it("opens a session and returns its CDP and live view URLs", async () => {
    const { web, calls } = client({
      body: {
        cdpUrl: "wss://cdp.test/b1",
        expiresAt: "2026-11-01T12:00:00.000Z",
        id: "b1",
        interactiveLiveViewUrl: "https://live.test/b1/i",
        liveViewUrl: "https://live.test/b1",
        success: true,
      },
    });

    const session = await web.browser.open({
      country: "gb",
      profile: { name: "shop", saveChanges: false },
      ttl: 120,
    });

    expect(nth(calls, 0).method).toBe("POST");
    expect(nth(calls, 0).url.pathname).toBe("/v2/interact");
    expect(nth(calls, 0).body).toStrictEqual({
      activityTtl: 120,
      location: { country: "GB" },
      profile: { name: "shop", saveChanges: false },
      ttl: 120,
    });
    expect(session).toMatchObject({
      cdpUrl: "wss://cdp.test/b1",
      expiresAt: "2026-11-01T12:00:00.000Z",
      id: "b1",
      liveViewUrl: "https://live.test/b1",
    });
  });

  it("closes a session by id", async () => {
    const { web, calls } = client({ body: { success: true } });
    await web.browser.close("b1");

    expect(requests(calls)).toStrictEqual(["DELETE /v2/interact/b1"]);
  });
});
