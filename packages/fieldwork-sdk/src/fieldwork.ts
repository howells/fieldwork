// The client. `fieldwork` puts an adapter's operations onto one object, so a
// capability the provider has is a method and one it lacks is typed away and
// refuses at run time. Adapters are in adapter.ts; `router` composes several.

import type { Adapter, AnyAdapter, Operations } from "./adapter.js";
import { FieldworkError } from "./errors.js";
import { CAPABILITIES, GROUP_CAPABILITIES } from "./types.js";
import type { Capability } from "./types.js";

/** What `fieldwork` takes. */
export interface FieldworkOptions<A extends AnyAdapter> {
  /** The provider to call, such as `exa()`, or a `router` over several. */
  adapter: A;
}

interface FieldworkBase<A extends AnyAdapter> {
  /** The adapter's name, such as "firecrawl" or "router". */
  readonly provider: A["name"];
  /** Which capabilities this instance can call. */
  readonly capabilities: Readonly<Record<Capability, boolean>>;
  /** The provider's HTTP API, for anything Fieldwork does not wrap. */
  readonly raw: A["raw"];
  /** Whether the capability can be called. Same as `capabilities[capability]`. */
  supports: (capability: Capability) => boolean;
  /** The provider that serves a capability, or undefined when none does. */
  providerFor: (capability: Capability) => string | undefined;
}

/**
 * A Fieldwork instance has exactly the methods its adapter's provider offers.
 * `fieldwork({ adapter: tavily() }).act(...)` does not compile, because
 * Tavily has no browser.
 */
export type Fieldwork<A extends AnyAdapter> = FieldworkBase<A> &
  Readonly<A["operations"]>;

/** What a call to a capability the provider lacks throws. */
type Refusal = () => Promise<never>;

/** What a capability the provider lacks does when called: throws `Unsupported`, for every method of a group too. */
const unsupported = (
  provider: string,
  capability: Capability
): Refusal | Readonly<Record<string, Refusal>> => {
  const refuse = async () => {
    throw new FieldworkError(
      "Unsupported",
      `${provider} does not offer ${capability}`,
      { provider }
    );
  };

  if (!GROUP_CAPABILITIES.includes(capability)) {
    return refuse;
  }

  // Every method of a group the provider lacks refuses the same way. `then`
  // and symbol keys are absent, so awaiting or inspecting the group is inert.
  const group: Readonly<Record<string, Refusal>> = {};

  return new Proxy(group, {
    get: (_target, key) =>
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- a property key is a string or a symbol; only a string names a method
      typeof key === "symbol" || key === "then" ? undefined : refuse,
  });
};

/**
 * The client: `fieldwork({ adapter })` has exactly the methods its adapter
 * offers, each the adapter's own operation, so it can be called detached.
 *
 * Untyped callers and dynamic dispatch reach every capability name: one the
 * provider lacks throws `Unsupported` rather than falling back to another
 * provider. Check `supports` or `capabilities` before calling dynamically.
 */
export const fieldwork = <A extends Adapter<string, Operations, unknown>>(
  options: FieldworkOptions<A>
): Fieldwork<A> => {
  const { adapter } = options;
  const providers = adapter.providers ?? {};

  const has = (capability: Capability) =>
    adapter.operations[capability] !== undefined;

  // Listing every capability makes the compiler refuse a new one left out.
  const capabilities = Object.freeze({
    act: has("act"),
    answer: has("answer"),
    browser: has("browser"),
    crawl: has("crawl"),
    decide: has("decide"),
    discover: has("discover"),
    download: has("download"),
    extract: has("extract"),
    images: has("images"),
    map: has("map"),
    monitor: has("monitor"),
    parse: has("parse"),
    product: has("product"),
    read: has("read"),
    readMany: has("readMany"),
    research: has("research"),
    reverseImage: has("reverseImage"),
    search: has("search"),
    usage: has("usage"),
  });

  const refusals = Object.fromEntries(
    CAPABILITIES.filter((capability) => !capabilities[capability]).map(
      (capability) => [capability, unsupported(adapter.name, capability)]
    )
  );

  const base: FieldworkBase<A> = {
    capabilities,
    provider: adapter.name,
    providerFor: (capability) =>
      capabilities[capability]
        ? (providers[capability] ?? adapter.name)
        : undefined,
    raw: adapter.raw,
    supports: (capability) => capabilities[capability],
  };

  const operations: A["operations"] = adapter.operations;

  return { ...refusals, ...operations, ...base };
};
