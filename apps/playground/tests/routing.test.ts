import { describe, expect, it } from "vitest";

import type { ProviderId, ProviderInfo } from "@/lib/providers";
import { routesFor, usablePreferences } from "@/lib/routing";
import {
  isReadProvider,
  providerCatalogue,
  readerFor,
} from "@/server/providers";

const providers: ProviderInfo[] = providerCatalogue();

const keyed = (...ids: ProviderId[]) => new Set<ProviderId>(ids);

describe(routesFor, () => {
  it("routes each capability to the first keyed provider that has it", () => {
    const routes = routesFor(
      providers,
      keyed("exa", "firecrawl", "tavily", "brave")
    );

    expect(routes.search).toBe("brave");
    expect(routes.read).toBe("firecrawl");
    expect(routes.answer).toBe("exa");
    expect(routes.research).toBe("tavily");
  });

  it("leaves out a capability no keyed provider offers, rather than falling back", () => {
    const routes = routesFor(
      providers,
      keyed("exa", "firecrawl", "tavily", "brave")
    );

    expect(routes.discover).toBeUndefined();
    expect(routes.decide).toBeUndefined();
  });

  it("honours a pick, and refuses one the provider can't serve", () => {
    expect(
      routesFor(providers, keyed("exa", "firecrawl"), { read: "exa" }).read
    ).toBe("exa");
    expect(() =>
      routesFor(providers, keyed("brave"), { read: "brave" })
    ).toThrow("brave can't serve read");
  });

  it("offers Kitesurf for reads and scripts without changing existing routing", () => {
    const provider = providers.find((entry) => entry.id === "kitesurf");

    expect(provider?.capabilities).toMatchObject({
      act: true,
      browser: false,
      read: true,
      search: false,
    });
    expect(isReadProvider("kitesurf")).toBe(true);
    expect(
      readerFor("kitesurf", "0123456789abcdef0123456789abcdef:test")
    ).toStrictEqual(expect.any(Function));
    expect(routesFor(providers, keyed("kitesurf")).read).toBe("kitesurf");
    expect(routesFor(providers, keyed("firecrawl", "kitesurf")).read).toBe(
      "firecrawl"
    );
  });

  it("offers Zyte for products only, after Firecrawl", () => {
    const capabilities = providers.find(
      (entry) => entry.id === "zyte"
    )?.capabilities;

    expect(
      Object.entries(capabilities ?? {}).flatMap(([name, has]) =>
        has ? [name] : []
      )
    ).toStrictEqual(["product"]);
    expect(routesFor(providers, keyed("zyte"))).toStrictEqual({
      product: "zyte",
    });
    expect(routesFor(providers, keyed("zyte", "firecrawl")).product).toBe(
      "firecrawl"
    );
  });

  it("drops a stored pick whose key has gone", () => {
    expect(
      usablePreferences(providers, keyed("firecrawl"), { read: "exa" })
    ).toStrictEqual({});
    expect(
      usablePreferences(providers, keyed("exa"), { read: "exa" })
    ).toStrictEqual({ read: "exa" });
  });
});
