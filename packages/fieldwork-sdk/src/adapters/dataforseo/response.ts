// Lenient response schemas for DataForSEO v3 API envelopes and results.
// Built strictly from ../../parse.js blocks so an added, removed or retyped
// provider field never makes a working call throw.

import type * as z from "zod/mini";

import {
  arrayOf,
  looseObject,
  optionalNumber,
  optionalObject,
  optionalScalar,
  optionalString,
  withOriginal,
} from "../../parse.js";

const RatingBlock = optionalObject({
  value: optionalNumber,
  votes_count: optionalNumber,
});

const PriceBlock = optionalObject({
  currency: optionalString,
  current: optionalScalar,
  displayed_price: optionalString,
});

const NestedImageElement = looseObject({
  alt: optionalString,
  image_url: optionalString,
  title: optionalString,
  type: optionalString,
  url: optionalString,
});

/** One SERP item across organic, ai_overview, news_search, images_search and search_by_image. */
export const SerpItem = looseObject({
  alt: optionalString,
  description: optionalString,
  domain: optionalString,
  encoded_url: optionalString,
  image_url: optionalString,
  images: arrayOf(NestedImageElement),
  items: arrayOf(NestedImageElement),
  markdown: optionalString,
  price: PriceBlock,
  rating: RatingBlock,
  snippet: optionalString,
  source_url: optionalString,
  subtitle: optionalString,
  time_published: optionalString,
  timestamp: optionalString,
  title: optionalString,
  type: optionalString,
  url: optionalString,
  website_name: optionalString,
});

/** Parsed SERP item type. */
export type SerpItemBlock = z.output<typeof SerpItem>;

/** One source citation inside ChatGPT or Gemini LLM scraper responses. */
export const LlmSource = looseObject({
  domain: optionalString,
  snippet: optionalString,
  source_name: optionalString,
  title: optionalString,
  url: optionalString,
});

/** Parsed LLM scraper citation source. */
export type LlmSourceBlock = z.output<typeof LlmSource>;

/** One entry in `task.result[]` for SERP and LLM scraper endpoints. */
export const TaskResult = looseObject({
  items: arrayOf(SerpItem),
  markdown: optionalString,
  sources: arrayOf(LlmSource),
});

/** Parsed task result block. */
export type TaskResultBlock = z.output<typeof TaskResult>;

/** One entry in `tasks[]` of a DataForSEO v3 response. */
export const Task = looseObject({
  cost: optionalNumber,
  id: withOriginal(optionalString),
  result: arrayOf(TaskResult),
  status_code: optionalNumber,
  status_message: optionalString,
});

/** Parsed DataForSEO task envelope. */
export type TaskBlock = z.output<typeof Task>;

/** Standard DataForSEO v3 top-level response envelope. */
export const EnvelopeResponse = looseObject({
  cost: optionalNumber,
  status_code: optionalNumber,
  status_message: optionalString,
  tasks: arrayOf(Task),
});

/** Parsed top-level DataForSEO v3 response envelope. */
export type EnvelopeBody = z.output<typeof EnvelopeResponse>;

const DayStats = looseObject({
  total: optionalNumber,
  total_ai_optimization: optionalNumber,
  total_app_data: optionalNumber,
  total_backlinks: optionalNumber,
  total_business_data: optionalNumber,
  total_content_analysis: optionalNumber,
  total_dataforseo_labs: optionalNumber,
  total_domain_analytics: optionalNumber,
  total_keywords_data: optionalNumber,
  total_merchant: optionalNumber,
  total_on_page: optionalNumber,
  total_serp: optionalNumber,
});

const UserDataResult = looseObject({
  money: looseObject({
    balance: optionalNumber,
    statistics: looseObject({
      day: DayStats,
    }),
    total: optionalNumber,
  }),
});

const UserDataTask = looseObject({
  cost: optionalNumber,
  id: optionalString,
  result: arrayOf(UserDataResult),
  status_code: optionalNumber,
  status_message: optionalString,
});

/** Response envelope for `GET /v3/appendix/user_data`. */
export const UserDataResponse = looseObject({
  cost: optionalNumber,
  status_code: optionalNumber,
  status_message: optionalString,
  tasks: arrayOf(UserDataTask),
});

/** Parsed `user_data` response envelope. */
export type UserDataBody = z.output<typeof UserDataResponse>;
