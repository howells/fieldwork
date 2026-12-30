import { describe, expect, it } from "vitest";

import { exa } from "../../src/adapters/exa.js";
import { fieldwork } from "../../src/index.js";
import { fakeFetch, nth } from "../helpers.js";

const url =
  "https://www.tilebar.com/product/portmore-aqua-3x8-glazed-ceramic-tile.html";

const client = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  return {
    calls,
    web: fieldwork({ adapter: exa({ apiKey: "k", fetch, retries: 0 }) }),
  };
};

describe("exa monitor", () => {
  const created = {
    createdAt: "2026-11-01T00:00:00Z",
    id: "mon_1",
    name: "Tile news",
    search: { query: "glazed tile launches" },
    status: "active",
    trigger: { period: "1d", type: "interval" },
    webhook: {
      events: ["monitor.run.completed"],
      url: "https://hooks.test/exa",
    },
    webhookSecret: "whsec_1",
  };

  it("creates a monitor and maps the schedule to an interval", async () => {
    const { web, calls } = client({ body: created, status: 201 });

    const info = await web.monitor.create({
      content: true,
      includeDomains: ["a.test"],
      limit: 20,
      metadata: { team: "tiles" },
      name: "Tile news",
      outputSchema: { type: "text" },
      query: "glazed tile launches",
      schedule: { every: "day" },
      webhookEvents: ["monitor.run.completed"],
      webhookUrl: "https://hooks.test/exa",
    });

    expect(nth(calls, 0).method).toBe("POST");
    expect(nth(calls, 0).url.pathname).toBe("/monitors");
    expect(nth(calls, 0).body).toStrictEqual({
      metadata: { team: "tiles" },
      name: "Tile news",
      outputSchema: { type: "text" },
      search: {
        contents: { text: true },
        includeDomains: ["a.test"],
        numResults: 20,
        query: "glazed tile launches",
      },
      trigger: { period: "1d", type: "interval" },
      webhook: {
        events: ["monitor.run.completed"],
        url: "https://hooks.test/exa",
      },
    });
    expect(info).toMatchObject({
      createdAt: "2026-11-01T00:00:00Z",
      id: "mon_1",
      schedule: "1d",
      status: "active",
      watch: "glazed tile launches",
      webhookUrl: "https://hooks.test/exa",
    });
    expect(info.raw).toHaveProperty("webhookSecret", "whsec_1");
  });

  it.each([
    [{ every: "hour" }, "1h"],
    [{ every: "week" }, "7d"],
    [{ every: "6h" }, "6h"],
    [{ every: "3d" }, "3d"],
  ] as const)("maps schedule %j to %s", async (schedule, period) => {
    const { web, calls } = client({ body: created, status: 201 });
    await web.monitor.create({
      query: "q",
      schedule,
      webhookUrl: "https://hooks.test/exa",
    });

    expect(nth(calls, 0).body).toMatchObject({
      trigger: { period, type: "interval" },
    });
  });

  it("creates a manual-only monitor without a schedule", async () => {
    const { web, calls } = client({ body: created, status: 201 });
    await web.monitor.create({
      query: "q",
      webhookUrl: "https://hooks.test/exa",
    });

    expect(nth(calls, 0).body).not.toHaveProperty("trigger");
  });

  it("refuses a schedule Exa cannot express", async () => {
    const { web, calls } = client();

    const create = async (schedule: Record<string, string> | string) =>
      await web.monitor.create({
        query: "q",
        // @ts-expect-error each schedule is one the types refuse
        schedule,
        webhookUrl: "https://hooks.test/exa",
      });

    await expect(create({ cron: "0 9 * * *" })).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    await expect(create({ every: "30m" })).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    await expect(create("daily")).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    await expect(create({ every: "0h" })).rejects.toMatchObject({
      code: "InvalidRequest",
    });
    expect(calls).toHaveLength(0);
  });

  it("gets and deletes a monitor", async () => {
    const { web, calls } = client({ body: created }, { body: created });
    const info = await web.monitor.get("mon_1");
    await web.monitor.delete("mon_1");

    expect(info.id).toBe("mon_1");
    expect(
      calls.map((call) => `${call.method} ${call.url.pathname}`)
    ).toStrictEqual(["GET /monitors/mon_1", "DELETE /monitors/mon_1"]);
  });

  it("lists every page of monitors", async () => {
    const { web, calls } = client(
      { body: { data: [created], hasMore: true, nextCursor: "c1" } },
      { body: { data: [{ ...created, id: "mon_2" }], hasMore: false } }
    );

    const monitors = await web.monitor.list();

    expect(monitors.map((item) => item.id)).toStrictEqual(["mon_1", "mon_2"]);
    expect(nth(calls, 0).url.searchParams.get("limit")).toBe("100");
    expect(nth(calls, 0).url.searchParams.has("cursor")).toBe(false);
    expect(nth(calls, 1).url.searchParams.get("cursor")).toBe("c1");
  });

  it("returns a monitor's runs as events with a cursor", async () => {
    const { web, calls } = client({
      body: {
        data: [
          {
            completedAt: "2026-11-02T00:00:00Z",
            createdAt: "2026-11-01T23:59:00Z",
            id: "run_a",
            monitorId: "mon_1",
            output: {
              content: "Two new lines launched.",
              grounding: [
                { citations: [{ title: "Launch", url }], field: "content" },
              ],
              results: [{ url }],
            },
            status: "completed",
          },
          {
            createdAt: "2026-11-03T00:00:00Z",
            id: "run_b",
            monitorId: "mon_1",
            output: { content: { lines: 2 } },
            status: "completed",
          },
          {
            createdAt: "2026-11-04T00:00:00Z",
            failReason: "search_failed",
            id: "run_c",
            monitorId: "mon_1",
            status: "failed",
          },
        ],
        hasMore: true,
        nextCursor: "c2",
      },
    });

    const events = await web.monitor.events("mon_1", {
      cursor: "c1",
      limit: 3,
    });

    expect(nth(calls, 0).url.pathname).toBe("/monitors/mon_1/runs");
    expect(nth(calls, 0).url.searchParams.get("cursor")).toBe("c1");
    expect(nth(calls, 0).url.searchParams.get("limit")).toBe("3");
    expect(events.next).toBe("c2");
    expect(events.events).toMatchObject([
      {
        at: "2026-11-02T00:00:00Z",
        citations: [{ title: "Launch", url }],
        id: "run_a",
        summary: "Two new lines launched.",
      },
      { at: "2026-11-03T00:00:00Z", id: "run_b", output: { lines: 2 } },
      { id: "run_c", summary: "Run failed: search_failed" },
    ]);
  });

  it("has no next cursor on the last page", async () => {
    const { web } = client({ body: { data: [], hasMore: false } });
    const events = await web.monitor.events("mon_1");

    expect(events.next).toBeUndefined();
  });
});
