// Builds the gateway's tool list from its Fieldwork clients, and picks the SDK
// tool a call runs. http.ts advertises `tools`; execute.ts calls `select`.

import { FieldworkError } from "@howells/fieldwork-sdk";
import type { AnyAdapter, Capability, Fieldwork } from "@howells/fieldwork-sdk";
import { toolCatalog } from "@howells/fieldwork-sdk/tools";
import type { CatalogTool, ToolsOptions } from "@howells/fieldwork-sdk/tools";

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

/** A tool as the gateway advertises it: `CatalogTool` without `execute`/`single`. */
export type GatewayTool = Omit<CatalogTool, "execute" | "single">;

/**
 * Thin gateway wrapper over `toolCatalog`: always advertises `provider` and
 * `timeout` in each tool's schema, caps `maxCharacters` at `MAX_CHARACTERS`,
 * and requires an explicit default entry in `defaults`/`toolDefaults`.
 */
export const gatewayCatalog = (
  clients: readonly Fieldwork<AnyAdapter>[],
  defaults: GatewayDefaults,
  toolDefaults: GatewayToolDefaults,
  maxTimeout: number,
  options: ToolsOptions = {}
) => {
  const catalog = toolCatalog(clients, {
    ...options,
    defaults,
    extraProperties: {
      timeout: {
        description:
          "Maximum wait in milliseconds. Resume a returned jobId to collect a long job.",
        maximum: maxTimeout,
        minimum: 1,
        type: "integer",
      },
    },
    maxCharactersLimit: MAX_CHARACTERS,
    providerSelection: "always",
    toolDefaults,
  });

  const tools: GatewayTool[] = catalog.tools.map(
    ({ execute: _execute, single: _single, ...tool }) => tool
  );

  const select = (name: string, provider?: string) => {
    try {
      return catalog.select(name, provider);
    } catch (error) {
      if (error instanceof FieldworkError && error.code === "NotFound") {
        throw new FieldworkError(
          "NotFound",
          `${name} is not a tool this gateway serves; GET the tool list for the ones it does`
        );
      }

      throw error;
    }
  };

  return { select, tools };
};
