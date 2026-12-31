// Cloudflare Browser Run's stateless Kitesurf engine. Each read or script
// runs in a fresh browser. There is no session to keep open or close.
import * as z from "zod/mini";

import { defineAdapter } from "../adapter.js";
import { FieldworkError, invalidRequest } from "../errors.js";
import { createRawClient, requireKey } from "../http.js";
import type { RawClient } from "../http.js";
import { isText } from "../json.js";
import type { JsonObject } from "../json.js";
import {
  anything,
  arrayOf,
  looseObject,
  nonEmptyString,
  optionalAnyString,
  optionalBoolean,
  optionalNumber,
  optionalString,
  warnings,
} from "../parse.js";
import type { ActResult, CallOptions, Page } from "../types.js";
import {
  callSettings,
  checkReadUrl,
  compact,
  meta,
  presentPage,
} from "../util.js";

const provider = "kitesurf";
const MAX_SCRIPT_MS = 120_000;

/** Settings for `kitesurf()`. */
export interface KitesurfConfig {
  /** Cloudflare account ID and Browser Run API token as `accountId:token`. Defaults to KITESURF_API_KEY. */
  apiKey?: string;
  /** Override the account's Browser Run API root, including the account path. */
  baseUrl?: string;
  /** Defaults to the global `fetch`. */
  fetch?: typeof fetch;
  /** Repeats of a request that can succeed on repeat. Defaults to 2. */
  retries?: number;
}

/** Options for a page loaded with JavaScript in a fresh Kitesurf browser. */
export interface KitesurfReadOptions extends CallOptions {
  /** The main content as Markdown by default, or the full rendered HTML in `Page.rawHtml`. */
  format?: "markdown" | "raw";
  /** Ask for the links in the same snapshot as the page. */
  links?: boolean;
  /** Wait for this CSS selector to appear before reading the page. */
  waitForSelector?: string;
}

export interface KitesurfOperations {
  read: (url: string, options?: KitesurfReadOptions) => Promise<Page>;
  /**
   * A JavaScript function expression, `async ({ send }) => { ... }`, using
   * page-scoped CDP commands. Return a JSON value. No session survives the call.
   */
  act: (code: string, options?: CallOptions) => Promise<ActResult>;
}

const Reply = looseObject({
  errors: warnings,
  messages: warnings,
  meta: looseObject({
    console: arrayOf(
      looseObject({ args: arrayOf(anything), level: optionalString })
    ),
    consoleTruncated: optionalBoolean,
    finalUrl: optionalString,
    status: optionalNumber,
    title: optionalString,
  }),
  result: anything,
  success: optionalBoolean,
});

// The script endpoint reports a JavaScript exception as HTTP 422 with
// code 2000. Other 4xx failures still belong to the HTTP client.
const ScriptFailure = z.looseObject({
  errors: z
    .array(z.looseObject({ code: z.literal(2000), message: nonEmptyString }))
    .check(z.minLength(1)),
  success: z.literal(false),
});

const Snapshot = looseObject({
  content: optionalAnyString,
  links: arrayOf(nonEmptyString),
});

/** The API reports the request ID and browser time only in HTTP headers. */
const run = async (
  raw: RawClient,
  path: "/content" | "/snapshot" | "/script",
  body: JsonObject,
  call: CallOptions
) => {
  let requestId: string | undefined;
  let browserMs: number | undefined;

  let response: unknown;
  let scriptError: string | undefined;

  try {
    response = await raw.request("POST", path, {
      ...call,
      body,
      // A script may have changed the target site before the connection failed.
      creates: path === "/script",
      onResponseHeaders(headers) {
        requestId = headers.get("cf-ray") ?? undefined;
        const elapsed = headers.get("x-browser-ms-used");
        browserMs =
          elapsed !== null && /^\d+$/u.test(elapsed)
            ? Number(elapsed)
            : undefined;
      },
      query: { browser: provider },
    });
  } catch (error) {
    if (
      path !== "/script" ||
      !(error instanceof FieldworkError) ||
      error.status !== 422
    ) {
      throw error;
    }

    const script = z.safeParse(ScriptFailure, error.cause);

    if (!script.success) {
      throw error;
    }

    response = error.cause;
    scriptError = script.data.errors.map((entry) => entry.message).join(", ");
  }

  const reply = z.parse(Reply, response);

  if (
    scriptError === undefined &&
    (reply.success !== true || reply.result === undefined)
  ) {
    throw new FieldworkError(
      "ProviderError",
      `kitesurf ${path}: ${reply.errors.join(", ") || "missing successful result"}`,
      { cause: response, provider }
    );
  }

  const notices = reply.messages;

  if (reply.meta.consoleTruncated === true) {
    notices.push("Kitesurf truncated the script's console output.");
  }

  return {
    details: reply.meta,
    error: scriptError,
    meta: meta({
      requestId,
      units: { browser_ms: browserMs },
      warnings: notices,
    }),
    raw: response,
    result: scriptError === undefined ? reply.result : undefined,
  };
};

const readPage = async (
  raw: RawClient,
  url: string,
  options: KitesurfReadOptions = {}
): Promise<Page> => {
  checkReadUrl(provider, url);

  const {
    call,
    rest: { format = "markdown", links = false, waitForSelector },
  } = callSettings(options);

  if (format !== "markdown" && format !== "raw") {
    throw invalidRequest(provider, "format must be markdown or raw");
  }

  if (waitForSelector?.trim() === "") {
    throw invalidRequest(provider, "waitForSelector must be a CSS selector");
  }

  // /snapshot requires two distinct formats. A single format has its own
  // endpoint and returns a string instead of an object.
  const response = await run(
    raw,
    links ? "/snapshot" : "/content",
    compact({
      formats: links ? ["content", "links"] : undefined,
      url,
      waitForSelector:
        waitForSelector === undefined
          ? undefined
          : { selector: waitForSelector },
    }),
    call
  );

  const snapshot = links ? z.parse(Snapshot, response.result) : undefined;
  const value = snapshot === undefined ? response.result : snapshot.content;
  const { finalUrl, status } = response.details;
  const title = response.details.title?.trim();

  const page = presentPage(
    provider,
    compact({
      links: snapshot?.links,
      meta: response.meta,
      raw: response.raw,
      statusCode: status,
      title: title === "" ? undefined : title,
      url: finalUrl ?? url,
    })
  );

  if (!isText(value)) {
    throw new FieldworkError(
      "ProviderError",
      `kitesurf returned no HTML for ${url}`,
      {
        cause: response.raw,
        provider,
      }
    );
  }

  if (format === "raw") {
    return { ...page, rawHtml: value };
  }

  const { renderedMarkdown } = await import("../markdown.js");

  const markdown = renderedMarkdown(value, {
    mainContent: true,
    meta: page.meta,
    provider,
    url: page.url,
  });

  return { ...page, markdown };
};

const runScript = async (
  raw: RawClient,
  code: string,
  options: CallOptions = {}
): Promise<ActResult> => {
  if (code.trim() === "") {
    throw invalidRequest(provider, "requires a JavaScript function expression");
  }

  const { call } = callSettings(options);

  const timeout =
    call.timeout === undefined
      ? undefined
      : Math.min(MAX_SCRIPT_MS, call.timeout);

  const response = await run(raw, "/script", compact({ code, timeout }), call);
  const stdout: string[] = [];
  const stderr: string[] = [];

  for (const { level, args } of response.details.console) {
    const stream = level === "error" || level === "warn" ? stderr : stdout;
    stream.push(
      args.map((arg) => (isText(arg) ? arg : JSON.stringify(arg))).join(" ")
    );
  }

  return compact({
    error: response.error,
    meta: response.meta,
    raw: response.raw,
    result: response.result,
    stderr: stderr.join("\n"),
    stdout: stdout.join("\n"),
  });
};

/**
 * Cloudflare Browser Run with `browser=kitesurf`. The account ID belongs in
 * the API path and only the token is sent in the Authorization header.
 */
export const kitesurf = (config: KitesurfConfig = {}) => {
  const key = requireKey(provider, config.apiKey, "KITESURF_API_KEY");

  const credentials = /^(?<account>[a-f\d]{32}):(?<token>[^\s:]+)$/iu.exec(
    key
  )?.groups;

  if (!credentials) {
    throw new FieldworkError(
      "Unauthorized",
      "kitesurf needs KITESURF_API_KEY as accountId:token",
      { provider }
    );
  }

  const raw = createRawClient({
    baseUrl:
      config.baseUrl ??
      `https://api.cloudflare.com/client/v4/accounts/${credentials.account}/browser-run`,
    fetch: config.fetch,
    headers: { Authorization: `Bearer ${credentials.token}` },
    provider,
    retries: config.retries,
  });

  const operations: KitesurfOperations = {
    act: async (code, options) => await runScript(raw, code, options),
    read: async (url, options) => await readPage(raw, url, options),
  };

  return defineAdapter({ name: provider, operations, raw });
};
