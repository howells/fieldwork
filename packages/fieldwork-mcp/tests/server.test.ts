import { fieldwork } from "@howells/fieldwork-sdk";
import type { AnyAdapter, Capability, Fieldwork } from "@howells/fieldwork-sdk";
import { brave } from "@howells/fieldwork-sdk/brave";
import { exa } from "@howells/fieldwork-sdk/exa";
import { firecrawl } from "@howells/fieldwork-sdk/firecrawl";
import { toolsFor } from "@howells/fieldwork-sdk/tools";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { afterEach, describe, expect, it } from "vitest";

import { PROVIDERS, USAGE, clientsFor, parseArgs } from "../src/config.js";
import { createFieldworkServer } from "../src/server.js";
import type { FieldworkServerOptions } from "../src/server.js";

const closers: (() => Promise<void>)[] = [];

/** Answers each request with the next reply and records the requests made. */
const replies = (...bodies: unknown[]) => {
  const requests: string[] = [];
  const queue = [...bodies];

  const fetchImpl = async (
    input: Request | URL | string,
    init?: RequestInit
  ) => {
    const url = input instanceof Request ? input.url : String(input);
    requests.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);

    return Response.json(queue.shift() ?? {});
  };

  return { fetch: fetchImpl, requests };
};

const connect = async (
  web: Fieldwork<AnyAdapter> | readonly Fieldwork<AnyAdapter>[],
  options: FieldworkServerOptions = {}
) => {
  const server = createFieldworkServer(web, options);
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  closers.push(
    async () => {
      await client.close();
    },
    async () => {
      await server.close();
    }
  );

  return client;
};

const firecrawlWeb = (fetchImpl: typeof fetch) =>
  fieldwork({ adapter: firecrawl({ apiKey: "k", fetch: fetchImpl }) });

const toolNames = async (client: Client) => {
  const { tools } = await client.listTools();

  return tools.map((tool) => tool.name);
};

describe("the Fieldwork MCP server", () => {
  afterEach(async () => {
    await Promise.all(
      closers.splice(0).map(async (close) => {
        await close();
      })
    );
  });

  it("lists one annotated tool per capability, without the tools that start browsers or monitors", async () => {
    const client = await connect(firecrawlWeb(replies().fetch));
    const { tools } = await client.listTools();
    const web = firecrawlWeb(replies().fetch);
    const listed = tools.map((tool) => tool.name);

    expect(listed).toStrictEqual(toolsFor(web).map((tool) => tool.name));
    expect(
      listed.filter((name) => ["open_browser", "create_monitor"].includes(name))
    ).toStrictEqual([]);

    const read = tools.find((tool) => tool.name === "read_page");

    expect(read?.annotations).toMatchObject({
      openWorldHint: true,
      readOnlyHint: true,
    });
    expect(read?.inputSchema).toMatchObject({ required: ["url"] });
    expect(read?.outputSchema).toMatchObject({ required: ["url"] });
  });

  it("lists the browser and monitor tools when they are allowed", async () => {
    const options: FieldworkServerOptions = {
      allow: ["act", "browser", "monitor"],
    };

    const web = firecrawlWeb(replies().fetch);
    const client = await connect(web, options);

    await expect(toolNames(client)).resolves.toStrictEqual(
      toolsFor(web, options).map((tool) => tool.name)
    );
  });

  it("marks the tools that change or destroy something", async () => {
    const client = await connect(firecrawlWeb(replies().fetch), {
      allow: ["act", "browser", "monitor"],
    });

    const { tools } = await client.listTools();
    const hints = new Map(tools.map((tool) => [tool.name, tool.annotations]));

    expect(hints.get("create_monitor")).toMatchObject({
      destructiveHint: false,
      idempotentHint: false,
      readOnlyHint: false,
    });
    expect(hints.get("delete_monitor")).toMatchObject({
      destructiveHint: true,
    });
    expect(hints.get("close_browser")).toMatchObject({ destructiveHint: true });
    expect(hints.get("open_browser")).toMatchObject({
      destructiveHint: true,
      readOnlyHint: false,
    });
  });

  it("returns a page as structured content", async () => {
    const { fetch, requests } = replies({
      data: {
        markdown: "# Portmore",
        metadata: { title: "Portmore", url: "https://a.test/p" },
      },
      success: true,
    });

    const client = await connect(firecrawlWeb(fetch));

    const result = await client.callTool({
      arguments: { url: "https://a.test/p" },
      name: "read_page",
    });

    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toStrictEqual({
      markdown: "# Portmore",
      title: "Portmore",
      url: "https://a.test/p",
    });
    expect(requests).toStrictEqual(["POST /v2/scrape"]);
  });

  it("returns a list of monitors as an object, and a deletion as a confirmation", async () => {
    const { fetch, requests } = replies(
      { data: [{ id: "mon_1", status: "active" }] },
      {}
    );

    const client = await connect(firecrawlWeb(fetch), { allow: ["monitor"] });

    const listed = await client.callTool({
      arguments: {},
      name: "list_monitors",
    });

    expect(listed.isError).toBeUndefined();
    expect(listed.structuredContent).toMatchObject({
      monitors: [{ id: "mon_1", status: "active" }],
    });

    const deleted = await client.callTool({
      arguments: { id: "mon_1" },
      name: "delete_monitor",
    });

    expect(deleted.structuredContent).toStrictEqual({
      deleted: true,
      id: "mon_1",
    });
    expect(requests).toStrictEqual([
      "GET /v2/monitor",
      "DELETE /v2/monitor/mon_1",
    ]);
  });

  it("reports bad input as a tool error a model can read", async () => {
    const { fetch, requests } = replies();
    const client = await connect(firecrawlWeb(fetch));

    const result = await client.callTool({
      arguments: { publishedAfter: "26-01-01", query: "tiles" },
      name: "search_web",
    });

    expect(result.isError).toBe(true);

    const [content] = result.content;

    expect(
      JSON.parse(content?.type === "text" ? content.text : "{}")
    ).toMatchObject({
      code: "InvalidRequest",
      retryable: false,
    });
    expect(requests).toHaveLength(0);
  });

  it("serves one search_web tool across multiple retrievers and routes by provider", async () => {
    const exaReplies = replies({
      results: [
        { highlights: ["semantic"], title: "Exa", url: "https://e.test" },
      ],
    });

    const braveReplies = replies({
      grounding: {
        generic: [
          { snippets: ["lexical"], title: "Brave", url: "https://b.test" },
        ],
      },
      sources: {},
    });

    const client = await connect(
      [
        fieldwork({ adapter: exa({ apiKey: "k", fetch: exaReplies.fetch }) }),
        fieldwork({
          adapter: brave({ apiKey: "k", fetch: braveReplies.fetch }),
        }),
      ],
      { defaults: { search: "exa" } }
    );

    const { tools } = await client.listTools();
    const search = tools.find((tool) => tool.name === "search_web");

    expect(search).toMatchObject({
      _meta: {
        "fieldwork/capability": "search",
        "fieldwork/defaultProvider": "exa",
        "fieldwork/providers": "exa,brave",
      },
      description: expect.stringContaining("Choose provider by query style:"),
    });

    const semantic = await client.callTool({
      arguments: { maxCharsPerResult: 500, query: "porcelain slip resistance" },
      name: "search_web",
    });

    expect(semantic).toMatchObject({
      _meta: { "fieldwork/provider": "exa" },
      structuredContent: { results: [{ url: "https://e.test" }] },
    });

    const lexical = await client.callTool({
      arguments: {
        content: true,
        maxTokens: 2048,
        provider: "brave",
        query: '"ANSI A326.3"',
      },
      name: "search_web",
    });

    expect(lexical).toMatchObject({
      _meta: { "fieldwork/provider": "brave" },
      structuredContent: { results: [{ url: "https://b.test" }] },
    });
    expect(exaReplies.requests).toStrictEqual(["POST /search"]);
    expect(braveReplies.requests).toStrictEqual(["GET /res/v1/llm/context"]);
  });

  it("advertises multi-provider metadata when a single-provider tool has no matching default", async () => {
    const exaReplies = replies();

    const client = await connect(
      [fieldwork({ adapter: exa({ apiKey: "k", fetch: exaReplies.fetch }) })],
      { defaults: { read: "firecrawl" } }
    );

    const { tools } = await client.listTools();
    const read = tools.find((tool) => tool.name === "read_page");

    expect(read?._meta).toStrictEqual({
      "fieldwork/capability": "read",
      "fieldwork/providers": "exa",
    });

    const missing = await client.callTool({
      arguments: { url: "https://a.test" },
      name: "read_page",
    });

    const bad = await client.callTool({
      arguments: { provider: 123, url: "https://a.test" },
      name: "read_page",
    });

    expect(missing.isError).toBe(true);
    expect(bad.isError).toBe(true);
    expect(exaReplies.requests).toHaveLength(0);
  });
});

describe("the command line", () => {
  it("reads one or more providers per capability, repeated or comma-separated", () => {
    expect(
      parseArgs(["--search", "parallel", "--read", "firecrawl"])
    ).toMatchObject({
      allow: [],
      routes: { read: ["firecrawl"], search: ["parallel"] },
    });
    expect(
      parseArgs(["--search", "exa", "--search", "brave", "--read", "firecrawl"])
    ).toMatchObject({
      routes: { read: ["firecrawl"], search: ["exa", "brave"] },
    });
    expect(
      parseArgs(["--search", "exa,brave,exa", "--provider", "parallel"])
    ).toMatchObject({
      providers: ["parallel"],
      routes: { search: ["exa", "brave"] },
    });
  });

  it("reads which capabilities left out by default to allow", () => {
    expect(parseArgs(["--allow-act"]).allow).toStrictEqual(["act"]);
    expect(
      parseArgs(["--allow-monitor", "--allow-browser", "--allow-act"]).allow
    ).toStrictEqual(["monitor", "browser", "act"]);
    expect(parseArgs(["--allow-act", "--allow-act"]).allow).toStrictEqual([
      "act",
    ]);
  });

  it("refuses an unknown provider, an unknown option and a conflicting choice", () => {
    expect(() => parseArgs(["--provider", "bing"])).toThrow(/needs one of/u);
    expect(() => parseArgs(["--allow-everything"])).toThrow(/Unknown option/u);
    expect(() =>
      clientsFor(parseArgs(["--provider", "exa", "--search", "exa"]), {
        exa: "k",
      })
    ).toThrow(/not both/u);
    expect(() => clientsFor(parseArgs([]))).toThrow(/Choose a provider/u);
  });

  it("reads the Browserbase project from a flag, never the environment", () => {
    expect(
      parseArgs(["--browserbase-project", "proj_1"]).browserbaseProject
    ).toBe("proj_1");
    expect(() => parseArgs(["--browserbase-project"])).toThrow(
      /needs a project id/u
    );
  });

  it("refuses a route to a provider that lacks the capability", () => {
    expect(() =>
      clientsFor(parseArgs(["--act", "tavily"]), { tavily: "k" })
    ).toThrow(/does not offer act/u);
    expect(() =>
      clientsFor(parseArgs(["--monitor", "tavily"]), { tavily: "k" })
    ).toThrow(/does not offer monitor/u);
  });

  it("routes monitors to Firecrawl and browsers to Browserbase", async () => {
    const { clients, defaults } = clientsFor(
      parseArgs([
        "--search",
        "brave",
        "--monitor",
        "firecrawl",
        "--browser",
        "browserbase",
        "--allow-monitor",
        "--allow-browser",
      ]),
      { brave: "k", browserbase: "k", firecrawl: "k" }
    );

    const capabilities: Capability[] = ["monitor", "browser", "search"];

    expect(
      capabilities.map((capability) =>
        clients
          .map((entry) => entry.providerFor(capability))
          .find((name) => name !== undefined)
      )
    ).toStrictEqual(["firecrawl", "browserbase", "brave"]);

    const client = await connect(clients, {
      allow: parseArgs(["--allow-monitor", "--allow-browser"]).allow,
      defaults,
    });

    const { tools } = await client.listTools();

    const providers = new Map(
      tools.map((tool) => [tool.name, tool._meta?.["fieldwork/provider"]])
    );

    expect(Object.fromEntries(providers)).toMatchObject({
      create_monitor: "firecrawl",
      open_browser: "browserbase",
      search_web: "brave",
    });
    expect(providers.has("run_browser_script")).toBe(false);
  });

  it("builds multi-retriever clients from repeated --search or --provider flags", async () => {
    const routed = clientsFor(
      parseArgs(["--search", "exa,brave", "--read", "firecrawl"]),
      { brave: "k", exa: "k", firecrawl: "k" }
    );

    expect(routed.defaults).toStrictEqual({
      read: ["firecrawl"],
      search: ["exa", "brave"],
    });

    const client = await connect(routed.clients, { defaults: routed.defaults });
    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).toStrictEqual([
      "search_web",
      "read_page",
    ]);
    expect(tools[0]?._meta).toMatchObject({
      "fieldwork/defaultProvider": "exa",
      "fieldwork/providers": "exa,brave",
    });
    expect(tools[1]?._meta).toMatchObject({
      "fieldwork/provider": "firecrawl",
    });

    const multiProvider = clientsFor(
      parseArgs(["--provider", "exa", "--provider", "brave"]),
      { brave: "k", exa: "k" }
    );

    expect(multiProvider.defaults).toMatchObject({
      images: ["brave"],
      read: ["exa"],
      search: ["exa", "brave"],
    });
  });

  it("keeps sole-provider find_images plain under --provider firecrawl,kernel", async () => {
    const { clients, defaults } = clientsFor(
      parseArgs(["--provider", "firecrawl,kernel"]),
      { firecrawl: "k", kernel: "k" }
    );

    const client = await connect(clients, { defaults });
    const { tools } = await client.listTools();
    const read = tools.find((tool) => tool.name === "read_page");
    const findImages = tools.find((tool) => tool.name === "find_images");

    expect(read?._meta).toMatchObject({
      "fieldwork/defaultProvider": "firecrawl",
      "fieldwork/providers": "firecrawl,kernel",
    });
    expect(findImages?._meta).toStrictEqual({
      "fieldwork/capability": "read",
      "fieldwork/provider": "kernel",
    });
    expect(findImages?.inputSchema).not.toHaveProperty("oneOf");
  });

  it("exposes a one-shot CDP script only with --allow-act on Kitesurf", async () => {
    const flags = parseArgs([
      "--provider",
      "kitesurf",
      "--allow-act",
      "--allow-browser",
    ]);

    const { clients, defaults } = clientsFor(flags, {
      kitesurf: "0123456789abcdef0123456789abcdef:test",
    });

    const client = await connect(clients, { allow: flags.allow, defaults });
    const { tools } = await client.listTools();
    const script = tools.find((tool) => tool.name === "run_browser_script");

    expect(tools.map((tool) => tool.name)).toStrictEqual([
      "read_page",
      "run_browser_script",
    ]);
    expect(script?.inputSchema).toMatchObject({
      properties: { code: { description: expect.stringContaining("send") } },
    });
    expect(script?.inputSchema.properties).not.toHaveProperty("language");
    expect(script?.inputSchema.properties).not.toHaveProperty("stealth");
  });

  it("offers only read_product on Zyte", async () => {
    const { clients, defaults } = clientsFor(
      parseArgs(["--provider", "zyte"]),
      { zyte: "k" }
    );

    expect(defaults).toStrictEqual({ product: ["zyte"] });

    const client = await connect(clients, { defaults });
    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).toStrictEqual(["read_product"]);
    expect(tools[0]?.inputSchema.properties).not.toHaveProperty("maxAge");
  });

  it("builds a server for each of the fourteen providers", () => {
    expect(PROVIDERS).toHaveLength(14);

    for (const provider of PROVIDERS) {
      const { clients } = clientsFor(parseArgs(["--provider", provider]), {
        [provider]:
          provider === "kitesurf"
            ? "0123456789abcdef0123456789abcdef:test"
            : "k",
      });

      expect(clients[0]?.provider).toBe(provider);
    }
  });

  it("says in its usage text how to allow each tool group and which keys it reads", () => {
    const mentioned = [
      "--allow-act",
      "--allow-browser",
      "--allow-monitor",
      "--max-characters",
      "EXA_API_KEY",
      "FIRECRAWL_API_KEY",
      "TAVILY_API_KEY",
      "PARALLEL_API_KEY",
      "PERPLEXITY_API_KEY",
      "BRAVE_API_KEY",
      "SERPAPI_API_KEY",
      "DATAFORSEO_API_KEY",
      "BROWSERBASE_API_KEY",
      "KERNEL_API_KEY",
      "KITESURF_API_KEY",
      "--browserbase-project",
      "LLAMA_CLOUD_API_KEY",
      "REDUCTO_API_KEY",
      "ZYTE_API_KEY",
      "--monitor firecrawl",
      "--browser browserbase",
    ];

    expect(mentioned.filter((text) => !USAGE.includes(text))).toStrictEqual([]);
  });
});
