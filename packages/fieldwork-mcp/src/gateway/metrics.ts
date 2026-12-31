// Summarise a call while its arguments and model-facing result are still in
// memory. Only counts, flags and keyed fingerprints leave this module.
import { createHmac } from "node:crypto";

import type { ToolArguments, ToolOutput } from "@howells/fieldwork-sdk/tools";
import * as z from "zod/mini";

// These tools have flat options (scalars and lists of scalars). Other calls,
// including uploads, schemas, scripts and long-running jobs, get no fingerprint
// derived from their arguments.
const comparable = new Set([
  "read_page",
  "read_pages",
  "search_images",
  "search_web",
]);

const Page = z.object({
  excerpts: z.optional(z.array(z.string())),
  markdown: z.optional(z.string()),
  rawHtml: z.optional(z.string()),
  statusCode: z.optional(z.number()),
});

const Link = z.object({ url: z.string() });

const Cuts = z.array(
  z.object({ length: z.number(), path: z.string(), shown: z.number() })
);

const Meta = z.object({ warnings: z.optional(z.array(z.string())) });

// Bound the work per call, even for an invalid 2 MiB request full of tiny strings.
const maxLinks = 100;

// The inline cut note is never evidence. Use only the prefix the tool kept,
// so a real page containing note-like text still counts. Paths stay in memory.
const emptyPageCounts = (
  pages: z.infer<typeof Page>[],
  cuts: z.infer<typeof Cuts>,
  single: boolean
) => {
  const shown = new Map(cuts.map((cut) => [cut.path, cut.shown]));
  let emptyPages = 0;
  let emptyPagesAfterCut = 0;

  for (const [index, page] of pages.entries()) {
    const prefix = single ? "" : `pages[${index}].`;
    let cut = false;

    const visible = (text: string, field: string) => {
      const length = shown.get(prefix + field);
      cut ||= length !== undefined;

      return text.slice(0, length).trim() !== "";
    };

    if (
      !visible(page.markdown ?? "", "markdown") &&
      !visible(page.rawHtml ?? "", "rawHtml") &&
      !(page.excerpts ?? []).some((text, i) => visible(text, `excerpts[${i}]`))
    ) {
      emptyPages += 1;

      if (cut) {
        emptyPagesAfterCut += 1;
      }
    }
  }

  return { emptyPages, emptyPagesAfterCut };
};

// A batch can include unreadable pages even when the call completed.
const resultCounts = (tool: string, result: ToolOutput | undefined) => {
  if (result === undefined) {
    return;
  }

  const cuts = z.parse(Cuts, result.truncated ?? []);

  const pages =
    tool === "read_page"
      ? [z.parse(Page, result)]
      : z.parse(z.optional(z.array(Page)), result.pages);

  return {
    badStatusPages: pages?.filter((page) => (page.statusCode ?? 0) >= 400)
      .length,
    cutFields: cuts.length,
    ...(pages && emptyPageCounts(pages, cuts, tool === "read_page")),
    failedPages: Array.isArray(result.failed)
      ? result.failed.length
      : undefined,
    omittedCharacters: cuts.reduce(
      (count, cut) => count + cut.length - cut.shown,
      0
    ),
    partial: result.status === "partial",
    returnedPages: pages?.length,
    returnedResults: Array.isArray(result.results)
      ? result.results.length
      : undefined,
    warnings: z.parse(Meta, result.meta ?? {}).warnings?.length,
  };
};

/** Exact values only. Changing the key separates all future matches. */
export const callMetrics = (
  key: string,
  tool: string,
  provider: string | undefined,
  args: ToolArguments,
  result: ToolOutput | undefined
) => {
  if (key.length < 32) {
    throw new Error("The gateway metrics key must have at least 32 characters");
  }

  const id = (kind: string, value: string) =>
    createHmac("sha256", key)
      .update(kind)
      .update("\0")
      .update(value)
      .digest("base64url");

  const { maxCharacters, ...options } = args;
  const query = z.safeParse(z.string(), args.query ?? args.question).data;
  const source = z.safeParse(z.string(), args.url ?? args.imageUrl).data;

  const urls: readonly unknown[] = Array.isArray(args.urls)
    ? args.urls
    : [source].filter((value) => value !== undefined);

  const resumed = args.resume !== undefined;

  // Only validated, successful calls can be candidates for a repeat. The
  // client timeout and character budget do not affect provider retrieval.
  const match =
    result !== undefined && comparable.has(tool) && !resumed
      ? id(
          "request",
          JSON.stringify([
            tool,
            provider,
            Object.keys(options)
              .toSorted()
              .map((name) => [name, options[name]]),
          ])
        )
      : undefined;

  return {
    content: z.safeParse(z.boolean(), args.content).data,
    limit: z.safeParse(z.number(), args.limit).data,
    maxAge: z.safeParse(z.number(), args.maxAge).data,
    maxCharacters: z.safeParse(z.number(), maxCharacters).data,
    queryId: query === undefined ? undefined : id("query", query),
    requestFingerprint: match,
    requestedUrls: urls.length,
    resultUrlIds:
      tool === "search_web" && result !== undefined
        ? z
            .parse(z.array(Link), result.results)
            .slice(0, maxLinks)
            .map((item) => id("url", item.url))
        : undefined,
    resumed,
    urlIds: urls.slice(0, maxLinks).flatMap((value) => {
      const url = z.safeParse(z.string(), value).data;

      return url !== undefined && /^https?:\/\//iu.test(url)
        ? [id("url", url)]
        : [];
    }),
    ...resultCounts(tool, result),
  };
};
