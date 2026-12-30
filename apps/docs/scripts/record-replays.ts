/**
 * Records authentic, live provider responses and wall-clock timings for the
 * prerecorded replay comparator in `apps/docs/data/replays/`.
 *
 * Run manually with real provider keys in the repo root `.env.local`:
 *   node apps/docs/scripts/record-replays.ts [capability...]
 *
 * Never runs in CI or `pnpm test`.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import type {
  Answer,
  Decisions,
  Extraction,
  ImageSearch,
  Page,
  ParsedDocument,
  Research,
  SearchResponse,
  SiteMap,
} from "@howells/fieldwork-sdk";
import { fieldwork } from "@howells/fieldwork-sdk";
import { brave } from "@howells/fieldwork-sdk/brave";
import { browserbase } from "@howells/fieldwork-sdk/browserbase";
import { exa } from "@howells/fieldwork-sdk/exa";
import { firecrawl } from "@howells/fieldwork-sdk/firecrawl";
import { kernel } from "@howells/fieldwork-sdk/kernel";
import { llamaparse } from "@howells/fieldwork-sdk/llamaparse";
import { parallel } from "@howells/fieldwork-sdk/parallel";
import { perplexity } from "@howells/fieldwork-sdk/perplexity";
import { reducto } from "@howells/fieldwork-sdk/reducto";
import { serpapi } from "@howells/fieldwork-sdk/serpapi";
import { tavily } from "@howells/fieldwork-sdk/tavily";

import type { ReplayCapability, ReplayFixture } from "../lib/replay-types";
import { REPLAY_CAPABILITIES } from "../lib/replay-types";
import {
  OUT_DIR,
  REPO_ROOT,
  assertNoSecrets,
  runCapability,
} from "./record-replays-helpers";
import {
  DECIDE_CONTEXT,
  DECIDE_QUESTIONS,
  EXTRACT_SCHEMA,
  shapeAnswer,
  shapeDecide,
  shapeExtract,
  shapeImages,
  shapeMap,
  shapePage,
  shapeParse,
  shapeResearch,
  shapeSearch,
} from "./record-replays-shapers";

const SEARCH_QUERY = "Framework Laptop 13 AMD Ryzen AI 300 USB4 ports";
const READ_URL = "https://frame.work/laptop13";

const ANSWER_QUESTION =
  "Which ports on the Framework Laptop 13 (AMD Ryzen AI 300) support USB4 and DisplayPort?";

const RESEARCH_QUESTION =
  "Compare the Framework Laptop 13 (AMD Ryzen AI 300) and ThinkPad X1 Carbon Gen 13 on port selection, repairability, and battery replacement cost.";

const IMAGES_QUERY = "Framework Laptop 13 mainboard";

const TEST_PDF = path.join(
  REPO_ROOT,
  "packages/fieldwork-sdk/tests/live/fixtures/test-document.pdf"
);

const recordSearch = async () =>
  await runCapability<SearchResponse>({
    allProviders: [
      "exa",
      "firecrawl",
      "tavily",
      "parallel",
      "perplexity",
      "brave",
      "serpapi",
      "browserbase",
    ],
    capability: "search",
    codeSnippet: `const { results } = await web.search(\n  "${SEARCH_QUERY}",\n  { limit: 5 }\n);`,
    defaultSpeed: 1,
    label: "search",
    requestSummary: SEARCH_QUERY,
    summary: "Pages that answer a query",
    tasks: [
      {
        call: async (f) =>
          await fieldwork({ adapter: exa({ fetch: f }) }).search(SEARCH_QUERY, {
            limit: 5,
          }),
        id: "exa",
        shape: shapeSearch,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: firecrawl({ fetch: f }) }).search(
            SEARCH_QUERY,
            {
              limit: 5,
            }
          ),
        id: "firecrawl",
        shape: shapeSearch,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: tavily({ fetch: f }) }).search(
            SEARCH_QUERY,
            {
              limit: 5,
            }
          ),
        id: "tavily",
        shape: shapeSearch,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: parallel({ fetch: f }) }).search(
            SEARCH_QUERY,
            {
              limit: 5,
            }
          ),
        id: "parallel",
        shape: shapeSearch,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: perplexity({ fetch: f }) }).search(
            SEARCH_QUERY,
            { limit: 5 }
          ),
        id: "perplexity",
        shape: shapeSearch,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: brave({ fetch: f }) }).search(
            SEARCH_QUERY,
            {
              limit: 5,
            }
          ),
        id: "brave",
        shape: shapeSearch,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: serpapi({ fetch: f }) }).search(
            SEARCH_QUERY
          ),
        id: "serpapi",
        optionsNote: 'engine: "google"',
        shape: shapeSearch,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: browserbase({ fetch: f }) }).search(
            SEARCH_QUERY,
            { limit: 5 }
          ),
        id: "browserbase",
        shape: shapeSearch,
      },
    ],
  });

const recordRead = async () =>
  await runCapability<Page>({
    allProviders: [
      "exa",
      "firecrawl",
      "tavily",
      "parallel",
      "browserbase",
      "kernel",
    ],
    capability: "read",
    codeSnippet: `const page = await web.read("${READ_URL}");`,
    defaultSpeed: 1,
    label: "read",
    requestSummary: READ_URL,
    summary: "A page as Markdown",
    tasks: [
      {
        call: async (f) =>
          await fieldwork({ adapter: exa({ fetch: f }) }).read(READ_URL),
        id: "exa",
        shape: shapePage,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: firecrawl({ fetch: f }) }).read(READ_URL),
        id: "firecrawl",
        shape: shapePage,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: tavily({ fetch: f }) }).read(READ_URL),
        id: "tavily",
        shape: shapePage,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: parallel({ fetch: f }) }).read(READ_URL),
        id: "parallel",
        shape: shapePage,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: browserbase({ fetch: f }) }).read(
            READ_URL
          ),
        id: "browserbase",
        shape: shapePage,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: kernel({ fetch: f }) }).read(READ_URL, {
            timeout: 120_000,
          }),
        id: "kernel",
        optionsNote: "renders JS in headless Chromium",
        shape: shapePage,
      },
    ],
  });

const recordExtract = async () =>
  await runCapability<Extraction<unknown>>({
    allProviders: ["exa", "firecrawl", "parallel"],
    capability: "extract",
    codeSnippet: `const { data, fields } = await web.extract("${READ_URL}", {\n  schema: laptopSpecsSchema,\n});`,
    defaultSpeed: 1,
    label: "extract",
    requestSummary: `${READ_URL} → 5 spec fields`,
    summary: "Named values from a page, by schema",
    tasks: [
      {
        call: async (f) =>
          await fieldwork({ adapter: exa({ fetch: f }) }).extract(READ_URL, {
            schema: EXTRACT_SCHEMA,
          }),
        id: "exa",
        shape: shapeExtract,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: firecrawl({ fetch: f }) }).extract(
            READ_URL,
            { schema: EXTRACT_SCHEMA }
          ),
        id: "firecrawl",
        shape: shapeExtract,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: parallel({ fetch: f }) }).extract(
            READ_URL,
            {
              processor: "lite",
              schema: EXTRACT_SCHEMA,
            }
          ),
        id: "parallel",
        optionsNote: 'processor: "lite"',
        shape: shapeExtract,
      },
    ],
  });

const recordAnswer = async () =>
  await runCapability<Answer<unknown>>({
    allProviders: ["exa", "tavily", "parallel", "perplexity", "brave"],
    capability: "answer",
    codeSnippet: `const reply = await web.answer(\n  "${ANSWER_QUESTION}"\n);`,
    defaultSpeed: 1,
    label: "answer",
    requestSummary: ANSWER_QUESTION,
    summary: "A cited answer, in one call",
    tasks: [
      {
        call: async (f) =>
          await fieldwork({ adapter: exa({ fetch: f }) }).answer(
            ANSWER_QUESTION
          ),
        id: "exa",
        shape: shapeAnswer,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: tavily({ fetch: f }) }).answer(
            ANSWER_QUESTION
          ),
        id: "tavily",
        shape: shapeAnswer,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: parallel({ fetch: f }) }).answer(
            ANSWER_QUESTION,
            { effort: "low" }
          ),
        id: "parallel",
        optionsNote: 'effort: "low"',
        shape: shapeAnswer,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: perplexity({ fetch: f }) }).answer(
            ANSWER_QUESTION
          ),
        id: "perplexity",
        shape: shapeAnswer,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: brave({ fetch: f }) }).answer(
            ANSWER_QUESTION,
            {
              model: "brave",
            }
          ),
        id: "brave",
        optionsNote: 'model: "brave"',
        shape: shapeAnswer,
      },
    ],
  });

const recordResearch = async () =>
  await runCapability<Research<unknown>>({
    allProviders: ["exa", "firecrawl", "tavily", "parallel", "perplexity"],
    capability: "research",
    codeSnippet: `const report = await web.research(\n  "${RESEARCH_QUESTION}"\n);`,
    defaultSpeed: 5,
    label: "research",
    requestSummary: RESEARCH_QUESTION,
    summary: "A long research job you can resume",
    tasks: [
      {
        call: async (f) =>
          await fieldwork({ adapter: exa({ fetch: f }) }).research(
            RESEARCH_QUESTION,
            { effort: "minimal", interval: 1500, timeout: 180_000 }
          ),
        id: "exa",
        optionsNote: 'effort: "minimal"',
        shape: shapeResearch,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: firecrawl({ fetch: f }) }).research(
            RESEARCH_QUESTION,
            { interval: 1500, maxCredits: 60, timeout: 180_000 }
          ),
        id: "firecrawl",
        optionsNote: "maxCredits: 60",
        shape: shapeResearch,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: tavily({ fetch: f }) }).research(
            RESEARCH_QUESTION,
            {
              interval: 1500,
              model: "mini",
              outputLength: "short",
              timeout: 180_000,
            }
          ),
        id: "tavily",
        optionsNote: 'model: "mini"',
        shape: shapeResearch,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: parallel({ fetch: f }) }).research(
            RESEARCH_QUESTION,
            { interval: 1500, processor: "lite", timeout: 180_000 }
          ),
        id: "parallel",
        optionsNote: 'processor: "lite"',
        shape: shapeResearch,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: perplexity({ fetch: f }) }).research(
            RESEARCH_QUESTION,
            { timeout: 180_000 }
          ),
        id: "perplexity",
        shape: shapeResearch,
      },
    ],
  });

const recordImages = async () =>
  await runCapability<ImageSearch>({
    allProviders: ["firecrawl", "tavily", "parallel", "brave", "serpapi"],
    capability: "images",
    codeSnippet: `const { results } = await web.images("${IMAGES_QUERY}");`,
    defaultSpeed: 1,
    label: "images",
    requestSummary: IMAGES_QUERY,
    summary: "Images for a query",
    tasks: [
      {
        call: async (f) =>
          await fieldwork({ adapter: firecrawl({ fetch: f }) }).images(
            IMAGES_QUERY,
            {
              limit: 6,
            }
          ),
        id: "firecrawl",
        optionsNote: "limit: 6",
        shape: shapeImages,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: tavily({ fetch: f }) }).images(
            IMAGES_QUERY
          ),
        id: "tavily",
        shape: shapeImages,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: parallel({ fetch: f }) }).images(
            IMAGES_QUERY,
            {
              limit: 6,
              mode: "fast",
            }
          ),
        id: "parallel",
        optionsNote: 'mode: "fast", limit: 6',
        shape: shapeImages,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: brave({ fetch: f }) }).images(
            IMAGES_QUERY,
            {
              limit: 6,
            }
          ),
        id: "brave",
        optionsNote: "limit: 6",
        shape: shapeImages,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: serpapi({ fetch: f }) }).images(
            IMAGES_QUERY
          ),
        id: "serpapi",
        shape: shapeImages,
      },
    ],
  });

const recordMap = async () =>
  await runCapability<SiteMap>({
    allProviders: ["firecrawl", "tavily"],
    capability: "map",
    codeSnippet: `const { links } = await web.map("https://frame.work", { limit: 25 });`,
    defaultSpeed: 1,
    label: "map",
    requestSummary: "https://frame.work (limit: 25)",
    summary: "Every URL on a site",
    tasks: [
      {
        call: async (f) =>
          await fieldwork({ adapter: firecrawl({ fetch: f }) }).map(
            "https://frame.work",
            { limit: 25 }
          ),
        id: "firecrawl",
        optionsNote: "limit: 25",
        shape: shapeMap,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: tavily({ fetch: f }) }).map(
            "https://frame.work",
            { limit: 25, maxDepth: 1 }
          ),
        id: "tavily",
        optionsNote: "limit: 25, maxDepth: 1",
        shape: shapeMap,
      },
    ],
  });

const recordParse = async () => {
  const pdfBytes = readFileSync(TEST_PDF);
  const doc = { data: pdfBytes, name: "test-document.pdf" };

  return await runCapability<ParsedDocument>({
    allProviders: ["firecrawl", "llamaparse", "reducto"],
    capability: "parse",
    codeSnippet: "const doc = await web.parse(file);",
    defaultSpeed: 1,
    label: "parse",
    requestSummary: "test-document.pdf (Markdown + layout boxes)",
    summary: "A PDF or document as Markdown",
    tasks: [
      {
        call: async (f) =>
          await fieldwork({ adapter: firecrawl({ fetch: f }) }).parse(doc, {
            blocks: true,
          }),
        id: "firecrawl",
        optionsNote: "blocks: true",
        shape: shapeParse,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: llamaparse({ fetch: f }) }).parse(doc, {
            tier: "cost_effective",
            wordBoxes: true,
          }),
        id: "llamaparse",
        optionsNote: 'tier: "cost_effective", wordBoxes: true',
        shape: shapeParse,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: reducto({ fetch: f }) }).parse(doc, {
            wordBoxes: true,
          }),
        id: "reducto",
        optionsNote: "wordBoxes: true",
        shape: shapeParse,
      },
    ],
  });
};

const recordDecide = async () =>
  await runCapability<Decisions>({
    allProviders: ["parallel", "perplexity"],
    capability: "decide",
    codeSnippet: `const { answers, citations } = await web.decide(\n  context,\n  { supportsUsb4, repairability, portFlexibility }\n);`,
    defaultSpeed: 1,
    label: "decide",
    requestSummary: "3 closed questions (yes/no, choice, 1–5 rubric)",
    summary: "Closed questions, answered with probabilities",
    tasks: [
      {
        call: async (f) =>
          await fieldwork({ adapter: parallel({ fetch: f }) }).decide(
            DECIDE_CONTEXT,
            DECIDE_QUESTIONS
          ),
        id: "parallel",
        optionsNote: "live-web grounded",
        shape: shapeDecide,
      },
      {
        call: async (f) =>
          await fieldwork({ adapter: perplexity({ fetch: f }) }).decide(
            DECIDE_CONTEXT,
            DECIDE_QUESTIONS,
            { model: "pplx-decider-flash-v1.3" }
          ),
        id: "perplexity",
        optionsNote: "pure context, no web search",
        shape: shapeDecide,
      },
    ],
  });

const RECORDERS: Record<ReplayCapability, () => Promise<ReplayFixture>> = {
  answer: recordAnswer,
  decide: recordDecide,
  extract: recordExtract,
  images: recordImages,
  map: recordMap,
  parse: recordParse,
  read: recordRead,
  research: recordResearch,
  search: recordSearch,
};

const isReplayCapability = (arg: string): arg is ReplayCapability =>
  REPLAY_CAPABILITIES.some((cap) => cap === arg);

const rawArgs = process.argv.slice(2);

for (const arg of rawArgs) {
  if (!isReplayCapability(arg)) {
    throw new Error(`Unknown capability: ${arg}`);
  }
}

const targets: readonly ReplayCapability[] =
  rawArgs.length > 0 ? rawArgs.filter(isReplayCapability) : REPLAY_CAPABILITIES;

mkdirSync(OUT_DIR, { recursive: true });

const recordSequential = async (
  capabilities: readonly ReplayCapability[],
  index: number
): Promise<void> => {
  const capability = capabilities[index];

  if (capability === undefined) {
    return;
  }

  const fixture = await RECORDERS[capability]();
  const json = `${JSON.stringify(fixture, null, 2)}\n`;
  assertNoSecrets(json, capability);
  const outPath = path.join(OUT_DIR, `${capability}.json`);
  writeFileSync(outPath, json, "utf-8");
  console.log(`Wrote ${path.relative(REPO_ROOT, outPath)}`);
  await recordSequential(capabilities, index + 1);
};

await recordSequential(targets, 0);
