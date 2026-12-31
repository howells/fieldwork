// Multi-provider tool catalog: one tool per capability name across several
// Fieldwork clients, with a `provider` input and per-provider `oneOf` option
// branches when more than one provider serves a tool (or when `providerSelection`
// is "always", as on the HTTP gateway).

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

/**
 * Default provider choice: one provider name (strict — never substitutes
 * another if absent) or an ordered preference list fixed at catalog build time
 * (first listed provider that serves the tool wins).
 */
export type DefaultProvider = string | readonly string[];

/** The provider (or ordered preference list) each capability uses when a call names none. */
export type ProviderDefaults = Partial<Record<Capability, DefaultProvider>>;

/** The provider (or ordered preference list) a tool uses when a call names none, by tool name. */
export type ToolDefaults = Readonly<Record<string, DefaultProvider>>;

/** Settings for `toolCatalog`: `ToolsOptions` plus defaults and optional transport schema extensions. */
export interface ToolCatalogOptions extends ToolsOptions {
  /** Default provider (or ordered preference list) per capability. */
  defaults?: ProviderDefaults;
  /** Default provider (or ordered preference list) per tool name, overriding `defaults` for that tool only. */
  toolDefaults?: ToolDefaults;
  /**
   * Extra transport-level properties (such as the gateway's `timeout`) to add
   * to the advertised schema of each branch and the top-level object. Callers
   * are responsible for stripping and validating them before calling `execute`.
   */
  extraProperties?: JsonSchema;
  /**
   * `"multi"` (default): a single-provider tool with a default keeps its plain
   * schema (`single: true`, no `provider` field). `"always"` (used by the HTTP
   * gateway): every tool advertises the `provider`-switched `oneOf` schema and
   * requires an explicit `defaults`/`toolDefaults` entry to have a default.
   */
  providerSelection?: "multi" | "always";
}

/**
 * One tool across one or more providers. When `single` is true, `inputSchema`
 * is that provider's plain schema without a `provider` field; otherwise it is a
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
  /** True when one provider serves the tool as its default and `inputSchema` omits `provider`. */
  single: boolean;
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
    "brave for keyword queries, search operators and passages with a token limit (content: true)",
  ],
  ["browserbase", "browserbase for managed web search"],
  [
    "dataforseo",
    "dataforseo for Google and Bing results, AI Overviews and exact keyword queries at a low cost per query",
  ],
  ["exa", "exa for queries by meaning and short highlights"],
  ["firecrawl", "firecrawl for web search with full-page Markdown"],
  [
    "parallel",
    "parallel for searches that describe a goal, and excerpts with a character limit",
  ],
  [
    "perplexity",
    "perplexity for combined keyword and semantic search, and snippets with a token limit",
  ],
  ["serpapi", "serpapi for Google and Bing results and exact keyword queries"],
  ["tavily", "tavily for combined search with passages from each page"],
]);

const searchProviderGuidance = (providers: readonly string[]): string => {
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

const providerBranchSchema = (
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
  configured: DefaultProvider | undefined,
  alwaysSelect: boolean
): FieldworkTool | undefined => {
  if (configured === undefined) {
    if (alwaysSelect || variants.size !== 1) {
      return undefined;
    }

    return first;
  }

  if (isText(configured)) {
    return variants.get(configured);
  }

  for (const candidate of configured) {
    const found = variants.get(candidate);

    if (found !== undefined) {
      return found;
    }
  }

  return undefined;
};

const multiProviderSchema = (
  variants: readonly FieldworkTool[],
  defaultTool: FieldworkTool | undefined,
  providers: readonly string[],
  extraProperties: JsonSchema
): JsonSchema => ({
  oneOf: [
    ...(defaultTool === undefined
      ? []
      : [providerBranchSchema(defaultTool, false, extraProperties)]),
    ...variants.map((tool) =>
      providerBranchSchema(tool, true, extraProperties)
    ),
  ],
  properties: {
    provider: { enum: [...providers], type: "string" },
    ...extraProperties,
  },
  type: "object",
});

const describeMultiProviderTool = (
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

  const choice =
    defaultProvider !== undefined && providers.length > 1
      ? " Set provider to choose another supported provider."
      : "";

  return `${first.description}${guidance} ${routing}${choice} Fieldwork never switches providers after an error.`;
};

const collectToolVariants = (
  clients: readonly Fieldwork<AnyAdapter>[],
  options: ToolsOptions = {}
): Map<string, Map<string, FieldworkTool>> => {
  const entries = new Map<string, Map<string, FieldworkTool>>();

  for (const client of clients) {
    for (const tool of toolsFor(client, options)) {
      const variants =
        entries.get(tool.name) ?? new Map<string, FieldworkTool>();

      if (variants.has(tool.provider)) {
        throw new FieldworkError(
          "InvalidRequest",
          `Duplicate provider ${tool.provider} for ${tool.name}`,
          { provider: tool.provider }
        );
      }

      variants.set(tool.provider, tool);
      entries.set(tool.name, variants);
    }
  }

  return entries;
};

const catalogToolFor = (
  first: FieldworkTool,
  list: readonly FieldworkTool[],
  defaultTool: FieldworkTool | undefined,
  providers: string[],
  single: boolean,
  extraProperties: JsonSchema,
  select: (name: string, provider?: string) => FieldworkTool
): CatalogTool => {
  const defaultProvider = defaultTool?.provider;

  const singleSchema =
    Object.keys(extraProperties).length > 0
      ? providerBranchSchema(first, false, extraProperties)
      : first.inputSchema;

  return {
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

      if (single && defaultTool !== undefined) {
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
      ? singleSchema
      : multiProviderSchema(list, defaultTool, providers, extraProperties),
    ...(first.method !== undefined && { method: first.method }),
    name: first.name,
    outputSchema: first.outputSchema,
    providers,
    single,
  };
};

/**
 * Builds one tool per capability name across several Fieldwork clients. Each
 * provider keeps its own input schema branch and executor; no options are
 * merged and no call falls back to another provider after an error.
 *
 * Under the default `providerSelection: "multi"`, a single-provider tool with
 * a default keeps its plain schema (`single: true`, no `provider` field). When
 * several providers serve a tool (such as `search_web` over Brave and Exa), the
 * tool exposes a `provider` enum with per-provider `oneOf` branches and
 * query-style guidance in `search_web`'s description.
 */
export const toolCatalog = (
  clients: readonly Fieldwork<AnyAdapter>[],
  options: ToolCatalogOptions = {}
): ToolCatalog => {
  const {
    defaults,
    extraProperties = {},
    providerSelection = "multi",
    toolDefaults,
    ...toolOptions
  } = options;

  const alwaysSelect = providerSelection === "always";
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

    const defaultTool = resolveDefaultTool(
      variants,
      first,
      configured,
      alwaysSelect
    );

    defaultByTool.set(first.name, defaultTool?.provider);
    providersByTool.set(first.name, providers);

    const single =
      providerSelection === "multi" &&
      list.length === 1 &&
      defaultTool !== undefined;

    tools.push(
      catalogToolFor(
        first,
        list,
        defaultTool,
        providers,
        single,
        extraProperties,
        select
      )
    );
  }

  return { select, tools };
};
