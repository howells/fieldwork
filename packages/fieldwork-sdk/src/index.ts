// The package's root export: the client, the adapter contract, the router, the
// error and the result types. Adapters and agent tools are separate entry points.

export {
  type Adapter,
  type AnyAdapter,
  defineAdapter,
  type Operations,
} from "./adapter.js";

export { FieldworkError, type FieldworkErrorCode } from "./errors.js";

export {
  type Fieldwork,
  fieldwork,
  type FieldworkOptions,
} from "./fieldwork.js";

export type { RawClient, RequestOptions } from "./http.js";

export type { JsonObject, JsonValue } from "./json.js";

export { router, runtimeRouter, type Routes } from "./router.js";

export type { OutputSchema, StandardSchemaWithJSON } from "./schema.js";

export {
  type AccountUsage,
  type ActResult,
  type Answer,
  type Box,
  type BrowserSession,
  CAPABILITIES,
  type CallOptions,
  type Capability,
  type Citation,
  type Condition,
  type Crawl,
  type DecisionAnswer,
  type DecisionQuestion,
  type Decisions,
  type Discovery,
  type DocumentBlock,
  type DocumentInput,
  type DocumentPage,
  type DocumentUrl,
  type DownloadOptions,
  type DownloadedFile,
  type Entity,
  type Extraction,
  type FailedUrl,
  type FieldSource,
  GROUP_CAPABILITIES,
  type ImageMatch,
  type ImageResult,
  type ImageSearch,
  type JsonSchema,
  type LineBox,
  type MatchKind,
  type Meta,
  type MonitorEvent,
  type MonitorEvents,
  type MonitorInfo,
  type MonitorSchedule,
  type Page,
  type PageBatch,
  type ParsedDocument,
  type Place,
  type Price,
  type Product,
  type ProductImage,
  type ProductVariant,
  type Recency,
  type Research,
  type ReverseImageSearch,
  type RunStatus,
  type SearchResponse,
  type SearchResult,
  type SiteLink,
  type SiteMap,
  type TableCell,
  type Usage,
  type WordBox,
} from "./types.js";
