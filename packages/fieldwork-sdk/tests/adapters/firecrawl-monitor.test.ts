import { describe, expect, it } from "vitest";

import { firecrawl } from "../../src/adapters/firecrawl.js";
import { fieldwork } from "../../src/index.js";
import { fakeFetch, nth, inSequence } from "../helpers.js";

const url =
  "https://www.tilebar.com/product/portmore-aqua-3x8-glazed-ceramic-tile.html";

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

describe("firecrawl monitor", () => {
  const created = {
    data: {
      createdAt: "2026-11-01T00:00:00.000Z",
      goal: "the price changes",
      id: "m1",
      name: "Price watch",
      schedule: { cron: "0 */6 * * *", timezone: "UTC" },
      status: "active",
      targets: [{ type: "scrape", urls: [url] }],
      webhook: { url: "https://hooks.test/fw" },
    },
    success: true,
  };

  it("creates a page monitor with a cron schedule and webhook", async () => {
    const { web, calls } = client({ body: created });

    const monitor = await web.monitor.create({
      name: "Price watch",
      query: "the price changes",
      retentionDays: 14,
      schedule: { every: "6h" },
      timezone: "Europe/London",
      urls: [url],
      webhookUrl: "https://hooks.test/fw",
    });

    expect(nth(calls, 0).method).toBe("POST");
    expect(nth(calls, 0).url.pathname).toBe("/v2/monitor");
    expect(nth(calls, 0).body).toStrictEqual({
      goal: "the price changes",
      name: "Price watch",
      retentionDays: 14,
      schedule: { cron: "0 */6 * * *", timezone: "Europe/London" },
      targets: [{ type: "scrape", urls: [url] }],
      webhook: { url: "https://hooks.test/fw" },
    });
    expect(monitor).toMatchObject({
      createdAt: "2026-11-01T00:00:00.000Z",
      id: "m1",
      schedule: "0 */6 * * *",
      status: "active",
      watch: "the price changes",
      webhookUrl: "https://hooks.test/fw",
    });
  });

  it("creates a search monitor from a query alone", async () => {
    const { web, calls } = client({ body: created });
    await web.monitor.create({
      includeDomains: ["a.test"],
      maxResults: 20,
      query: "new terrazzo collections",
      schedule: { cron: "*/5 * * * *" },
      searchWindow: "24h",
    });

    expect(nth(calls, 0).body).toStrictEqual({
      goal: "new terrazzo collections",
      name: "new terrazzo collections",
      schedule: { cron: "*/5 * * * *" },
      targets: [
        {
          includeDomains: ["a.test"],
          maxResults: 20,
          queries: ["new terrazzo collections"],
          searchWindow: "24h",
          type: "search",
        },
      ],
    });
  });

  it("turns named intervals into cron and refuses what cron cannot express", async () => {
    const { web, calls } = client(
      { body: created },
      { body: created },
      { body: created },
      { body: created }
    );

    await inSequence(["hour", "day", "week", "1h"] as const, async (every) => {
      await web.monitor.create({ schedule: { every }, urls: [url] });
    });

    expect(calls.map((call) => call.body)).toMatchObject(
      ["0 * * * *", "0 0 * * *", "0 0 * * 0", "0 * * * *"].map((cron) => ({
        schedule: { cron },
      }))
    );

    const refused = { code: "InvalidRequest" };
    await inSequence(
      [
        { every: "5h" },
        { every: "3d" },
        { cron: "* * * * *" },
        { cron: "*/2 * * * *" },
        { cron: "0,3 * * * *" },
        { cron: "0 0 * *" },
      ] as const,
      async (schedule) => {
        await expect(
          web.monitor.create({ schedule, urls: [url] })
        ).rejects.toMatchObject(refused);
      }
    );

    await expect(
      web.monitor.create({ schedule: { every: "day" } })
    ).rejects.toMatchObject(refused);
    await expect(
      web.monitor.create({
        schedule: { every: "day" },
        searchWindow: "1h",
        urls: [url],
      })
    ).rejects.toMatchObject(refused);
    expect(calls).toHaveLength(4);
  });

  it("gets, lists and deletes monitors", async () => {
    const { web, calls } = client(
      { body: created },
      { body: { data: [created.data], success: true } },
      { body: { success: true } }
    );

    const monitor = await web.monitor.get("m1");
    const all = await web.monitor.list();
    await web.monitor.delete("m1");

    expect(monitor.id).toBe("m1");
    expect(all.map((item) => item.id)).toStrictEqual(["m1"]);
    expect(requests(calls)).toStrictEqual([
      "GET /v2/monitor/m1",
      "GET /v2/monitor",
      "DELETE /v2/monitor/m1",
    ]);
    expect(nth(calls, 1).url.searchParams.get("limit")).toBe("100");
    expect(nth(calls, 1).url.searchParams.get("offset")).toBe("0");
  });

  it("reads the monitor's checks as events", async () => {
    const { web, calls } = client({
      body: {
        data: [
          {
            finishedAt: "2026-11-01T06:00:05.000Z",
            id: "k1",
            status: "completed",
            summary: {
              changed: 1,
              error: 0,
              new: 1,
              removed: 0,
              same: 2,
              totalPages: 4,
            },
          },
          {
            createdAt: "2026-11-01T00:00:00.000Z",
            error: "no credits",
            id: "k2",
            status: "failed",
          },
        ],
        success: true,
      },
    });

    const events = await web.monitor.events("m1", { cursor: "100" });

    expect(nth(calls, 0).url.pathname).toBe("/v2/monitor/m1/checks");
    expect(nth(calls, 0).url.searchParams.get("offset")).toBe("100");
    expect(events.events).toMatchObject([
      {
        at: "2026-11-01T06:00:05.000Z",
        id: "k1",
        summary: "completed: 1 changed, 1 new, 0 removed, 0 error of 4 pages",
      },
      {
        at: "2026-11-01T00:00:00.000Z",
        id: "k2",
        summary: "failed: no credits",
      },
    ]);
    expect(events.next).toBeUndefined();
  });
});
