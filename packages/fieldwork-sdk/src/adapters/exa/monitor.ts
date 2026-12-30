// Exa's monitors: scheduled searches that run on their own and report each run.
// ../exa.ts binds this group to its client as `monitor`.

import * as z from "zod/mini";

import { segment } from "../../http.js";
import type { RawClient } from "../../http.js";
import type { CallOptions, MonitorInfo } from "../../types.js";
import { callSettings, compact } from "../../util.js";
import type { ExaMonitor } from "./options.js";
import { monitorEvent, monitorInfo, period } from "./parse.js";
import { MonitorEntry, MonitorsPage, RunsPage } from "./response.js";

/**
 * Every monitor, one page after another: each page is requested only once the
 * one before it names its cursor. A cursor seen before ends the listing.
 */
const listMonitors = async (
  raw: RawClient,
  call: CallOptions,
  cursor: string | undefined,
  seen: ReadonlySet<string>
): Promise<MonitorInfo[]> => {
  const page = z.parse(
    MonitorsPage,
    await raw.request("GET", "/monitors", {
      ...call,
      query: { cursor, limit: 100 },
    })
  );

  const monitors = page.data.map((entry) => monitorInfo(entry));
  const next = page.nextCursor;

  if (page.hasMore !== true || next === undefined || seen.has(next)) {
    return monitors;
  }

  return [
    ...monitors,
    ...(await listMonitors(raw, call, next, new Set([...seen, next]))),
  ];
};

/** Exa's monitor methods, calling through `raw`. */
export const exaMonitor = (raw: RawClient): ExaMonitor => ({
  async create(options) {
    const { call, rest: o } = callSettings(options);
    const every = period(o.schedule);

    const body = compact({
      metadata: o.metadata,
      name: o.name,
      outputSchema: o.outputSchema,
      search: compact({
        contents: o.content === true ? { text: true } : undefined,
        excludeDomains: o.excludeDomains,
        includeDomains: o.includeDomains,
        numResults: o.limit,
        query: o.query,
      }),
      trigger:
        every === undefined ? undefined : { period: every, type: "interval" },
      webhook: compact({ events: o.webhookEvents, url: o.webhookUrl }),
    });

    return monitorInfo(
      z.parse(
        MonitorEntry,
        await raw.request("POST", "/monitors", {
          creates: true,
          ...call,
          body,
        })
      )
    );
  },

  async delete(id, options = {}) {
    const { call } = callSettings(options);
    await raw.request("DELETE", `/monitors/${segment(id)}`, call);
  },

  async events(id, options = {}) {
    const { call, rest: o } = callSettings(options);

    const response = await raw.request("GET", `/monitors/${segment(id)}/runs`, {
      ...call,
      query: { cursor: o.cursor, limit: o.limit },
    });

    const page = z.parse(RunsPage, response);

    return compact({
      events: page.data.map((entry) => monitorEvent(entry)),
      next: page.hasMore === true ? page.nextCursor : undefined,
      raw: response,
    });
  },

  async get(id, options = {}) {
    const { call } = callSettings(options);

    return monitorInfo(
      z.parse(
        MonitorEntry,
        await raw.request("GET", `/monitors/${segment(id)}`, call)
      )
    );
  },

  async list(options = {}) {
    const { call } = callSettings(options);

    return await listMonitors(raw, call, undefined, new Set());
  },
});
