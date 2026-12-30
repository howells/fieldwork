// Composes adapters into one: each capability is served by the adapter it is
// routed to. The result is an adapter like any other, so `Fieldwork` and the
// agent tools take it unchanged.

import { defineAdapter } from "./adapter.js";
import type { Adapter, AnyAdapter, Operations } from "./adapter.js";
import { FieldworkError } from "./errors.js";
import { CAPABILITIES } from "./types.js";
import type { Capability } from "./types.js";

/** Which adapter serves each capability, for `router`. */
export type Routes = Partial<Record<Capability, AnyAdapter>>;

/** Each route must name an adapter whose provider offers that capability. */
type ValidRoutes<R extends Routes> = {
  [C in keyof R]: C extends Capability
    ? R[C] extends AnyAdapter
      ? C extends keyof R[C]["operations"]
        ? R[C]
        : `${R[C]["name"]} does not offer ${C}`
      : `this adapter does not offer ${C}`
    : never;
};

type RouterOperations<R extends Routes> = {
  [C in keyof R & Capability]: R[C] extends {
    operations: Record<C, infer Op extends NonNullable<Operations[C]>>;
  }
    ? Op
    : never;
};

type RouterRaw<R extends Routes> = {
  [
    C in keyof R & Capability as R[C] extends AnyAdapter ? R[C]["name"] : never
  ]: R[C] extends AnyAdapter ? R[C]["raw"] : never;
};

/**
 * Takes each route's operation and records which provider serves it, so
 * `Fieldwork.providerFor` can say. `raw` is keyed by provider name, so every
 * route to one provider must use the same adapter instance.
 *
 * Throws `Unsupported` for a route to an adapter that lacks the capability,
 * and `InvalidRequest` for a route key that is not a capability or two
 * instances of one provider.
 */
const build = (
  routes: Readonly<
    Record<string, Adapter<string, Operations, unknown> | undefined>
  >
) => {
  const operations: Operations = {};
  const providers: Partial<Record<Capability, string>> = {};
  const instances = new Map<string, Adapter<string, Operations, unknown>>();

  for (const [name, adapter] of Object.entries(routes)) {
    const capability = CAPABILITIES.find((known) => known === name);

    if (capability === undefined) {
      throw new FieldworkError(
        "InvalidRequest",
        `${name} is not a capability; routes take ${CAPABILITIES.join(", ")}`
      );
    }

    if (adapter === undefined) {
      continue;
    }

    const operation = adapter.operations[capability];

    if (operation === undefined) {
      throw new FieldworkError(
        "Unsupported",
        `${adapter.name} does not offer ${capability}`,
        {
          provider: adapter.name,
        }
      );
    }

    operations[capability] = operation;
    providers[capability] = adapter.name;
    const earlier = instances.get(adapter.name);

    if (earlier !== undefined && earlier !== adapter) {
      throw new FieldworkError(
        "InvalidRequest",
        `routes use two ${adapter.name} adapters; route every capability to one instance`,
        { provider: adapter.name }
      );
    }

    instances.set(adapter.name, adapter);
  }

  return {
    operations,
    providers,
    raw: Object.fromEntries(
      [...instances].map(([name, adapter]): [string, unknown] => [
        name,
        adapter.raw,
      ])
    ),
  };
};

/** Whether `operations` holds an operation for every capability `routes` names, as `build` makes it. */
const isRouterOperations = <R extends Routes, Built extends Operations>(
  operations: Built,
  routes: R
): operations is Built & RouterOperations<R> =>
  Object.keys(routes).every((capability) =>
    Object.hasOwn(operations, capability)
  );

/** Whether `raw` holds the raw client of every adapter `routes` names, keyed by its name, as `build` makes it. */
const isRouterRaw = <R extends Routes, Built extends object>(
  raw: Built,
  routes: R
): raw is Built & RouterRaw<R> =>
  Object.values(routes).every(
    (adapter) => adapter === undefined || Object.hasOwn(raw, adapter.name)
  );

/**
 * One adapter per capability: `router({ search: parallel(), read: firecrawl() })`.
 * Each capability goes to exactly the adapter named for it; a capability with
 * no route is unsupported, and nothing falls back to another provider.
 */
export const router = <const R extends Routes>(
  routes: R & ValidRoutes<R>
): Adapter<"router", RouterOperations<R>, RouterRaw<R>> => {
  const { operations, providers, raw } = build(routes);

  if (
    !isRouterOperations<R, Operations>(operations, routes) ||
    !isRouterRaw<R, typeof raw>(raw, routes)
  ) {
    throw new TypeError(
      "router built operations or raw clients its routes do not name"
    );
  }

  return defineAdapter({ name: "router", operations, providers, raw });
};

/**
 * A router for routes known only at run time, such as from command-line
 * flags. A route to an adapter that lacks its capability throws
 * `Unsupported` here instead of failing to compile.
 */
export const runtimeRouter = (routes: Routes): AnyAdapter =>
  defineAdapter({ name: "router", ...build(routes) });
