import * as z from "zod/mini";

import type { AnyAdapter } from "../adapter.js";
import type { Fieldwork } from "../fieldwork.js";
import { bestImages, RENDERERS } from "../image/best.js";
import type { ImageRouter } from "../image/best.js";
import { jsonValue } from "../json.js";
import type { ProviderName } from "../tool-specs/types.js";
import type { Operation } from "./dispatch.js";

// The operation behind `find_images`: `bestImages` over the instance, which
// reads the page's HTML through `read` and renders it through `act`.

/** Providers whose `read` returns a page's HTML, with `format: "raw"`. */
const HTML_READERS: readonly ProviderName[] = ["browserbase", "kernel"];

const Arguments = z.tuple([
  z.string(),
  z.object({
    limit: z.optional(z.number()),
    render: z.optional(z.enum(["auto", "never", "always"])),
    retries: z.optional(z.number()),
    signal: z.optional(z.instanceof(AbortSignal)),
    timeout: z.optional(z.number()),
  }),
]);

const isOneOf = (names: readonly string[], name: string | undefined) =>
  names.some((candidate) => candidate === name);

// The adapters' own types guarantee `read` and `act` take what `ImageRouter`
// needs for the providers listed above, so the provider names are the proof.
const isImageRouter = (
  web: Fieldwork<AnyAdapter>
): web is Fieldwork<AnyAdapter> & ImageRouter =>
  isOneOf(HTML_READERS, web.providerFor("read")) &&
  isOneOf(RENDERERS, web.providerFor("act"));

/**
 * `bestImages` as a tool operation, or undefined unless the instance reads
 * HTML with a provider in `HTML_READERS` and acts with one in `RENDERERS`.
 * The tool's input is already checked. The call's `signal` and `retries` go
 * through, and its `timeout` stops the read and the render as one deadline.
 */
export const findImages = (
  web: Fieldwork<AnyAdapter>
): Operation | undefined => {
  if (!isImageRouter(web)) {
    return undefined;
  }
  const router: ImageRouter = web;
  return async (...args) => {
    const [url, { timeout, signal, ...options }] = z.parse(Arguments, args);
    // `timeout` is a deadline across the read and the render, so it joins the signal.
    const signals = [
      signal,
      timeout === undefined ? undefined : AbortSignal.timeout(timeout),
    ].filter((item) => item !== undefined);
    const { renderError, ...found } = await bestImages(router, url, {
      ...options,
      signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0],
    });
    return z.parse(jsonValue, {
      ...found,
      ...(renderError && {
        renderError: { code: renderError.code, message: renderError.message },
      }),
    });
  };
};
