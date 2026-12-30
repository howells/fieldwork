export const guides = {
  bread: {
    description:
      "Where did the salt go? See which of six page readers returned every ingredient in a no-knead bread recipe, with the original checks and a TypeScript example.",
    href: "/benchmark/read/no-knead-bread",
    title: "A bread recipe read by six APIs",
  },
  "exa-tavily": {
    description:
      "See which API returned the official sites for five queries, compare median response times across 15 searches and try both in TypeScript.",
    href: "/compare/exa-vs-tavily",
    title: "Exa vs Tavily for web search",
  },
  extract: {
    description:
      "Extract named fields with Exa and Firecrawl, check missing prices and keep product variants separate. Includes a TypeScript example and a real laptop page.",
    href: "/guides/extract-structured-data",
    title: "Extract structured data in TypeScript",
  },
  "firecrawl-exa": {
    description:
      "See the search and reading tests Firecrawl and Exa passed, with timings, sample results, published prices and a TypeScript example.",
    href: "/compare/firecrawl-vs-exa",
    title: "Firecrawl vs Exa for search and page reading",
  },
  "firecrawl-tavily": {
    description:
      "Compare Firecrawl and Tavily on 15 searches and 19 page reads, including a recipe where neither returned the salt. See prices, timings and example code.",
    href: "/compare/firecrawl-vs-tavily",
    title: "Firecrawl vs Tavily for search and page reading",
  },
  index: {
    description:
      "Choose a web search API, set up MCP, find images or compare PDF parsers. Fourteen guides with TypeScript examples and results from saved tests.",
    href: "/guides",
    title: "Guides to web search, extraction and PDF APIs",
  },
  kew: {
    description:
      "Exa returned five links to kew.org and Tavily returned none. Inspect all nine providers’ results for the same Kew Gardens query and repeat the search.",
    href: "/benchmark/search/kew-gardens",
    title: "Kew Gardens search results from nine APIs",
  },
  lens: {
    description:
      "Use Google Lens through SerpApi to find pages that show the same picture or a similar one. Includes a TypeScript example and the fields each match returns.",
    href: "/guides/google-lens-api",
    title: "Google Lens API in TypeScript",
  },
  mcp: {
    description:
      "Connect Claude Code, Codex or Cursor to web search with one Exa key. Test search_web, add Tavily and Firecrawl, or host an MCP server for your agents.",
    href: "/docs/mcp-server",
    title: "Web search MCP for Claude Code, Codex and Cursor",
  },
  pdf: {
    description:
      "Compare LlamaParse, Reducto and Firecrawl on six test PDFs. Check text, table cells and bounding boxes, download the files and run the TypeScript example.",
    href: "/guides/compare-pdf-parsers",
    title: "PDF parser comparison on six documents",
  },
  reverse: {
    description:
      "Run a reverse image search with SerpApi and DataForSEO. Find copies, check cropped matches and follow a photo back to a page that credits its creator.",
    href: "/guides/reverse-image-search",
    title: "Reverse image search APIs in TypeScript",
  },
  search: {
    description:
      "Compare nine APIs on the same 15 queries. See which returned the official site, what a search costs, response times and how to run your own test.",
    href: "/guides/web-search-apis-for-ai-agents",
    title: "Nine web search APIs for AI agents",
  },
  "serpapi-dataforseo": {
    description:
      "Inspect the links returned by SerpApi and DataForSEO for a Tour de France query. Compare 15 searches, errors, costs and the options each API supports.",
    href: "/compare/serpapi-vs-dataforseo",
    title: "SerpApi vs DataForSEO for Google search",
  },
  switch: {
    description:
      "Move a TypeScript search from Tavily to Exa. Check which options carry over, catch unsupported ones before making a request and use both providers together.",
    href: "/guides/switch-search-providers",
    title: "Switch search providers in TypeScript",
  },
  train: {
    description:
      "Three parsers found 11:58 in a railway timetable. See which two located the right cell, how we scored each box and how to repeat the test.",
    href: "/benchmark/pdf/alpine-rail",
    title: "PDF table extraction and bounding boxes at 11:58",
  },
};
