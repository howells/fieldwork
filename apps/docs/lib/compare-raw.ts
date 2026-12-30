import type { RawLineView } from "./compare-types";
import type { ReplayCapability } from "./replays";

const MAPPED_KEYS: Record<
  ReplayCapability,
  Readonly<Record<string, string>>
> = {
  answer: {
    answer: "answer",
    citations: "citations",
    content: "answer",
    results: "citations",
    url: "citations[].url",
  },
  decide: {
    basis: "citations",
    citations: "citations",
    output: "answers",
    url: "citations[].url",
  },
  extract: {
    basis: "fields[].citations",
    citations: "fields[].citations",
    confidence: "fields[].confidence",
    data: "data",
    json: "data",
    output: "data",
  },
  images: {
    height: "height",
    imageUrl: "url",
    images: "results",
    properties: "url / size",
    results: "results",
    sourceUrl: "sourceUrl",
    title: "title",
    url: "url",
    width: "width",
  },
  map: {
    description: "description",
    links: "links",
    results: "links",
    title: "title",
    url: "url",
  },
  parse: {
    bbox: "box",
    blocks: "blocks",
    chunks: "blocks",
    content: "text",
    markdown: "markdown",
    pages: "pages",
    text: "text",
  },
  read: {
    full_content: "markdown",
    html: "markdown",
    markdown: "markdown",
    raw_content: "markdown",
    statusCode: "statusCode",
    text: "markdown",
    title: "title",
    url: "url",
  },
  research: {
    basis: "sources",
    citations: "sources",
    content: "output",
    data: "output",
    output: "output",
    sources: "sources",
    status: "status",
  },
  search: {
    content: "snippet",
    description: "snippet",
    excerpts: "snippet",
    highlights: "snippet",
    image: "image",
    publish_date: "publishedAt",
    publishedDate: "publishedAt",
    results: "results",
    score: "score",
    title: "title",
    url: "url",
    web: "results",
  },
};

const MAX_RAW_PREVIEW_LINES = 45;

export const annotateRawLines = (
  capability: ReplayCapability,
  rawPreview: string | undefined,
  rawBytesLabel: string
): RawLineView[] => {
  if (rawPreview === undefined || rawPreview === "") {
    return [];
  }

  const map = MAPPED_KEYS[capability];
  const allLines = rawPreview.split("\n");
  const clipped = allLines.length > MAX_RAW_PREVIEW_LINES;
  const visible = clipped ? allLines.slice(0, MAX_RAW_PREVIEW_LINES) : allLines;

  const annotated = visible.map((line) => {
    const match = /^\s*"(?<key>[^"]+)"\s*:/u.exec(line);
    const key = match?.groups?.key;
    const mappedTo = key === undefined ? undefined : map[key];

    return mappedTo === undefined ? { text: line } : { mappedTo, text: line };
  });

  const lastText = annotated.at(-1)?.text ?? "";

  if (clipped && !lastText.startsWith("…")) {
    const trailer = rawBytesLabel === "" ? "…" : `… (${rawBytesLabel} total)`;
    annotated.push({ text: trailer });
  }

  return annotated;
};
