// The `/tools` entry point: single-client tools (`toolsFor`), multi-provider
// catalogs (`toolCatalog`), result budgets and error formatting.

export { checkMaxCharacters, DEFAULT_MAX_CHARACTERS } from "./tools/budget.js";

export { EXCLUDED_BY_DEFAULT, toolError, toolsFor } from "./tools/build.js";

export type {
  FieldworkTool,
  ToolAnnotations,
  ToolArguments,
  ToolInput,
  ToolOutput,
  ToolsOptions,
} from "./tools/build.js";

export { toolCatalog } from "./tools/catalog.js";

export type {
  CatalogTool,
  DefaultProvider,
  ProviderDefaults,
  ToolCatalog,
  ToolCatalogOptions,
  ToolDefaults,
} from "./tools/catalog.js";
