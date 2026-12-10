import type { Assertion, SearchCase, SearchFilters } from "../types.ts";

const navigation = (id: string, query: string, host: string): SearchCase => ({
  archetype: "navigational",
  assertions: [{ host, k: 3, type: "hostInTopK" }],
  id,
  limit: 5,
  options: {},
  query,
  suite: "search",
});

const topical = (
  id: string,
  archetype: "exact-keyword" | "semantic",
  query: string,
  texts: string[]
): SearchCase => ({
  archetype,
  assertions: [
    { count: 3, type: "minResults" },
    { texts, type: "textContainsAny" },
  ],
  id,
  limit: 5,
  options: {},
  query,
  suite: "search",
});

const filtered = (
  id: string,
  query: string,
  options: SearchFilters,
  assertions: Assertion[]
): SearchCase => ({
  archetype: "filtered",
  assertions,
  id,
  limit: 5,
  options,
  query,
  suite: "search",
});

export const SEARCH_CASES: readonly SearchCase[] = [
  navigation(
    "s-nav-01",
    "Kew Gardens Royal Botanic Gardens visiting hours tickets",
    "kew.org"
  ),
  navigation("s-nav-02", "Tour de France official route stages", "letour.fr"),
  navigation(
    "s-nav-03",
    "Criterion Collection spine 1 Grand Illusion",
    "criterion.com"
  ),
  navigation(
    "s-nav-04",
    "Serious Eats Kenji crisp roast potatoes recipe",
    "seriouseats.com"
  ),
  navigation(
    "s-nav-05",
    "NASA Voyager 1 current distance from Earth",
    "nasa.gov"
  ),
  topical(
    "s-kw-01",
    "exact-keyword",
    '"Shipping Forecast" "Dogger" "Fisher" "German Bight"',
    ["Dogger", "Fisher"]
  ),
  topical(
    "s-kw-02",
    "exact-keyword",
    '"Maillard reaction" temperature Celsius browning',
    ["140", "150", "amino", "sugar"]
  ),
  topical(
    "s-kw-03",
    "exact-keyword",
    '"Cacio e Pepe" starch water emulsion physics',
    ["starch", "pecorino", "cheese"]
  ),
  topical(
    "s-kw-04",
    "exact-keyword",
    '"Great Green Wall" Sahel hectares restored',
    ["Sahel", "hectares", "km"]
  ),
  topical(
    "s-kw-05",
    "exact-keyword",
    '"Svalbard Global Seed Vault" capacity samples',
    ["Svalbard", "seed"]
  ),
  topical(
    "s-sem-01",
    "semantic",
    "why sourdough fermentation lowers bread glycemic index compared to commercial yeast",
    ["lactic", "acid", "fermentation"]
  ),
  topical(
    "s-sem-02",
    "semantic",
    "how Japanese bullet trains reduce sonic boom noise when entering tunnels",
    ["kingfisher", "nose", "tunnel"]
  ),
  topical(
    "s-sem-03",
    "semantic",
    "why Stradivarius violins sound different wood density varnish theories",
    ["wood", "varnish", "Stradivari"]
  ),
  topical(
    "s-sem-04",
    "semantic",
    "what causes bioluminescent phytoplankton blooms along coastlines at night",
    ["dinoflagellate", "luciferin", "phytoplankton"]
  ),
  topical(
    "s-sem-05",
    "semantic",
    "how congestion pricing changed traffic volume and transit ridership in Stockholm",
    ["Stockholm", "traffic"]
  ),
  filtered(
    "s-flt-01",
    "high speed rail Europe night trains",
    {
      includeDomains: [
        "theguardian.com",
        "bbc.com",
        "bbc.co.uk",
        "reuters.com",
      ],
    },
    [
      {
        hosts: ["theguardian.com", "bbc.com", "bbc.co.uk", "reuters.com"],
        type: "allHostsIn",
      },
    ]
  ),
  filtered(
    "s-flt-02",
    "espresso extraction yield refractometer",
    {
      excludeDomains: ["reddit.com", "pinterest.com", "quora.com"],
    },
    [{ hosts: ["reddit.com", "pinterest.com", "quora.com"], type: "noHostsIn" }]
  ),
  filtered(
    "s-flt-03",
    "UNESCO World Heritage new sites added",
    {
      publishedAfter: "2025-01-01",
    },
    [{ date: "2025-01-01", type: "publishedAfter" }]
  ),
  filtered("s-flt-04", "best ramen Tokyo neighbourhoods", { country: "JP" }, [
    { count: 3, type: "minResults" },
    { texts: ["Tokyo", "ramen"], type: "textContainsAny" },
  ]),
  filtered(
    "s-flt-05",
    "recette tarte tatin pommes caramel",
    { country: "FR", language: "fr" },
    [
      { count: 3, type: "minResults" },
      {
        texts: ["pommes", "caramel", "sucre", "tarte"],
        type: "textContainsAny",
      },
    ]
  ),
];
