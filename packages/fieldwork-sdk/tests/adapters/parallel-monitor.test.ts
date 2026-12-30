import { describe, expect, it } from "vitest";

import { parallel } from "../../src/adapters/parallel.js";
import { fieldwork, FieldworkError } from "../../src/index.js";
import { fakeFetch, nth, inSequence } from "../helpers.js";

const schema = {
  properties: { sku: { type: "string" } },
  required: ["sku"],
  type: "object",
};

const url =
  "https://www.tilebar.com/product/portmore-aqua-3x8-glazed-ceramic-tile.html";

const connect = (...replies: Parameters<typeof fakeFetch>) => {
  const { fetch, calls } = fakeFetch(...replies);

  return {
    calls,
    web: fieldwork({
      adapter: parallel({ apiKey: "k", fetch, retries: 0 }),
    }),
  };
};

describe("parallel monitor", () => {
  const monitor = {
    created_at: "2026-11-01T10:00:00Z",
    frequency: "1d",
    last_run_at: null,
    monitor_id: "monitor_1",
    processor: "lite",
    settings: { query: "new Portmore colorways" },
    status: "active",
    type: "event_stream",
    webhook: { event_types: [], url: "https://hooks.test/p" },
  };

  it("creates an event stream monitor", async () => {
    const { web, calls } = connect({ body: monitor, status: 201 });

    const info = await web.monitor.create({
      country: "GB",
      includeBackfill: true,
      includeDomains: ["tilebar.com"],
      metadata: { case: "1" },
      processor: "base",
      publishedAfter: "2026-01-01",
      query: "new Portmore colorways",
      schedule: { every: "day" },
      schema,
      webhookEvents: ["monitor.event.detected"],
      webhookUrl: "https://hooks.test/p",
    });

    expect(calls[0]).toMatchObject({ method: "POST" });
    expect(nth(calls, 0).url.pathname).toBe("/v1/monitors");
    expect(nth(calls, 0).body).toStrictEqual({
      frequency: "1d",
      metadata: { case: "1" },
      processor: "base",
      settings: {
        advanced_settings: {
          location: "GB",
          source_policy: {
            after_date: "2026-01-01",
            include_domains: ["tilebar.com"],
          },
        },
        include_backfill: true,
        output_schema: { json_schema: schema, type: "json" },
        query: "new Portmore colorways",
      },
      type: "event_stream",
      webhook: {
        event_types: ["monitor.event.detected"],
        url: "https://hooks.test/p",
      },
    });
    expect(info).toStrictEqual({
      createdAt: "2026-11-01T10:00:00Z",
      id: "monitor_1",
      raw: monitor,
      schedule: "1d",
      status: "active",
      watch: "new Portmore colorways",
      webhookUrl: "https://hooks.test/p",
    });
  });

  it("creates a snapshot monitor from a Task run", async () => {
    const { web, calls } = connect({
      body: {
        ...monitor,
        settings: { query: "SKU?", task_run_id: "trun_1" },
        type: "snapshot",
      },
      status: 201,
    });

    const info = await web.monitor.create({
      schedule: { every: "12h" },
      taskRunId: "trun_1",
    });

    expect(nth(calls, 0).body).toStrictEqual({
      frequency: "12h",
      settings: { task_run_id: "trun_1" },
      type: "snapshot",
    });
    expect(info.watch).toBe("SKU?");
  });

  it("maps schedules to Parallel's frequency", async () => {
    const frequencies: [
      Parameters<typeof web.monitor.create>[0]["schedule"],
      string,
    ][] = [
      [{ every: "hour" }, "1h"],
      [{ every: "week" }, "1w"],
      [{ every: "6h" }, "6h"],
      [{ every: "30d" }, "30d"],
      [{ every: "720h" }, "720h"],
    ];

    const { web, calls } = connect(
      ...frequencies.map(() => ({ body: monitor, status: 201 }))
    );

    await inSequence(frequencies, async ([schedule]) => {
      await web.monitor.create({ query: "q", schedule });
    });

    expect(calls.map((call) => call.body)).toMatchObject(
      frequencies.map(([, frequency]) => ({ frequency }))
    );
  });

  it("refuses schedules Parallel cannot express, before sending", async () => {
    const { web, calls } = connect();
    await inSequence(
      [
        { cron: "0 9 * * 1" },
        { every: "31d" },
        { every: "721h" },
        { every: "0h" },
      ] as const,
      async (schedule) => {
        await expect(
          web.monitor.create({ query: "q", schedule })
        ).rejects.toMatchObject({
          code: "InvalidRequest",
          provider: "parallel",
        });
      }
    );

    expect(calls).toHaveLength(0);
  });

  it("refuses options a monitor cannot take, before sending", async () => {
    const { web, calls } = connect();
    const schedule = { every: "day" } as const;

    const refused: unknown[] = [
      // Parallel monitors cannot watch a list of URLs.
      { query: "q", schedule, urls: ["https://a.test"] },
      { schedule },
      { query: "q", schedule, taskRunId: "trun_1" },
      {
        excludeDomains: ["b.test"],
        includeDomains: ["a.test"],
        query: "q",
        schedule,
      },
      { query: "q", schedule, webhookEvents: ["monitor.event.detected"] },
    ];

    const codes: unknown[] = [];
    await inSequence(refused, async (options) => {
      try {
        // @ts-expect-error each set of options is one the types refuse
        await web.monitor.create(options);
        codes.push("sent");
      } catch (error) {
        codes.push(error instanceof FieldworkError ? error.code : error);
      }
    });

    expect(codes).toStrictEqual(refused.map(() => "InvalidRequest"));
    expect(calls).toHaveLength(0);
  });

  it("gets one monitor", async () => {
    const { web, calls } = connect({ body: monitor });
    const info = await web.monitor.get("monitor_1");

    expect(calls[0]).toMatchObject({ method: "GET" });
    expect(nth(calls, 0).url.pathname).toBe("/v1/monitors/monitor_1");
    expect(info.id).toBe("monitor_1");
  });

  it("lists every page of monitors", async () => {
    const { web, calls } = connect(
      { body: { monitors: [monitor], next_cursor: "cursor_2" } },
      { body: { monitors: [{ ...monitor, monitor_id: "monitor_2" }] } }
    );

    const monitors = await web.monitor.list();

    expect(nth(calls, 0).url.pathname).toBe("/v1/monitors");
    expect(nth(calls, 0).url.searchParams.get("limit")).toBe("100");
    expect(nth(calls, 1).url.searchParams.get("cursor")).toBe("cursor_2");
    expect(monitors.map((item) => item.id)).toStrictEqual([
      "monitor_1",
      "monitor_2",
    ]);
  });

  it("stops listing when a cursor repeats", async () => {
    const { web, calls } = connect(
      { body: { monitors: [monitor], next_cursor: "same" } },
      { body: { monitors: [], next_cursor: "same" } }
    );

    await web.monitor.list();

    expect(calls).toHaveLength(2);
  });

  it("deletes a monitor by cancelling it", async () => {
    const { web, calls } = connect({
      body: { ...monitor, status: "cancelled" },
    });

    await expect(web.monitor.delete("monitor_1")).resolves.toBeUndefined();
    expect(calls[0]).toMatchObject({ method: "POST" });
    expect(nth(calls, 0).url.pathname).toBe("/v1/monitors/monitor_1/cancel");
  });

  it("lists events of every kind and the next cursor", async () => {
    const { web, calls } = connect({
      body: {
        events: [
          {
            event_date: "2026-11-01",
            event_group_id: "grp_1",
            event_id: "ev_1",
            event_type: "event_stream",
            output: {
              basis: [
                {
                  citations: [{ title: "Portmore", url }],
                  field: "output",
                  reasoning: "New listing",
                },
              ],
              content: "Portmore now comes in sage.",
              type: "text",
            },
          },
          {
            event_date: "2026-10-30",
            event_group_id: "grp_2",
            event_id: "ev_2",
            event_type: "event_stream",
            output: { basis: [], content: { color: "sage" }, type: "json" },
          },
          {
            changed_output: {
              basis: [],
              content: { price: "12" },
              type: "json",
            },
            event_date: "2026-10-29",
            event_group_id: "grp_3",
            event_id: "ev_3",
            event_type: "snapshot",
            previous_output: {
              basis: [],
              content: { price: "10" },
              type: "json",
            },
          },
          { event_type: "completion", timestamp: "2026-10-28T09:00:00Z" },
          {
            error_message: "quota exceeded",
            event_type: "error",
            timestamp: "2026-10-27T09:00:00Z",
          },
        ],
        next_cursor: "cursor_2",
      },
    });

    const events = await web.monitor.events("monitor_1", {
      cursor: "cursor_1",
      eventGroupId: "grp_1",
      includeCompletions: true,
      limit: 20,
    });

    expect(nth(calls, 0).url.pathname).toBe("/v1/monitors/monitor_1/events");
    expect(Object.fromEntries(nth(calls, 0).url.searchParams)).toStrictEqual({
      cursor: "cursor_1",
      event_group_id: "grp_1",
      include_completions: "true",
      limit: "20",
    });
    expect(events.next).toBe("cursor_2");
    expect(events.events.map(({ raw: _raw, ...event }) => event)).toStrictEqual(
      [
        {
          at: "2026-11-01",
          citations: [{ title: "Portmore", url }],
          id: "ev_1",
          summary: "Portmore now comes in sage.",
        },
        { at: "2026-10-30", id: "ev_2", output: { color: "sage" } },
        { at: "2026-10-29", id: "ev_3", output: { price: "12" } },
        {
          at: "2026-10-28T09:00:00Z",
          summary: "Run finished with no material change.",
        },
        { at: "2026-10-27T09:00:00Z", summary: "quota exceeded" },
      ]
    );
  });
});
