import { fieldwork } from "@howells/fieldwork-sdk";
import { serpapi } from "@howells/fieldwork-sdk/serpapi";
import { describe, expect, it, vi } from "vitest";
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

describe("gateway configuration and advertised options", () => {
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
    expect(search?.description).toContain("exa for neural/semantic");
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
