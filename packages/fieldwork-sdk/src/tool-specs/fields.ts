// Inputs that several tools share. Each helper takes the providers whose
// options type has the option with this meaning, and names the field as the
// shared option name in the README's options table.

import {
  choice,
  date,
  flag,
  object,
  text,
  texts,
  url,
  whole,
} from "./schema.js";
import type { Field, ProviderName } from "./types.js";

const RESUME_DESCRIPTION =
  "The jobId from an earlier call's error, when that call timed out or was cancelled. Waits for that job instead of starting and paying for a new one.";

/** The required `url` input. */
export const urlField = (description: string): Field => ({
  name: "url",
  required: true,
  schema: url(description),
});

/** The description of a `url` input that names a page. */
export const PAGE_URL = "The page's full URL, including https://.";

/** The `resume` input, for providers whose method accepts it: a `jobId` from an earlier error, to wait for that job again (see `runJob`). */
export const resume = (providers: readonly ProviderName[]): Field => ({
  name: "resume",
  providers,
  schema: text(RESUME_DESCRIPTION),
});

/** The `limit` input: a whole number from 1 to `maximum`. */
export const limit = (
  description: string,
  maximum: number,
  providers?: readonly ProviderName[]
): Field => ({
  name: "limit",
  providers,
  schema: whole(description, 1, maximum),
});

const NOT_TOGETHER =
  "Firecrawl, Parallel and Perplexity refuse includeDomains and excludeDomains together.";

/** The `includeDomains` input. `noun` names what is restricted ("results", "sources"); `note` adds a provider-specific caveat. */
export const includeDomains = (
  noun: string,
  providers: readonly ProviderName[],
  note = ""
): Field => ({
  name: "includeDomains",
  providers,
  schema: texts(
    `Only use ${noun} from these domains, such as example.com. ${NOT_TOGETHER} ${note}`.trim()
  ),
});

/** The `excludeDomains` input, worded as `includeDomains` is. */
export const excludeDomains = (
  noun: string,
  providers: readonly ProviderName[],
  note = ""
): Field => ({
  name: "excludeDomains",
  providers,
  schema: texts(
    `Leave out ${noun} from these domains, such as example.com. ${NOT_TOGETHER} ${note}`.trim()
  ),
});

/** The `publishedAfter` input, a date. */
export const publishedAfter = (providers: readonly ProviderName[]): Field => ({
  name: "publishedAfter",
  providers,
  schema: date("Only pages published on or after this date, YYYY-MM-DD."),
});

/** The `publishedBefore` input, a date. */
export const publishedBefore = (providers: readonly ProviderName[]): Field => ({
  name: "publishedBefore",
  providers,
  schema: date("Only pages published before this date, YYYY-MM-DD."),
});

/** The providers whose adapters refuse recency with a date bound, as each one's API does. */
const RECENCY_REFUSERS = new Map<ProviderName, string>([
  ["brave", "Brave"],
  ["dataforseo", "DataForSEO"],
  ["firecrawl", "Firecrawl"],
  ["serpapi", "SerpApi"],
]);

/** Names the refusers among `providers`, so a model is told only what applies. */
const recencyNote = (providers: readonly ProviderName[]) => {
  const names = providers.flatMap((name) => {
    const label = RECENCY_REFUSERS.get(name);

    return label === undefined ? [] : [label];
  });

  if (names.length === 0) {
    return "";
  }

  const list =
    names.length === 1
      ? names.join("")
      : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;

  return ` ${list} ${names.length === 1 ? "refuses" : "refuse"} it together with publishedAfter or publishedBefore.`;
};

/**
 * `withHour` providers accept all five windows; `fromDay` providers have no
 * hour window. Two fields with one name, because the accepted values differ.
 */
export const recency = (
  withHour: readonly ProviderName[],
  fromDay: readonly ProviderName[]
): Field[] =>
  [
    {
      name: "recency",
      providers: withHour,
      schema: choice(
        `Only pages from the last hour, day, week, month or year.${recencyNote(withHour)}`,
        ["hour", "day", "week", "month", "year"]
      ),
    },
    {
      name: "recency",
      providers: fromDay,
      schema: choice(
        `Only pages from the last day, week, month or year.${recencyNote(fromDay)}`,
        ["day", "week", "month", "year"]
      ),
    },
  ].filter((field) => field.providers.length > 0);

/** The `country` input, a two-letter ISO code. `what` is the sentence's lead, such as "Search from". */
export const country = (
  providers: readonly ProviderName[],
  what = "Prefer results for"
): Field => ({
  name: "country",
  providers,
  schema: text(`${what} this country, as a two-letter ISO code such as GB.`, {
    pattern: "^[A-Za-z]{2}$",
  }),
});

/** The `language` input, an ISO 639-1 code. */
export const language = (providers: readonly ProviderName[]): Field => ({
  name: "language",
  providers,
  schema: text(
    "Prefer pages in this language, as an ISO 639-1 code such as en."
  ),
});

/** The `continueFrom` input: the `continuationId` of an earlier result. */
export const continueFrom = (providers: readonly ProviderName[]): Field => ({
  name: "continueFrom",
  providers,
  schema: text(
    "The continuationId of an earlier result, to ask a follow-up in the same thread instead of starting over."
  ),
});

/** The `schema` input, a JSON Schema object. Optional unless `required` is true. */
export const schemaField = (
  description: string,
  providers?: readonly ProviderName[],
  required = false
): Field => ({
  name: "schema",
  providers,
  required,
  schema: { description, type: "object" },
});

const CACHE =
  "Use a cached copy of the page if it is no older than this many seconds.";

/** Providers that can fetch fresh: 0 always does. */
export const maxAge = (providers: readonly ProviderName[]): Field => ({
  name: "maxAge",
  providers,
  schema: whole(`${CACHE} 0 always fetches a fresh copy.`, 0),
});

/** Parallel never fetches fresh: it refuses a maximum age under 600 seconds. */
export const maxAgeAtLeast600 = (): Field => ({
  name: "maxAge",
  providers: ["parallel"],
  schema: whole(
    `${CACHE} At least 600: Parallel cannot always fetch fresh.`,
    600
  ),
});

/** The `id` input of a monitor, required. */
export const monitorId: Field = {
  name: "id",
  required: true,
  schema: text("The monitor's id, from create_monitor or list_monitors."),
};

/** A condition for `find_entities`: a name and a description, as the `Condition` type has. */
export const condition = object(
  {
    description: text("The condition in plain words."),
    name: text("A short name for the condition."),
  },
  ["name", "description"]
);

/** The `stealth` input: a browser that hides automation and solves CAPTCHAs, for sites that block bots. */
export const stealth = (providers: readonly ProviderName[]): Field => ({
  name: "stealth",
  providers,
  schema: flag(
    "Use a stealth browser that hides automation and solves CAPTCHAs. Use when a site blocks or challenges the plain browser."
  ),
});

/** Total passage token budget across all results, split where bounds and prerequisites differ. */
export const maxTokens = (): Field[] => [
  {
    name: "maxTokens",
    providers: ["brave"],
    schema: whole(
      "Total token budget for all results' passages, 1024 to 32768. Requires content: true.",
      1024,
      32_768
    ),
  },
  {
    name: "maxTokens",
    providers: ["perplexity"],
    schema: whole("Total token budget for page content across all results.", 1),
  },
];

/** Per-result passage token cap, split where bounds and prerequisites differ. */
export const maxTokensPerResult = (): Field[] => [
  {
    name: "maxTokensPerResult",
    providers: ["brave"],
    schema: whole(
      "Token cap for one result's passages, 512 to 8192. Requires content: true.",
      512,
      8192
    ),
  },
  {
    name: "maxTokensPerResult",
    providers: ["perplexity"],
    schema: whole("Token cap for each result's page content.", 1),
  },
];

/** Per-result excerpt/passage character cap. */
export const maxCharsPerResult = (
  providers: readonly ProviderName[]
): Field => ({
  name: "maxCharsPerResult",
  providers,
  schema: whole(
    "Cap on the characters of passages or excerpts returned for each result.",
    1
  ),
});

/** Total excerpt/passage character cap across all results. */
export const maxCharsTotal = (providers: readonly ProviderName[]): Field => ({
  name: "maxCharsTotal",
  providers,
  schema: whole(
    "Cap on the characters of passages or excerpts returned across all results.",
    1
  ),
});

/** Per-page full text (`markdown`) character cap. */
export const maxContentChars = (providers: readonly ProviderName[]): Field => ({
  name: "maxContentChars",
  providers,
  schema: whole(
    "Cap on the characters of full page text returned for each page.",
    1
  ),
});

/** Tavily's passage count cap per source page. */
export const chunksPerSource = (maximum: number, note = ""): Field => ({
  name: "chunksPerSource",
  providers: ["tavily"],
  schema: whole(
    `Passages to return per page, 1 to ${maximum}. ${note}`.trim(),
    1,
    maximum
  ),
});
