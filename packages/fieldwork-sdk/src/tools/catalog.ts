// Multi-provider tool catalog: one tool per capability name across several
// Fieldwork clients, with a `provider` input and per-provider `oneOf` option
// branches when more than one provider serves a tool.

import * as z from "zod/mini";

import type { AnyAdapter } from "../adapter.js";
import { FieldworkError } from "../errors.js";
import type { Fieldwork } from "../fieldwork.js";
import { isJsonObject, isText } from "../json.js";
import type { CallOptions, Capability, JsonSchema } from "../types.js";
import type {
  FieldworkTool,
  ToolAnnotations,
  ToolInput,
  ToolOutput,
  ToolsOptions,
} from "./build.js";
import { toolsFor } from "./build.js";

/** The provider each capability uses when a call names none. */
export type ProviderDefaults = Partial<Record<Capability, string>>;

/** The provider a tool uses when a call names none, by tool name. */
export type ToolDefaults = Readonly<Record<string, string>>;

/** Settings for `toolCatalog`: `ToolsOptions` plus optional per-capability and per-tool defaults. */
export interface ToolCatalogOptions extends ToolsOptions {
  /** Default provider per capability. Never substitutes another provider when the named one is absent. */
  defaults?: ProviderDefaults;
  /** Default provider per tool name, overriding `defaults` for that tool only. */
  toolDefaults?: ToolDefaults;
}

/**
 * One tool across one or more providers. When one provider serves the tool as
 * its default, `inputSchema` is that provider's plain schema; otherwise it is a
 * `oneOf` keyed by `provider`, keeping each provider's options in its own
 * branch.
 */
export interface CatalogTool {
  annotations: ToolAnnotations;
  capability: Capability;
  /** Absent when every call must set `provider`. */
  defaultProvider?: string;
  description: string;
  execute: (input: ToolInput, options?: CallOptions) => Promise<ToolOutput>;
  inputSchema: JsonSchema;
  method?: string;
  name: string;
  outputSchema: JsonSchema;
  /** The providers that serve this tool, in client order. */
  providers: string[];
}

/** A multi-provider tool list and the selector that resolves a tool by name and provider. */
export interface ToolCatalog {
  select: (name: string, provider?: string) => FieldworkTool;
  tools: CatalogTool[];
}

/** Retrieval-style notes for `search_web` when more than one search provider is offered. */
const SEARCH_PROVIDER_ROLES = new Map<string, string>([
  [
    "brave",
    "brave for lexical/keyword queries, search operators and token-budgeted passages (content: true)",
  ],
  ["browserbase", "browserbase for managed web search"],
  ["exa", "exa for neural/semantic queries and capped highlights"],
  ["firecrawl", "firecrawl for web search with full-page Markdown"],
  [
    "parallel",
    "parallel for objective-driven semantic search and char-budgeted excerpts",
  ],
  [
    "perplexity",
    "perplexity for hybrid lexical+semantic search with token-budgeted snippets",
  ],
  ["serpapi", "serpapi for Google/Bing SERPs and exact keyword queries"],
  ["tavily", "tavily for hybrid search with chunked passages"],
]);

/**
 * Retrieval-style guidance naming only the search providers present, or an
 * empty string when fewer than two providers are offered.
 */
export const searchProviderGuidance = (
  providers: readonly string[]
): string => {
  if (providers.length < 2) {
    return "";
  }
  const notes = providers.flatMap((provider) => {
    const role = SEARCH_PROVIDER_ROLES.get(provider);
    return role === undefined ? [] : [role];
  });
  return notes.length === 0
    ? ""
    : ` Choose provider by query style: ${notes.join("; ")}.`;
};

const InputSchema = z.object({
  oneOf: z.optional(z.array(z.json())),
  properties: z.record(z.string(), z.json()),
  required: z.optional(z.array(z.string())),
});

/**
 * One provider's schema branch for a multi-provider tool. `explicit` fixes and
 * requires `provider`; `extraProperties` adds transport-level fields such as
 * the gateway's `timeout`.
 */
export const providerBranchSchema = (
  tool: FieldworkTool,
  explicit: boolean,
  extraProperties: JsonSchema = {}
): JsonSchema => {
  const schema = z.parse(InputSchema, tool.inputSchema);
  const properties: JsonSchema = {
    ...schema.properties,
    ...extraProperties,
  };
  if (explicit) {
    properties.provider = { const: tool.provider, type: "string" };
  }
  const input: JsonSchema = {
    additionalProperties: false,
    properties,
    required: [...(schema.required ?? []), ...(explicit ? ["provider"] : [])],
    type: "object",
  };
  if (schema.oneOf !== undefined) {
    input.oneOf = schema.oneOf;
  }
  return input;
};

const resolveDefaultTool = (
  variants: ReadonlyMap<string, FieldworkTool>,
  first: FieldworkTool,
  configured: string | undefined
): FieldworkTool | undefined => {
  if (configured === undefined) {
    return variants.size === 1 ? first : undefined;
  }
  return variants.get(configured);
};

const multiProviderSchema = (
  variants: readonly FieldworkTool[],
  defaultTool: FieldworkTool | undefined,
  providers: readonly string[]
): JsonSchema => ({
  oneOf: [
    ...(defaultTool === undefined
      ? []
      : [providerBranchSchema(defaultTool, false)]),
    ...variants.map((tool) => providerBranchSchema(tool, true)),
  ],
  properties: {
    provider: { enum: [...providers], type: "string" },
  },
  type: "object",
});

/** Describes a tool across its providers, including search retrieval-style guidance when several serve `search_web`. */
export const describeMultiProviderTool = (
  first: FieldworkTool,
  providers: readonly string[],
  defaultProvider: string | undefined
): string => {
  const guidance =
    first.name === "search_web" ? searchProviderGuidance(providers) : "";
  const routing =
    defaultProvider === undefined
      ? "Name a provider explicitly."
      : `Defaults to ${defaultProvider}.`;
  return `${first.description}${guidance} ${routing} Set provider to choose another supported provider; Fieldwork never switches providers after an error.`;
};

/**
 * Collects every client's tools grouped by tool name and provider. Throws when
 * two clients serve the same tool through the same provider.
 */
export const collectToolVariants = (
  clients: readonly Fieldwork<AnyAdapter>[],
  options: ToolsOptions = {}
): Map<string, Map<string, FieldworkTool>> => {
  const entries = new Map<string, Map<string, FieldworkTool>>();
  for (const client of clients) {
    for (const tool of toolsFor(client, options)) {
      const variants =
        entries.get(tool.name) ?? new Map<string, FieldworkTool>();
      if (variants.has(tool.provider)) {
        throw new Error(`Duplicate provider ${tool.provider} for ${tool.name}`);
      }
      variants.set(tool.provider, tool);
      entries.set(tool.name, variants);
    }
  }
  return entries;
};

/**
 * Builds one tool per capability name across several Fieldwork clients. Each
 * provider keeps its own input schema branch and executor; no options are
 * merged and no call falls back to another provider.
 *
 * When a tool has one provider and no conflicting default was configured, it
 * uses that provider's plain schema without a `provider` field. When several
 * providers serve a tool (such as `search_web` over Brave and Exa), the tool
 * exposes a `provider` enum with per-provider `oneOf` branches and retrieval
 * guidance in its description.
 */
export const toolCatalog = (
  clients: readonly Fieldwork<AnyAdapter>[],
  options: ToolCatalogOptions = {}
): ToolCatalog => {
  const { defaults, toolDefaults, ...toolOptions } = options;
  const entries = collectToolVariants(clients, toolOptions);
  const defaultByTool = new Map<string, string | undefined>();
  const providersByTool = new Map<string, string[]>();

  const select = (name: string, provider?: string): FieldworkTool => {
    const variants = entries.get(name);
    if (variants === undefined) {
      throw new FieldworkError(
        "NotFound",
        `${name} is not a tool in this catalog`
      );
    }
    const selected = provider ?? defaultByTool.get(name);
    const tool = selected === undefined ? undefined : variants.get(selected);
    if (tool === undefined) {
      const available = providersByTool.get(name)?.join(", ") ?? "none";
      throw new FieldworkError(
        "Unsupported",
        `${name} needs a supported provider; available: ${available}`,
        { provider: selected }
      );
    }
    return tool;
  };

  const tools: CatalogTool[] = [];
  for (const variants of entries.values()) {
    const list = [...variants.values()];
    const [first] = list;
    if (first === undefined) {
      continue;
    }
    const providers = list.map((tool) => tool.provider);
    const configured =
      toolDefaults?.[first.name] ?? defaults?.[first.capability];
    const defaultTool = resolveDefaultTool(variants, first, configured);
    const defaultProvider = defaultTool?.provider;
    defaultByTool.set(first.name, defaultProvider);
    providersByTool.set(first.name, providers);

    const single = list.length === 1 && defaultTool !== undefined;
    tools.push({
      annotations: first.annotations,
      capability: first.capability,
      ...(defaultProvider !== undefined && { defaultProvider }),
      description: single
        ? first.description
        : describeMultiProviderTool(first, providers, defaultProvider),
      execute: async (input, call = {}) => {
        if (!isJsonObject(input)) {
          throw new FieldworkError(
            "InvalidRequest",
            `${first.name}: input must be an object`
          );
        }
        if (single) {
          return await defaultTool.execute(input, call);
        }
        const { provider, ...args } = input;
        if (provider !== undefined && !isText(provider)) {
          throw new FieldworkError(
            "InvalidRequest",
            `${first.name}: provider must be a string`
          );
        }
        return await select(first.name, provider).execute(args, call);
      },
      inputSchema: single
        ? first.inputSchema
        : multiProviderSchema(list, defaultTool, providers),
      ...(first.method !== undefined && { method: first.method }),
      name: first.name,
      outputSchema: first.outputSchema,
      providers,
    });
  }

  return { select, tools };
};
