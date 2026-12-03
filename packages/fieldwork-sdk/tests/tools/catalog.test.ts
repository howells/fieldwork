import { describe, expect, it } from "vitest";
import * as z from "zod/mini";

import { toolCatalog } from "../../src/tools.js";
import { fakeFetch } from "../helpers.js";
import { webFor } from "./support.js";

const Branches = z.object({
  oneOf: z.array(
    z.object({
      properties: z.record(z.string(), z.json()),
      required: z.optional(z.array(z.string())),
    })
  ),
  properties: z.object({
    provider: z.object({ enum: z.array(z.string()) }),
  }),
});

describe("multi-provider tool catalog", () => {
  it("describes search_web with query-style guidance for configured providers only and keeps single-provider tools plain", () => {
    const catalog = toolCatalog(
      [webFor("exa", fakeFetch().fetch), webFor("brave", fakeFetch().fetch)],
      { defaults: { search: "exa" } }
    );
    const search = catalog.tools.find((tool) => tool.name === "search_web");
    const read = catalog.tools.find((tool) => tool.name === "read_page");

    expect(search).toMatchObject({
      defaultProvider: "exa",
      providers: ["exa", "brave"],
    });
    expect(search?.description).toContain("Choose provider by query style:");
    expect(search?.description).toContain("exa for neural/semantic");
    expect(search?.description).toContain("brave for lexical/keyword");
    expect(read?.inputSchema).not.toHaveProperty("oneOf");
  });

  it("keeps provider-specific passage budget options in their own schema branches", () => {
    const catalog = toolCatalog(
      [webFor("exa", fakeFetch().fetch), webFor("brave", fakeFetch().fetch)],
      { defaults: { search: "exa" } }
    );
    const search = catalog.tools.find((tool) => tool.name === "search_web");
    const parsed = z.parse(Branches, search?.inputSchema);
    const exaBranch = parsed.oneOf.find(
      (branch) =>
        z.safeParse(
          z.object({ const: z.literal("exa") }),
          branch.properties.provider
        ).success
    );
    const braveBranch = parsed.oneOf.find(
      (branch) =>
        z.safeParse(
          z.object({ const: z.literal("brave") }),
          branch.properties.provider
        ).success
    );

    expect(parsed.properties.provider.enum).toStrictEqual(["exa", "brave"]);
    expect(parsed.oneOf).toHaveLength(3);
    expect(exaBranch?.properties).toHaveProperty("maxCharsPerResult");
    expect(braveBranch?.properties).toHaveProperty("maxTokens");
    expect(braveBranch?.properties).toHaveProperty("maxTokensPerResult");
  });

  it("routes calls to the default provider or an explicit provider override", async () => {
    const exa = fakeFetch({
      body: {
        results: [
          { highlights: ["semantic"], title: "Exa", url: "https://e.test" },
        ],
      },
    });
    const brave = fakeFetch({
      body: {
        grounding: {
          generic: [
            { snippets: ["lexical"], title: "Brave", url: "https://b.test" },
          ],
        },
        sources: {},
      },
    });
    const catalog = toolCatalog(
      [webFor("exa", exa.fetch), webFor("brave", brave.fetch)],
      { defaults: { search: "exa" } }
    );
    const search = catalog.tools.find((tool) => tool.name === "search_web");

    await expect(
      search?.execute({ maxCharsPerResult: 600, query: "architectural slate" })
    ).resolves.toMatchObject({ results: [{ url: "https://e.test" }] });
    await expect(
      search?.execute({
        content: true,
        maxTokens: 2048,
        maxTokensPerResult: 1024,
        provider: "brave",
        query: '"ANSI A326.3" site:tcnatile.com',
      })
    ).resolves.toMatchObject({ results: [{ url: "https://b.test" }] });
    expect(exa.calls).toHaveLength(1);
    expect(brave.calls[0]?.url.pathname).toBe("/res/v1/llm/context");
  });

  it("refuses another provider's option or an unconfigured provider before sending", async () => {
    const exa = fakeFetch();
    const brave = fakeFetch();
    const catalog = toolCatalog(
      [webFor("exa", exa.fetch), webFor("brave", brave.fetch)],
      { defaults: { search: "exa" } }
    );
    const search = catalog.tools.find((tool) => tool.name === "search_web");

    await expect(
      search?.execute({
        maxCharsPerResult: 500,
        provider: "brave",
        query: "tile",
      })
    ).rejects.toMatchObject({ code: "InvalidRequest", provider: "brave" });
    await expect(
      search?.execute({ provider: "serpapi", query: "tile" })
    ).rejects.toMatchObject({ code: "Unsupported", provider: "serpapi" });
    await expect(
      search?.execute({ provider: 123, query: "tile" })
    ).rejects.toMatchObject({ code: "InvalidRequest" });
    expect([...exa.calls, ...brave.calls]).toHaveLength(0);
  });

  it("never substitutes another provider when the configured default is absent", async () => {
    const exa = fakeFetch();
    const catalog = toolCatalog([webFor("exa", exa.fetch)], {
      defaults: { read: "firecrawl" },
    });
    const read = catalog.tools.find((tool) => tool.name === "read_page");
    expect(read?.defaultProvider).toBeUndefined();
    await expect(
      read?.execute({ url: "https://a.test/p" })
    ).rejects.toMatchObject({ code: "Unsupported" });
    expect(exa.calls).toHaveLength(0);
  });

  it("throws when two clients serve the same tool through the same provider", () => {
    expect(() =>
      toolCatalog([
        webFor("exa", fakeFetch().fetch),
        webFor("exa", fakeFetch().fetch),
      ])
    ).toThrow(/Duplicate provider exa/u);
  });
});
