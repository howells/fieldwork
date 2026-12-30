// Parallel's monitors: queries it runs on a schedule, and the events each run
// found. ../parallel.ts binds this group to its client as `monitor`.

import * as z from "zod/mini";

import { invalidRequest } from "../../errors.js";
import { segment } from "../../http.js";
import type { RawClient } from "../../http.js";
import type { CallOptions, MonitorInfo } from "../../types.js";
import { callSettings, compact, refuseTogether } from "../../util.js";
import type {
  ParallelMonitorCreateOptions,
  ParallelOperations,
} from "./options.js";
import { frequency, jsonOutput, sourcePolicy } from "./options.js";
import { monitorEvent, monitorInfo, nonEmpty, provider } from "./parse.js";
import { EventsPage, MonitorEntry, MonitorsPage } from "./response.js";

type CreateOptions = Omit<ParallelMonitorCreateOptions, keyof CallOptions>;

/** Refuses a monitor Parallel cannot run, before anything is sent. */
const checkMonitor = (o: CreateOptions) => {
  // Untyped callers can pass `urls`, which the options type leaves out.
  if (
    Object.entries(o).some(
      ([name, value]) => name === "urls" && value !== undefined
    )
  ) {
    throw invalidRequest(
      provider,
      "monitors search the web for a query and cannot watch a list of URLs; restrict a query with includeDomains, which accepts domain/path prefixes"
    );
  }

  if (o.taskRunId === undefined && o.query === undefined) {
    throw invalidRequest(
      provider,
      "a parallel monitor needs a query or a taskRunId"
    );
  }

  if (o.taskRunId !== undefined) {
    for (const name of [
      "query",
      "schema",
      "includeBackfill",
      "country",
      "includeDomains",
      "excludeDomains",
      "publishedAfter",
    ] as const) {
      refuseTogether(provider, o, "taskRunId", name);
    }
  }

  if (o.webhookEvents && (o.webhookUrl === undefined || o.webhookUrl === "")) {
    throw invalidRequest(provider, "webhookEvents needs a webhookUrl");
  }
};

/** The body that creates a monitor: a query to search, or a Task run to repeat. */
const monitorBody = (o: CreateOptions) =>
  compact({
    frequency: frequency(o.schedule),
    metadata: o.metadata,
    processor: o.processor,
    settings:
      o.taskRunId === undefined
        ? compact({
            advanced_settings: nonEmpty({
              location: o.country,
              source_policy: sourcePolicy(o),
            }),
            include_backfill: o.includeBackfill,
            output_schema: o.schema ? jsonOutput(o.schema) : undefined,
            query: o.query,
          })
        : { task_run_id: o.taskRunId },
    type: o.taskRunId === undefined ? "event_stream" : "snapshot",
    webhook:
      o.webhookUrl === undefined || o.webhookUrl === ""
        ? undefined
        : compact({
            event_types: o.webhookEvents,
            url: o.webhookUrl,
          }),
  });

/**
 * Every monitor from `cursor` on, one page after another: the next page is
 * requested only once this one names its cursor. A cursor seen before would
 * page forever, so it ends the listing.
 */
const listMonitors = async (
  raw: RawClient,
  call: CallOptions,
  cursor: string | undefined,
  seen: ReadonlySet<string>
): Promise<MonitorInfo[]> => {
  const page = z.parse(
    MonitorsPage,
    await raw.request("GET", "/v1/monitors", {
      ...call,
      query: { cursor, limit: 100 },
    })
  );

  const monitors = page.monitors.map((entry) => monitorInfo(entry));
  const next = page.next_cursor;

  if (next === undefined || seen.has(next)) {
    return monitors;
  }

  return [
    ...monitors,
    ...(await listMonitors(raw, call, next, new Set([...seen, next]))),
  ];
};

/** Parallel's monitor methods, calling through `raw`. */
export const parallelMonitor = (
  raw: RawClient
): ParallelOperations["monitor"] => ({
  async create(options) {
    const { call, rest: o } = callSettings(options);
    checkMonitor(o);

    const response = await raw.request("POST", "/v1/monitors", {
      creates: true,
      ...call,
      body: monitorBody(o),
    });

    return monitorInfo(z.parse(MonitorEntry, response));
  },

  async delete(id, options) {
    await raw.request("POST", `/v1/monitors/${segment(id)}/cancel`, options);
  },

  async events(id, options = {}) {
    const { call, rest: o } = callSettings(options);

    const response = await raw.request(
      "GET",
      `/v1/monitors/${segment(id)}/events`,
      {
        ...call,
        query: {
          cursor: o.cursor,
          event_group_id: o.eventGroupId,
          include_completions: o.includeCompletions,
          limit: o.limit,
        },
      }
    );

    const page = z.parse(EventsPage, response);

    return compact({
      events: page.events.map((entry) => monitorEvent(entry)),
      next: page.next_cursor,
      raw: response,
    });
  },

  async get(id, options) {
    return monitorInfo(
      z.parse(
        MonitorEntry,
        await raw.request("GET", `/v1/monitors/${segment(id)}`, options)
      )
    );
  },

  async list(options = {}) {
    const { call } = callSettings(options);

    return await listMonitors(raw, call, undefined, new Set());
  },
});
