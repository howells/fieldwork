// Firecrawl's monitors: pages it checks on a schedule, and the checks it ran.
// ../firecrawl.ts binds this group to its client as `monitor`.

import * as z from "zod/mini";

import { invalidRequest } from "../../errors.js";
import { segment } from "../../http.js";
import type { RawClient } from "../../http.js";
import type { CallOptions, MonitorInfo } from "../../types.js";
import { callSettings } from "../../util.js";
import type { FirecrawlOperations } from "./options.js";
import { monitorBody, PAGE_SIZE } from "./request.js";
import { monitorEvents, monitorInfo } from "./response.js";
import { ChecksResponse, MonitorResponse, MonitorsResponse } from "./shapes.js";
import { provider } from "./shared.js";

/**
 * Every monitor from `offset` on, one page after another: the next page is
 * requested only once this one came back full.
 */
const listMonitors = async (
  raw: RawClient,
  call: CallOptions,
  offset: number
): Promise<MonitorInfo[]> => {
  const response = z.parse(
    MonitorsResponse,
    await raw.request("GET", "/monitor", {
      ...call,
      query: { limit: PAGE_SIZE, offset },
    })
  );

  const page = response.data;
  const monitors = page.map((entry) => monitorInfo(entry));

  if (page.length < PAGE_SIZE) {
    return monitors;
  }

  return [
    ...monitors,
    ...(await listMonitors(raw, call, offset + monitors.length)),
  ];
};

/** Firecrawl's monitor methods, calling through `raw`. */
export const firecrawlMonitor = (
  raw: RawClient
): FirecrawlOperations["monitor"] => ({
  async create(options) {
    const { call, rest: o } = callSettings(options);

    const response = z.parse(
      MonitorResponse,
      await raw.request("POST", "/monitor", {
        creates: true,
        ...call,
        body: monitorBody(o),
      })
    );

    return monitorInfo(response.data);
  },

  async delete(id, options = {}) {
    const { call } = callSettings(options);
    await raw.request("DELETE", `/monitor/${segment(id)}`, call);
  },

  async events(id, options = {}) {
    const { call, rest: o } = callSettings(options);
    const offset = Number(o.cursor ?? 0);

    if (!Number.isInteger(offset) || offset < 0) {
      throw invalidRequest(
        provider,
        `events cursor "${o.cursor}" is not valid`
      );
    }

    const response = await raw.request(
      "GET",
      `/monitor/${segment(id)}/checks`,
      { ...call, query: { limit: PAGE_SIZE, offset } }
    );

    return {
      ...monitorEvents(z.parse(ChecksResponse, response).data, offset),
      raw: response,
    };
  },

  async get(id, options = {}) {
    const { call } = callSettings(options);

    const response = z.parse(
      MonitorResponse,
      await raw.request("GET", `/monitor/${segment(id)}`, call)
    );

    return monitorInfo(response.data);
  },

  async list(options = {}) {
    const { call } = callSettings(options);

    return await listMonitors(raw, call, 0);
  },
});
