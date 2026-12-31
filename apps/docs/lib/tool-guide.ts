export const TASK_GROUPS = [
  { id: "all", label: "All tasks" },
  { id: "find", label: "Find sources" },
  { id: "read", label: "Read and extract" },
  { id: "reason", label: "Answer and compare" },
  { id: "explore", label: "Explore and act" },
] as const;

type TaskGroup = Exclude<(typeof TASK_GROUPS)[number]["id"], "all">;

/** A provider to start with. `mode` is a literal option value, shown in mono;
 * `product` names the provider's own product, shown in plain graphite. */
export interface GuideChoice {
  name: string;
  mode?: string;
  product?: string;
}

export interface GuideTask {
  id: string;
  title: string;
  group: TaskGroup;
  /** List the primary method first. It leads the row and its Compare replay. */
  capabilities: string[];
  providers: string[];
  choices: GuideChoice[];
  why: string;
  docs: string;
}

export const GUIDE_TASKS: GuideTask[] = [
  {
    capabilities: ["search"],
    choices: [{ mode: "fast", name: "Parallel" }],
    docs: "/docs/capabilities",
    group: "find",
    id: "exact-source",
    providers: ["Parallel"],
    title: "Find an exact source",
    why: "Parallel put the official site in the top three on all five of our official-site searches.",
  },
  {
    capabilities: ["search"],
    choices: [
      { mode: "auto", name: "Exa" },
      { mode: "advanced", name: "Parallel" },
      { name: "Perplexity" },
    ],
    docs: "/docs/capabilities",
    group: "find",
    id: "broad-question",
    providers: ["Exa", "Parallel", "Perplexity"],
    title: "Find sources for a broad question",
    why: "Exa and Parallel rank by meaning. Perplexity combines keyword and semantic search, and you can cap the length of its snippets in tokens.",
  },
  {
    capabilities: ["search"],
    choices: [{ name: "Brave" }, { name: "SerpApi" }, { name: "DataForSEO" }],
    docs: "/docs/options",
    group: "find",
    id: "exact-keywords",
    providers: ["Brave", "SerpApi", "DataForSEO"],
    title: "Search by exact keywords",
    why: "Brave accepts keywords and search operators. Set content: true to get passages from each page, capped in tokens. SerpApi and DataForSEO return Google's own ranking, and DataForSEO also returns AI Overviews at a low cost per query.",
  },
  {
    capabilities: ["read", "readMany"],
    choices: [{ mode: "read", name: "Exa" }],
    docs: "/docs/results",
    group: "read",
    id: "known-page",
    providers: ["Exa"],
    title: "Read a known page",
    why: "Exa passed all 19 page reads in our test. Use readMany for a set of URLs.",
  },
  {
    capabilities: ["read"],
    choices: [
      { mode: "read", name: "Kernel" },
      { mode: "read", name: "Kitesurf" },
    ],
    docs: "/docs/capabilities",
    group: "read",
    id: "js-page",
    providers: ["Kernel", "Kitesurf"],
    title: "Read a JavaScript-rendered page",
    why: "Kernel and Kitesurf run JavaScript before reading the page. Kitesurf can wait for a CSS selector and return the links alongside the text.",
  },
  {
    capabilities: ["extract", "research"],
    choices: [
      { mode: "json", name: "Firecrawl" },
      { mode: "base", name: "Parallel", product: "Task" },
    ],
    docs: "/docs/structured-output",
    group: "read",
    id: "structured-fields",
    providers: ["Firecrawl", "Parallel"],
    title: "Extract structured fields",
    why: "Firecrawl extracted the DIY laptop's price in our test. Parallel can return sources for individual fields.",
  },
  {
    capabilities: ["product"],
    choices: [{ name: "Firecrawl" }, { name: "Zyte" }],
    docs: "/docs/results#product-extraction",
    group: "read",
    id: "product-details",
    providers: ["Firecrawl", "Zyte"],
    title: "Read product details",
    why: "Firecrawl reads published variant data. Zyte uses a model to extract the selected product and its specifications from the page.",
  },
  {
    capabilities: ["answer"],
    choices: [
      { mode: "fast", name: "Exa" },
      { mode: "low", name: "Parallel" },
    ],
    docs: "/docs/capabilities",
    group: "reason",
    id: "precise-answer",
    providers: ["Exa", "Parallel"],
    title: "Answer a precise question",
    why: "Exa answered our USB4 question in 1.25 seconds, the fastest of the three successful calls. Parallel lets you limit which sites are cited.",
  },
  {
    capabilities: ["research"],
    choices: [
      { mode: "low", name: "Exa", product: "Agent" },
      { mode: "base", name: "Parallel", product: "Task" },
    ],
    docs: "/docs/long-jobs",
    group: "reason",
    id: "compare-sources",
    providers: ["Exa", "Parallel"],
    title: "Compare a few sources",
    why: "Exa suits short comparisons. Parallel's Task quotes its source for each field.",
  },
  {
    capabilities: ["parse", "read"],
    choices: [
      { mode: "read", name: "Exa" },
      { mode: "parse", name: "Firecrawl" },
      { mode: "parse", name: "Reducto" },
    ],
    docs: "/docs/capabilities",
    group: "read",
    id: "pdf",
    providers: ["Exa", "Firecrawl", "Reducto", "LlamaParse"],
    title: "Read a PDF",
    why: "Read a PDF at a URL with Exa. Parse a local PDF with Firecrawl for Markdown, or use Reducto when you need word and table-cell coordinates. LlamaParse also returns word coordinates and can strip hidden text.",
  },
  {
    capabilities: ["map"],
    choices: [{ name: "Firecrawl" }],
    docs: "/docs/capabilities",
    group: "explore",
    id: "site-urls",
    providers: ["Firecrawl"],
    title: "Find pages within a site",
    why: "Firecrawl lists a site's URLs quickly, limited to the section you name.",
  },
  {
    capabilities: ["crawl"],
    choices: [{ name: "Firecrawl" }],
    docs: "/docs/long-jobs",
    group: "explore",
    id: "site-section",
    providers: ["Firecrawl"],
    title: "Collect pages from one section",
    why: "Firecrawl stays inside the paths, depth and page limit you set.",
  },
  {
    capabilities: ["browser", "act"],
    choices: [
      { name: "Firecrawl" },
      { name: "Browserbase" },
      { name: "Kernel" },
      { name: "Kitesurf" },
    ],
    docs: "/docs/monitors-and-browsers",
    group: "explore",
    id: "interactive-page",
    providers: ["Firecrawl", "Browserbase", "Kernel", "Kitesurf"],
    title: "Use an interactive page",
    why: "Use a browser when clicking or typing changes what the page shows. Kitesurf runs a single CDP script per call.",
  },
  {
    capabilities: ["read", "act"],
    choices: [{ name: "Kernel" }],
    docs: "/docs/best-images",
    group: "read",
    id: "page-images",
    providers: ["Kernel"],
    title: "Find a page's best images",
    why: "Kernel reads the page, and renders it in a browser when the HTML leaves no clear best image. Each result includes the largest known image URL. Check verified before using a rewritten URL.",
  },
  {
    capabilities: ["images"],
    choices: [{ name: "Brave" }, { name: "SerpApi" }, { name: "DataForSEO" }],
    docs: "/docs/capabilities",
    group: "find",
    id: "find-images",
    providers: ["Brave", "SerpApi", "DataForSEO"],
    title: "Find images",
    why: "All three return each image with the page it appears on.",
  },
  {
    capabilities: ["reverseImage"],
    choices: [
      { name: "SerpApi", product: "Google Lens" },
      { name: "DataForSEO", product: "Search by Image" },
    ],
    docs: "/docs/capabilities",
    group: "find",
    id: "image-source",
    providers: ["SerpApi", "DataForSEO"],
    title: "Find where an image appears",
    why: "Both return the pages that show an image. SerpApi answers in one call through Google Lens. DataForSEO runs Google Search by Image as a job you can resume.",
  },
  {
    capabilities: ["decide"],
    choices: [{ name: "Parallel" }, { name: "Perplexity" }],
    docs: "/docs/capabilities",
    group: "reason",
    id: "classify-facts",
    providers: ["Parallel", "Perplexity"],
    title: "Classify supplied facts",
    why: "Perplexity judges only the facts you give. Parallel also checks them against the live web and cites sources.",
  },
  {
    capabilities: ["discover"],
    choices: [{ name: "Parallel", product: "FindAll" }],
    docs: "/docs/capabilities",
    group: "find",
    id: "matching-entities",
    providers: ["Parallel"],
    title: "Find matching entities",
    why: "FindAll checks companies or products against your conditions. Keep the candidates with matched: true.",
  },
  {
    capabilities: ["monitor"],
    choices: [{ name: "Exa" }, { name: "Firecrawl" }, { name: "Parallel" }],
    docs: "/docs/monitors-and-browsers",
    group: "explore",
    id: "watch-changes",
    providers: ["Exa", "Firecrawl", "Parallel"],
    title: "Watch for changes",
    why: "Exa and Parallel watch a query. Firecrawl also watches specific pages.",
  },
  {
    capabilities: ["usage"],
    choices: [
      { name: "Firecrawl" },
      { name: "Tavily" },
      { name: "SerpApi" },
      { name: "DataForSEO" },
      { name: "Browserbase" },
    ],
    docs: "/docs/capabilities",
    group: "explore",
    id: "check-quota",
    providers: ["Firecrawl", "Tavily", "SerpApi", "DataForSEO", "Browserbase"],
    title: "Check credits",
    why: "Check the credits or balance you have left before you start a large job.",
  },
];

export const GUIDE_PROVIDERS = [
  ...new Set(GUIDE_TASKS.flatMap((task) => task.providers)),
].toSorted();

export const GUIDE_RULES = [
  {
    detail:
      "Search finds links. Read gets page text. Extract gets fields. Answer and research return an answer with its sources.",
    title: "Choose the output",
  },
  {
    detail:
      "Read a known page, map a site's URLs, crawl a section, parse a file, or use a browser when the page needs clicks.",
    title: "Choose how to reach the source",
  },
  {
    detail:
      "Use extract for fields on one page, answer for one question and research when the facts are spread across sources.",
    title: "Choose how much reasoning",
  },
  {
    detail:
      "Set page, depth and effort limits. Use the cheaper call when its result is good enough.",
    title: "Set the limits",
  },
];
