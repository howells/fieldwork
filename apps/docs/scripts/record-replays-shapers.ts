import type {
  Answer,
  DecisionQuestion,
  Decisions,
  Extraction,
  ImageSearch,
  Page,
  ParsedDocument,
  Research,
  SearchResponse,
  SiteMap,
} from "@howells/fieldwork-sdk";

import type { ShapedPayload } from "./record-replays-helpers.ts";
import { truncateText, wordCount } from "./record-replays-helpers.ts";

export const EXTRACT_SCHEMA = {
  properties: {
    display: {
      description: "Display diagonal size and aspect ratio or resolution",
      type: "string",
    },
    expansionCards: {
      description: "Number of modular Expansion Card slots",
      type: "string",
    },
    maxMemory: {
      description: "Maximum supported RAM or memory type",
      type: "string",
    },
    productName: {
      description: "Official product name",
      type: "string",
    },
    startingPrice: {
      description: "Starting price shown on the page with currency",
      type: "string",
    },
  },
  required: ["productName"],
  type: "object",
};

interface ShapedSearchItem {
  author?: string;
  kind?: string;
  publishedAt?: string;
  score?: number;
  snippet?: string;
  title?: string;
  url: string;
}

interface ShapedSearchResult {
  answer?: string;
  results: ShapedSearchItem[];
}

export const shapeSearch = (response: SearchResponse): ShapedPayload => {
  const results = response.results.slice(0, 5).map((item): ShapedSearchItem => {
    const out: ShapedSearchItem = { url: item.url };

    if (item.author !== undefined) {
      out.author = item.author;
    }

    if (item.kind !== undefined) {
      out.kind = item.kind;
    }

    if (item.publishedAt !== undefined) {
      out.publishedAt = item.publishedAt;
    }

    if (item.score !== undefined) {
      out.score = item.score;
    }

    const snippet = truncateText(item.snippet, 260);

    if (snippet !== undefined) {
      out.snippet = snippet;
    }

    if (item.title !== undefined) {
      out.title = item.title;
    }

    return out;
  });

  const withDates = response.results.filter(
    (item) => item.publishedAt !== undefined
  ).length;

  const withSnippets = response.results.filter(
    (item) => (item.snippet ?? "").trim().length > 0
  ).length;

  const avgSnippetChars =
    withSnippets === 0
      ? 0
      : Math.round(
          response.results.reduce(
            (sum, item) => sum + (item.snippet?.length ?? 0),
            0
          ) / withSnippets
        );

  const result: ShapedSearchResult = { results };
  const answer = truncateText(response.answer, 400);

  if (answer !== undefined) {
    result.answer = answer;
  }

  return {
    meta: response.meta,
    raw: response.raw,
    result,
    stats: {
      avgSnippetChars,
      hasAnswer: response.answer !== undefined,
      results: response.results.length,
      withDates,
    },
  };
};

interface ShapedPageResult {
  description?: string;
  image?: string;
  language?: string;
  markdown?: string;
  statusCode?: number;
  title?: string;
  url: string;
}

export const shapePage = (page: Page): ShapedPayload => {
  const markdown = page.markdown ?? "";
  const headings = (markdown.match(/^#{1,6}\s+.+$/gmu) ?? []).length;
  const result: ShapedPageResult = { url: page.url };
  const description = truncateText(page.description, 240);

  if (description !== undefined) {
    result.description = description;
  }

  if (page.image !== undefined) {
    result.image = page.image;
  }

  if (page.language !== undefined) {
    result.language = page.language;
  }

  const truncatedMarkdown = truncateText(markdown, 3600);

  if (truncatedMarkdown !== undefined) {
    result.markdown = truncatedMarkdown;
  }

  if (page.statusCode !== undefined) {
    result.statusCode = page.statusCode;
  }

  if (page.title !== undefined) {
    result.title = page.title;
  }

  const baseStats = {
    chars: markdown.length,
    headings,
    images: page.images?.length ?? (page.image === undefined ? 0 : 1),
    links: page.links?.length ?? 0,
    words: wordCount(markdown),
  };

  return {
    meta: page.meta,
    raw: page.raw,
    result,
    stats:
      page.statusCode === undefined
        ? baseStats
        : { ...baseStats, statusCode: page.statusCode },
  };
};

interface ShapedCitation {
  excerpts?: string[];
  title?: string;
  url: string;
}

interface ShapedExtractField {
  citations: ShapedCitation[];
  confidence?: string | number;
  field: string;
  reasoning?: string;
}

const mapCitation = (
  cit: { excerpts?: string[]; title?: string; url: string },
  maxChars: number
): ShapedCitation => {
  const out: ShapedCitation = { url: cit.url };

  if (cit.excerpts !== undefined) {
    out.excerpts = cit.excerpts
      .slice(0, 1)
      .map((excerpt) => truncateText(excerpt, maxChars) ?? "");
  }

  if (cit.title !== undefined) {
    out.title = cit.title;
  }

  return out;
};

interface ShapedExtractResult {
  data: object;
  fields?: ShapedExtractField[];
}

export const shapeExtract = (
  extraction: Extraction<unknown>
): ShapedPayload => {
  const data = extraction.data instanceof Object ? extraction.data : {};

  const populated = Object.values(data).filter(
    (val) => val !== undefined && val !== null && String(val).trim() !== ""
  ).length;

  const result: ShapedExtractResult = { data };

  if (extraction.fields !== undefined) {
    result.fields = extraction.fields.map((field): ShapedExtractField => {
      const out: ShapedExtractField = {
        citations: field.citations
          .slice(0, 2)
          .map((cit) => mapCitation(cit, 180)),
        field: field.field,
      };

      if (field.confidence !== undefined) {
        out.confidence = field.confidence;
      }

      const reasoning = truncateText(field.reasoning, 180);

      if (reasoning !== undefined) {
        out.reasoning = reasoning;
      }

      return out;
    });
  }

  return {
    meta: extraction.meta,
    raw: extraction.raw,
    result,
    stats: {
      citedFields: extraction.fields?.length ?? 0,
      fieldsFilled: populated,
      fieldsTotal: Object.keys(EXTRACT_SCHEMA.properties).length,
    },
  };
};

export const shapeAnswer = (answer: Answer<unknown>): ShapedPayload => ({
  meta: answer.meta,
  raw: answer.raw,
  result: {
    answer: truncateText(answer.answer, 2000),
    citations: answer.citations.slice(0, 8).map((cit) => mapCitation(cit, 160)),
    hasContinuation: answer.continuationId !== undefined,
  },
  stats: {
    citations: answer.citations.length,
    hasContinuation: answer.continuationId !== undefined,
    words: wordCount(answer.answer),
  },
});

interface ShapedSource {
  title?: string;
  url: string;
}

interface ShapedResearchResult {
  output?: string;
  retrievedCount: number;
  sources: ShapedSource[];
  status: string;
  stopReason?: string;
}

const stringifyResearchOutput = (research: Research<unknown>): string => {
  const serialized = JSON.stringify(research.output, null, 2);

  if (serialized.startsWith('"') && serialized.endsWith('"')) {
    return String(research.output);
  }

  return serialized;
};

export const shapeResearch = (research: Research<unknown>): ShapedPayload => {
  const outputText = stringifyResearchOutput(research);

  const sources = research.sources.slice(0, 8).map((src): ShapedSource => {
    const out: ShapedSource = { url: src.url };

    if (src.title !== undefined) {
      out.title = src.title;
    }

    return out;
  });

  const result: ShapedResearchResult = {
    output: truncateText(outputText, 3200),
    retrievedCount: research.retrieved?.length ?? 0,
    sources,
    status: research.status,
  };

  if (research.stopReason !== undefined) {
    result.stopReason = research.stopReason;
  }

  return {
    meta: research.meta,
    raw: research.raw,
    result,
    stats: {
      retrieved: research.retrieved?.length ?? 0,
      sources: research.sources.length,
      status: research.status,
      words: wordCount(outputText),
    },
  };
};

interface ShapedImage {
  description?: string;
  height?: number;
  sourceUrl?: string;
  thumbnailUrl?: string;
  title?: string;
  url: string;
  width?: number;
}

export const shapeImages = (images: ImageSearch): ShapedPayload => {
  const withDims = images.results.filter(
    (img) => img.width !== undefined && img.height !== undefined
  ).length;

  const withSource = images.results.filter(
    (img) => img.sourceUrl !== undefined
  ).length;

  const results = images.results.slice(0, 6).map((img): ShapedImage => {
    const out: ShapedImage = { url: img.url };
    const description = truncateText(img.description, 140);

    if (description !== undefined) {
      out.description = description;
    }

    if (img.height !== undefined) {
      out.height = img.height;
    }

    if (img.sourceUrl !== undefined) {
      out.sourceUrl = img.sourceUrl;
    }

    if (img.thumbnailUrl !== undefined) {
      out.thumbnailUrl = img.thumbnailUrl;
    }

    if (img.title !== undefined) {
      out.title = img.title;
    }

    if (img.width !== undefined) {
      out.width = img.width;
    }

    return out;
  });

  return {
    meta: images.meta,
    raw: images.raw,
    result: { results },
    stats: {
      images: images.results.length,
      withDimensions: withDims,
      withSourceUrl: withSource,
    },
  };
};

interface ShapedMapLink {
  description?: string;
  title?: string;
  url: string;
}

export const shapeMap = (siteMap: SiteMap): ShapedPayload => {
  const withTitles = siteMap.links.filter(
    (link) => link.title !== undefined
  ).length;

  const links = siteMap.links.slice(0, 12).map((link): ShapedMapLink => {
    const out: ShapedMapLink = { url: link.url };
    const description = truncateText(link.description, 120);

    if (description !== undefined) {
      out.description = description;
    }

    if (link.title !== undefined) {
      out.title = link.title;
    }

    return out;
  });

  return {
    meta: siteMap.meta,
    raw: siteMap.raw,
    result: { links, totalLinks: siteMap.links.length },
    stats: { urls: siteMap.links.length, withTitles },
  };
};

interface ShapedBlock {
  box?: { left: number; top: number; width: number; height: number };
  page: number;
  text?: string;
  type: string;
  wordCount: number;
}

export const shapeParse = (doc: ParsedDocument): ShapedPayload => {
  const blocks = doc.blocks ?? [];

  const wordBoxes = blocks.reduce(
    (sum, blk) => sum + (blk.words?.length ?? 0),
    0
  );

  const lineBoxes = blocks.reduce(
    (sum, blk) => sum + (blk.lines?.length ?? 0),
    0
  );

  const tableCells = blocks.reduce(
    (sum, blk) => sum + (blk.cells?.length ?? 0),
    0
  );

  const pageCount = doc.pageCount ?? doc.pages?.length ?? 1;

  const blocksSample = blocks.slice(0, 6).map((block): ShapedBlock => {
    const out: ShapedBlock = {
      page: block.page,
      text: truncateText(block.text, 160),
      type: block.type,
      wordCount: block.words?.length ?? 0,
    };

    if (block.box !== undefined) {
      out.box = block.box;
    }

    return out;
  });

  return {
    meta: doc.meta,
    raw: doc.raw,
    result: {
      blocksSample,
      markdown: truncateText(doc.markdown, 2400),
      pageCount,
    },
    stats: {
      blocks: blocks.length,
      lineBoxes,
      pages: pageCount,
      tableCells,
      wordBoxes,
      words: wordCount(doc.markdown),
    },
  };
};

export const DECIDE_CONTEXT =
  "Framework Laptop 13 (AMD Ryzen AI 300 Series): 13.5-inch 3:2 display, four user-swappable Expansion Card bays (USB-C, USB-A, HDMI, DisplayPort, Ethernet, SD), user-replaceable battery and DDR5 SO-DIMM memory, and QR-coded fasteners.";

export const DECIDE_QUESTIONS = {
  portFlexibility: {
    question: "Rate port configurability from 1 to 5.",
    scale: {
      "1": "Fixed minimal ports",
      "3": "Standard fixed port mix",
      "5": "User-swappable modular ports",
    },
    type: "score",
  },
  repairability: {
    choices: [
      "Modular and user-repairable",
      "Partially upgradeable",
      "Sealed and non-repairable",
    ],
    question: "How repairable is this laptop?",
    type: "choice",
  },
  supportsUsb4: {
    question: "Does the Framework Laptop 13 AMD Ryzen AI 300 support USB4?",
    type: "yesno",
  },
} satisfies Record<string, DecisionQuestion>;

export const shapeDecide = (decisions: Decisions): ShapedPayload => ({
  meta: decisions.meta,
  raw: decisions.raw,
  result: {
    answers: decisions.answers,
    citations: decisions.citations.slice(0, 6).map((cit): ShapedSource => {
      const out: ShapedSource = { url: cit.url };

      if (cit.title !== undefined) {
        out.title = cit.title;
      }

      return out;
    }),
  },
  stats: {
    citations: decisions.citations.length,
    questions: Object.keys(decisions.answers).length,
    webGrounded: decisions.citations.length > 0,
  },
});
