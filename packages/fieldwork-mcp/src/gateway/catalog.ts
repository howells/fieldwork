// Builds the gateway's tool list from its Fieldwork clients, and picks the SDK
// tool a call runs. http.ts advertises `tools`; execute.ts calls `select`.

import { FieldworkError } from "@howells/fieldwork-sdk";
import type {
  AnyAdapter,
  Capability,
  Fieldwork,
  JsonSchema,
} from "@howells/fieldwork-sdk";
import {
  collectToolVariants,
  describeMultiProviderTool,
  providerBranchSchema,
} from "@howells/fieldwork-sdk/tools";
import type { FieldworkTool, ToolsOptions } from "@howells/fieldwork-sdk/tools";

import type { Provider } from "../config.js";
import { MAX_CHARACTERS } from "./limits.js";

/** The provider each capability uses when a call names none. */
export type GatewayDefaults = Partial<Record<Capability, Provider>>;

/**
 * The provider a tool uses when a call names none, by tool name. It replaces
 * the capability's default for that tool only, for a tool the capability's
 * default cannot serve, such as `find_images` on a `read` default without HTML.
 */
export type GatewayToolDefaults = Readonly<Record<string, Provider>>;

/**
 * A tool as the gateway advertises it: one entry per tool name, covering every
 * provider that serves it. Annotations and the output schema come from the
 * first provider's tool.
 */
export interface GatewayTool {
  annotations: FieldworkTool["annotations"];
  capability: Capability;
  /** Absent when the defaults name no provider that serves the tool; every call must then set `provider`. */
  defaultProvider?: string;
  description: string;
  /**
   * A `oneOf` with a branch for the default provider, without `provider`, and
   * one per provider, with `provider` fixed and required. Each branch holds
   * only the options that provider accepts, and refuses any other property.
   */
  inputSchema: JsonSchema;
  name: string;
  outputSchema: JsonSchema;
  /** The providers that serve the tool, in client order. */
  providers: string[];
}

const timeoutSchema = (maxTimeout: number): JsonSchema => ({
  timeout: { maximum: maxTimeout, minimum: 1, type: "integer" },
});

const describe = (
  variants: readonly FieldworkTool[],
  defaults: GatewayDefaults,
  toolDefaults: GatewayToolDefaults,
  maxTimeout: number
): GatewayTool[] => {
  const [first] = variants;
  if (first === undefined) {
    return [];
  }
  const defaultTool = variants.find(
    (tool) =>
      tool.provider === (toolDefaults[tool.name] ?? defaults[tool.capability])
  );
  const providers = variants.map((tool) => tool.provider);
  const extra = timeoutSchema(maxTimeout);
  return [
    {
      annotations: first.annotations,
      capability: first.capability,
      defaultProvider: defaultTool?.provider,
      description: describeMultiProviderTool(
        first,
        providers,
        defaultTool?.provider
      ),
      inputSchema: {
        oneOf: [
          ...(defaultTool === undefined
            ? []
            : [providerBranchSchema(defaultTool, false, extra)]),
          ...variants.map((tool) => providerBranchSchema(tool, true, extra)),
        ],
        properties: {
          provider: { enum: providers, type: "string" },
          timeout: {
            description:
              "Maximum wait in milliseconds. Resume a returned jobId to collect a long job.",
            maximum: maxTimeout,
            minimum: 1,
            type: "integer",
          },
        },
        type: "object",
      },
      name: first.name,
      outputSchema: first.outputSchema,
      providers,
    },
  ];
};

/**
 * Each provider contributes its own schema and executor; no options are merged.
 * Building it throws when two clients offer the same tool through the same
 * provider.
 *
 * `select` returns the tool for a call's `provider`, or the default. It throws
 * `NotFound` for a tool this gateway does not serve, and `Unsupported`, naming
 * the providers that serve the tool, when the provider is not one of them. It
 * never substitutes another provider.
 */
export const gatewayCatalog = (
  clients: readonly Fieldwork<AnyAdapter>[],
  defaults: GatewayDefaults,
  toolDefaults: GatewayToolDefaults,
  maxTimeout: number,
  options: ToolsOptions = {}
) => {
  const entries = collectToolVariants(clients, {
    ...options,
    maxCharactersLimit: MAX_CHARACTERS,
  });
  const tools = [...entries.values()].flatMap((variants) =>
    describe([...variants.values()], defaults, toolDefaults, maxTimeout)
  );
  const select = (name: string, provider?: string): FieldworkTool => {
    const variants = entries.get(name);
    if (variants === undefined) {
      throw new FieldworkError(
        "NotFound",
        `${name} is not a tool this gateway serves; GET the tool list for the ones it does`
      );
    }
    const advertised = tools.find((tool) => tool.name === name);
    const selected = provider ?? advertised?.defaultProvider;
    const tool = selected === undefined ? undefined : variants.get(selected);
    if (tool === undefined) {
      throw new FieldworkError(
        "Unsupported",
        `${name} needs a supported provider; available: ${advertised?.providers.join(", ") ?? "none"}`,
        { provider: selected }
      );
    }
    return tool;
  };
  return { select, tools };
};
