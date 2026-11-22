import { fieldwork } from "@howells/fieldwork-sdk";
import { firecrawl } from "@howells/fieldwork-sdk/firecrawl";
import { kernel } from "@howells/fieldwork-sdk/kernel";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";

import { gatewayCatalog } from "../src/gateway/catalog.js";
import { createFieldworkGateway } from "../src/gateway/http.js";
import { createFieldworkServer } from "../src/server.js";
import { ACCESS_KEY, request } from "./gateway-helpers.js";

const PAGE = "https://shop.test/products/linen-shirt";
const HTML = `<html><head><title>Linen shirt</title></head><body>
<img src="https://cdn.shop.test/linen-shirt.jpg" width="1600" height="2000" alt="Linen shirt">
</body></html>`;
const IMAGE = {
  height: 2000,
  measured: false,
  url: "https://cdn.shop.test/linen-shirt.jpg",
  width: 1600,
};

/**
 * A Kernel client whose read renders `HTML`: a session opened, the read
 * script run, the session closed and its usage reported. Records each request.
 */
const kernelWeb = () => {
  const requests: string[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const method = init?.method ?? "GET";
    requests.push(`${method} ${url.pathname}`);
    if (method === "DELETE") {
      return new Response(null, { status: 204 });
    }
    if (url.pathname.endsWith("/playwright/execute")) {
      return Response.json({
        result: { html: HTML, status: 200, title: "Linen shirt", url: PAGE },
        success: true,
      });
    }
    if (method === "POST") {
      return Response.json({ cdp_ws_url: "wss://cdp.test", session_id: "s1" });
    }
    return Response.json({ usage: { uptime_ms: 900 }, usage_status: "ready" });
  };
  const web = fieldwork({
    adapter: kernel({
      apiKey: "test-kernel-key",
      fetch: fetchImpl,
      retries: 0,
    }),
  });
  return { requests, web };
};

const gateway = () => {
  const { requests, web } = kernelWeb();
  const handle = createFieldworkGateway({
    agents: [{ apiKey: ACCESS_KEY, id: "codex" }],
    clients: [web],
    defaults: {},
  });
  return { handle, requests };
};

describe("find_images", () => {
  it("is served over stdio by a Kernel server, not marked destructive, and returns the page's images", async () => {
    const { requests, web } = kernelWeb();
    const server = createFieldworkServer(web);
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientSide);
    try {
      const { tools } = await client.listTools();
      expect(tools.find((entry) => entry.name === "find_images")).toMatchObject(
        {
          annotations: { destructiveHint: false, readOnlyHint: true },
          inputSchema: { required: ["url"] },
        }
      );

      const result = await client.callTool({
        arguments: { limit: 1, render: "never", url: PAGE },
        name: "find_images",
      });

      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        images: [IMAGE],
        rendered: false,
      });
      expect(result.structuredContent).not.toHaveProperty("raw");
      expect(requests).toContain("POST /browsers/s1/playwright/execute");
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("is served by the gateway's JSON API through Kernel", async () => {
    const { handle } = gateway();

    const response = await handle(
      request("/api/v1/tools/find_images", {
        provider: "kernel",
        render: "never",
        url: PAGE,
      })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      provider: "kernel",
      result: { images: [IMAGE], rendered: false },
    });
  });

  it("is listed on the gateway's remote MCP, not marked destructive", async () => {
    const { handle } = gateway();
    const transport = new StreamableHTTPClientTransport(
      new URL("https://fieldwork.test/mcp"),
      {
        fetch: async (input, init) => await handle(new Request(input, init)),
        requestInit: { headers: { authorization: `Bearer ${ACCESS_KEY}` } },
      }
    );
    const client = new Client({ name: "gateway-test", version: "1.0.0" });
    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      expect(
        tools.find((tool) => tool.name === "find_images")?.annotations
      ).toMatchObject({ destructiveHint: false });
    } finally {
      await client.close();
    }
  });

  it("is described in the gateway's OpenAPI", async () => {
    const { handle } = gateway();

    const response = await handle(
      new Request("https://fieldwork.test/api/v1/openapi.json")
    );

    await expect(response.json()).resolves.toMatchObject({
      paths: {
        "/api/v1/tools/find_images": {
          post: {
            operationId: "find_images",
            "x-fieldwork-providers": ["kernel"],
          },
        },
      },
    });
  });

  it("is not served by a gateway whose providers cannot render a page", () => {
    // Firecrawl reads and acts, but its read returns no raw HTML.
    const firecrawlOnly = fieldwork({
      adapter: firecrawl({ apiKey: "test-firecrawl-key" }),
    });
    expect(
      gatewayCatalog([firecrawlOnly], {}, 45_000).tools.map((tool) => tool.name)
    ).not.toContain("find_images");
  });
});
