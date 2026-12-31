// A sample request body for each tool the hosted gateway serves, without
// `provider`. openapi.ts names one and puts the body in the API description.

import type { JsonObject } from "@howells/fieldwork-sdk";

const PAGE = "https://frame.work/laptop13";

const BODIES = {
  answer_question: { question: "Does the Framework Laptop 13 support USB4?" },
  check_usage: {},
  crawl_site: { limit: 5, url: "https://frame.work" },
  extract_values: {
    schema: {
      properties: { startingPrice: { type: "string" } },
      required: ["startingPrice"],
      type: "object",
    },
    url: PAGE,
  },
  find_entities: {
    conditions: [
      {
        description: "The company sells laptops with replaceable batteries.",
        name: "replaceable_battery",
      },
    ],
    entityType: "companies",
    objective: "Find companies that make repairable laptops.",
  },
  find_images: { limit: 3, url: PAGE },
  make_decisions: {
    context: "The laptop has four USB-C ports and a user-replaceable battery.",
    questions: {
      replaceableBattery: {
        question: "Can the owner replace the battery?",
        type: "yesno",
      },
    },
  },
  map_site: { limit: 10, url: "https://frame.work" },
  parse_document: {
    // <h1>Opening hours</h1><p>Daily, 10am to 4pm</p>
    contentBase64:
      "PGgxPk9wZW5pbmcgaG91cnM8L2gxPjxwPkRhaWx5LCAxMGFtIHRvIDRwbTwvcD4=",
    name: "hours.html",
  },
  read_page: { url: PAGE },
  read_pages: {
    urls: [
      PAGE,
      "https://frame.work/blog/192gb-framework-desktop-open-for-pre-order",
    ],
  },
  read_product: { url: PAGE },
  research_question: {
    question: "Which repairable laptops support USB4?",
  },
  search_by_image: {
    imageUrl:
      "https://valkyrie.cdn.ifixit.com/media/2023/05/16104109/Framework_13-thumb.jpg",
  },
  search_images: { query: "Framework Laptop 13 mainboard" },
  search_web: { limit: 5, query: "Kew Gardens opening times" },
} satisfies Record<string, JsonObject>;

/** Each sample body, by tool name. */
export const EXAMPLES: ReadonlyMap<string, JsonObject> = new Map(
  Object.entries<JsonObject>(BODIES)
);
