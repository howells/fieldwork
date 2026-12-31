import { fieldwork } from "@howells/fieldwork-sdk";
import { serpapi } from "@howells/fieldwork-sdk/serpapi";
import { describe, expect, it, vi } from "vitest";
import { fromJSONSchema } from "zod";
import * as z from "zod/mini";

import { gatewayCatalog } from "../src/gateway/catalog.js";
import { gatewayFromEnvironment } from "../src/gateway/environment.js";
import { createFieldworkGateway } from "../src/gateway/http.js";
import { ACCESS_KEY, fixture, request } from "./gateway-helpers.js";

const account = "0123456789abcdef0123456789abcdef";
const token = "test-browser-run-token";

const kitesurfEnv = {
  FIELDWORK_AGENT_CODEX_API_KEY: ACCESS_KEY,
  KITESURF_API_KEY: `${account}:${token}`,
};

const Branches = z.object({
  oneOf: z.array(z.object({ properties: z.record(z.string(), z.json()) })),
});

const ProductCatalog = z.object({
  tools: z.array(
    z.object({
      defaultProvider: z.optional(z.string()),
      inputSchema: Branches,
      name: z.string(),
      providers: z.array(z.string()),
    })
  ),
});

const Described = z.object({
  paths: z.record(
    z.string(),
    z.object({
      post: z.optional(
        z.object({
          requestBody: z.object({
            content: z.object({
              "application/json": z.object({
                example: z.record(z.string(), z.json()),
                schema: z.record(z.string(), z.json()),
              }),
            }),
          }),
        })
      ),
    })
  ),
});

describe("gateway configuration and advertised options", () => {
  it("offers a choice of provider only on a tool that has one", async () => {
    const handle = gatewayFromEnvironment({
      EXA_API_KEY: "test-exa-key",
      FIELDWORK_AGENT_CODEX_API_KEY: ACCESS_KEY,
      PARALLEL_API_KEY: "test-parallel-key",
    });

    const response = await handle(request("/api/v1/tools"));

    const { tools } = z.parse(
      z.object({
        tools: z.array(z.object({ description: z.string(), name: z.string() })),
      }),
      await response.json()
    );

    const described = (name: string) =>
      tools.find((tool) => tool.name === name)?.description;

    expect(described("search_web")).toContain(
      "Set provider to choose another supported provider."
    );
    expect(described("find_entities")).toMatch(
      /Defaults to parallel\. Fieldwork never switches providers after an error\.$/u
    );
  });

  it("describes every tool with a request its own schema accepts", async () => {
    const handle = gatewayFromEnvironment({
      BROWSERBASE_API_KEY: "test-browserbase-key",
      EXA_API_KEY: "test-exa-key",
      FIELDWORK_AGENT_CODEX_API_KEY: ACCESS_KEY,
      FIRECRAWL_API_KEY: "test-firecrawl-key",
      KERNEL_API_KEY: "test-kernel-key",
      PARALLEL_API_KEY: "test-parallel-key",
      SERPAPI_API_KEY: "test-serpapi-key",
      TAVILY_API_KEY: "test-tavily-key",
    });

    const response = await handle(request("/api/v1/openapi.json"));
    const { paths } = z.parse(Described, await response.json());

    const bodies = Object.entries(paths).flatMap(([path, { post }]) =>
      post === undefined || path === "/mcp"
        ? []
        : [{ path, ...post.requestBody.content["application/json"] }]
    );

    expect(bodies).toHaveLength(16);
    expect(
      bodies.filter(
        ({ example, schema }) =>
          !fromJSONSchema(schema).safeParse(example).success
      )
    ).toStrictEqual([]);
  });

  it("offers only read_product when Zyte is the only provider", async () => {
    const handle = gatewayFromEnvironment({
      FIELDWORK_AGENT_CODEX_API_KEY: ACCESS_KEY,
      ZYTE_API_KEY: "test-zyte-key",
    });

    const response = await handle(request("/api/v1/tools"));
    const { tools } = z.parse(ProductCatalog, await response.json());

    expect(tools.map((tool) => tool.name)).toStrictEqual(["read_product"]);
    expect(tools[0]?.providers).toStrictEqual(["zyte"]);
    expect(tools[0]?.defaultProvider).toBeUndefined();
  });

  it("keeps Firecrawl the product default and maxAge to Firecrawl beside Zyte", async () => {
    const handle = gatewayFromEnvironment({
      FIELDWORK_AGENT_CODEX_API_KEY: ACCESS_KEY,
      FIRECRAWL_API_KEY: "test-firecrawl-key",
      ZYTE_API_KEY: "test-zyte-key",
    });

    const response = await handle(request("/api/v1/tools"));
    const { tools } = z.parse(ProductCatalog, await response.json());
    const product = tools.find((tool) => tool.name === "read_product");

    expect(product).toMatchObject({
      defaultProvider: "firecrawl",
      providers: ["firecrawl", "zyte"],
    });
    expect(product?.inputSchema.oneOf).toMatchObject([
      { properties: { maxAge: expect.any(Object) } },
      {
        properties: {
          maxAge: expect.any(Object),
          provider: { const: "firecrawl" },
        },
      },
      { properties: { provider: { const: "zyte" } } },
    ]);
    expect(product?.inputSchema.oneOf[2]?.properties).not.toHaveProperty(
      "maxAge"
    );
  });

  it("routes read_product to Zyte only when the call names it", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        product: { name: "Linen shirt", url: "https://example.test/shirt" },
        statusCode: 200,
        url: "https://example.test/shirt",
      })
    );

    try {
      const handle = gatewayFromEnvironment({
        FIELDWORK_AGENT_CODEX_API_KEY: ACCESS_KEY,
        FIRECRAWL_API_KEY: "test-firecrawl-key",
        ZYTE_API_KEY: "test-zyte-key",
      });

      const invalid = await handle(
        request("/api/v1/tools/read_product", {
          maxAge: 60,
          provider: "zyte",
          url: "https://example.test/shirt",
        })
      );

      expect(invalid.status).toBe(400);
      expect(fetch).not.toHaveBeenCalled();

      const response = await handle(
        request("/api/v1/tools/read_product", {
          provider: "zyte",
          url: "https://example.test/shirt",
        })
      );

      const payload: unknown = await response.json();

      expect(payload).toMatchObject({
        provider: "zyte",
        result: { title: "Linen shirt" },
      });
      expect(payload).not.toHaveProperty("result.raw");
      expect(fetch).toHaveBeenCalledOnce();
    } finally {
      fetch.mockRestore();
    }
  });

  it("redacts both the key and its Basic credentials on a Zyte error", async () => {
    const key = "test-zyte-key";
    const credentials = btoa(`${key}:`);

    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json(
          { detail: `Rejected ${key} with Basic ${credentials}` },
          { status: 401 }
        )
      );

    try {
      const handle = gatewayFromEnvironment({
        FIELDWORK_AGENT_CODEX_API_KEY: ACCESS_KEY,
        ZYTE_API_KEY: key,
      });

      const response = await handle(
        request("/api/v1/tools/read_product", {
          provider: "zyte",
          url: "https://example.test/shirt",
        })
      );

      const message = await response.text();

      expect(response.status).toBe(502);
      expect(message).toContain("[redacted]");
      expect(message).not.toContain(credentials);
      expect(message).not.toContain(key);
    } finally {
      fetch.mockRestore();
    }
  });

  it("keeps provider-only search options in their own schema branch", () => {
    const { clients } = fixture();
    const catalog = gatewayCatalog(clients, { search: "exa" }, {}, 45_000);
    const search = catalog.tools.find((tool) => tool.name === "search_web");
    const { oneOf } = z.parse(Branches, search?.inputSchema);

    const exa = oneOf.find(
      (branch) =>
        z.safeParse(
          z.object({ const: z.literal("exa") }),
          branch.properties.provider
        ).success
    );

    const firecrawl = oneOf.find(
      (branch) =>
        z.safeParse(
          z.object({ const: z.literal("firecrawl") }),
          branch.properties.provider
        ).success
    );

    expect(exa?.properties).toMatchObject({
      maxAge: expect.any(Object),
      maxCharsPerResult: expect.any(Object),
    });
    expect(firecrawl?.properties).not.toHaveProperty("maxCharsPerResult");
    expect(firecrawl?.properties).toHaveProperty("recency");
    expect(exa?.properties).not.toHaveProperty("recency");
    expect(oneOf).toHaveLength(3);
  });

  it("adds query-style guidance to search_web only for configured search providers", () => {
    const { clients } = fixture();
    const catalog = gatewayCatalog(clients, { search: "exa" }, {}, 45_000);
    const search = catalog.tools.find((tool) => tool.name === "search_web");

    expect(search?.description).toContain("Choose provider by query style:");
    expect(search?.description).toContain("exa for queries by meaning");
    expect(search?.description).toContain("firecrawl for web search");
    expect(search?.description).not.toContain("brave for");
  });

  it("serves search_by_image from SerpApi alone, as its default", () => {
    const { clients } = fixture();

    const serp = fieldwork({
      adapter: serpapi({ apiKey: "test-serpapi-key", retries: 0 }),
    });

    const catalog = gatewayCatalog(
      [...clients, serp],
      { reverseImage: "serpapi" },
      {},
      45_000
    );

    const tool = catalog.tools.find(
      (entry) => entry.name === "search_by_image"
    );

    expect(tool?.providers).toStrictEqual(["serpapi"]);
    expect(tool?.defaultProvider).toBe("serpapi");

    const { oneOf } = z.parse(Branches, tool?.inputSchema);

    expect(oneOf[0]?.properties).toHaveProperty("imageUrl");
    expect(oneOf[0]?.properties).toHaveProperty("match");
    expect(oneOf[0]?.properties).not.toHaveProperty("limit");
  });

  it("requires an override when the configured default is unavailable, without substituting another provider", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("No network in this test"));

    try {
      const handle = gatewayFromEnvironment({
        EXA_API_KEY: "test-exa-key",
        FIELDWORK_AGENT_CODEX_API_KEY: ACCESS_KEY,
      });

      const response = await handle(
        request("/api/v1/tools/read_page", { url: "https://example.test/page" })
      );

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "Unsupported" },
      });
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
    }
  });

  it("offers only reads when Kitesurf is the only provider", async () => {
    const handle = gatewayFromEnvironment(kitesurfEnv);
    const catalog = await handle(request("/api/v1/tools"));
    const tools = await catalog.text();

    expect(tools).toContain("kitesurf");
    expect(tools).toContain("read_page");
    expect(tools).not.toContain("run_browser_script");
    expect(tools).not.toContain("open_browser");
    expect(tools).not.toContain("find_images");
  });

  it("routes a rendered HTML snapshot to Kitesurf and strips raw", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        meta: { status: 200 },
        result: {
          content: "<p>Blue</p>",
          links: ["https://example.test/spec.pdf"],
        },
        success: true,
      })
    );

    try {
      const handle = gatewayFromEnvironment(kitesurfEnv);

      const response = await handle(
        request("/api/v1/tools/read_page", {
          format: "raw",
          links: true,
          provider: "kitesurf",
          url: "https://example.test/page",
          waitForSelector: "p",
        })
      );

      const payload: unknown = await response.json();

      expect(response.status).toBe(200);
      expect(payload).toMatchObject({
        provider: "kitesurf",
        result: {
          links: ["https://example.test/spec.pdf"],
          rawHtml: "<p>Blue</p>",
        },
      });
      expect(payload).not.toHaveProperty("result.raw");
      expect(fetch).toHaveBeenCalledOnce();
    } finally {
      fetch.mockRestore();
    }
  });

  it("redacts the Cloudflare account and bearer token independently", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json(
          { message: `Rejected ${account} bearer ${token}` },
          { status: 401 }
        )
      );

    try {
      const handle = gatewayFromEnvironment(kitesurfEnv);

      const response = await handle(
        request("/api/v1/tools/read_page", {
          provider: "kitesurf",
          url: "https://example.test/page",
        })
      );

      const message = await response.text();

      expect(response.status).toBe(502);
      expect(message).toContain("[redacted]");
      expect(message).not.toContain(token);
      expect(message).not.toContain(account);
    } finally {
      fetch.mockRestore();
    }
  });

  it("rejects duplicate agent identities or credentials", () => {
    const { clients } = fixture();

    expect(() =>
      createFieldworkGateway({
        agents: [
          { apiKey: ACCESS_KEY, id: "one" },
          { apiKey: ACCESS_KEY, id: "two" },
        ],
        clients,
        defaults: {},
      })
    ).toThrow("distinct IDs and access keys");
  });

  it("fails closed when no gateway access keys are configured", async () => {
    const handle = gatewayFromEnvironment({ EXA_API_KEY: "test-exa-key" });
    const response = await handle(request("/api/v1/tools"));

    expect(response.status).toBe(401);
  });
});
