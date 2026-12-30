// The stdio MCP server: one MCP tool per Fieldwork tool, across one or more
// Fieldwork clients. `register.ts` does the registering, shared with the
// gateway's per-request servers in gateway/mcp.ts.

import { FieldworkError } from "@howells/fieldwork-sdk";
import type { AnyAdapter, Fieldwork } from "@howells/fieldwork-sdk";
import { toolCatalog } from "@howells/fieldwork-sdk/tools";
import type { ToolCatalogOptions } from "@howells/fieldwork-sdk/tools";
import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/mini";

import { registerTool } from "./register.js";
import { VERSION } from "./version.js";

/** Which tools the server registers and which providers default; the same options as `toolCatalog`. */
export type FieldworkServerOptions = ToolCatalogOptions;

const OptionalProvider = z.optional(z.string());

/**
 * An MCP server with one tool per capability, or per method of a group
 * capability, that the Fieldwork client(s) offer. When more than one provider
 * serves a tool (such as `search_web` over Brave and Exa), the tool takes a
 * `provider` input and routes to that provider's schema branch with no
 * fallback. Tool errors come back as results with `isError: true` and a
 * structured body, so a model can read the code and decide what to do next.
 *
 * Returns the server unconnected; the caller attaches a transport. It has no
 * authentication of its own: whoever can call it can use every tool it
 * registers, with the provider keys the process holds.
 */
export const createFieldworkServer = (
  web: Fieldwork<AnyAdapter> | readonly Fieldwork<AnyAdapter>[],
  options: FieldworkServerOptions = {}
): McpServer => {
  const clients = Array.isArray(web) ? web : [web];
  const catalog = toolCatalog(clients, options);

  const server = new McpServer({
    name: "fieldwork",
    title: "Fieldwork",
    version: VERSION,
  });

  for (const tool of catalog.tools) {
    registerTool(
      server,
      {
        annotations: tool.annotations,
        description: tool.description,
        inputSchema: tool.inputSchema,
        meta: {
          "fieldwork/capability": tool.capability,
          ...(tool.method !== undefined && { "fieldwork/method": tool.method }),
          ...(tool.single
            ? { "fieldwork/provider": tool.providers[0] }
            : {
                ...(tool.defaultProvider !== undefined && {
                  "fieldwork/defaultProvider": tool.defaultProvider,
                }),
                "fieldwork/providers": tool.providers.join(","),
              }),
        },
        name: tool.name,
        outputSchema: tool.outputSchema,
      },
      async (input, signal) => {
        if (tool.single) {
          return { result: await tool.execute(input, { signal }) };
        }

        const { provider, ...args } = input;
        const parsed = z.safeParse(OptionalProvider, provider);

        if (!parsed.success) {
          throw new FieldworkError(
            "InvalidRequest",
            `${tool.name}: provider must be a string`
          );
        }

        const selected = catalog.select(tool.name, parsed.data);

        return {
          meta: { "fieldwork/provider": selected.provider },
          result: await selected.execute(args, { signal }),
        };
      }
    );
  }

  return server;
};
