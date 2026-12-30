// Typed per-capability view-model builders consuming the JSON fixtures directly.
import answerData from "../data/replays/answer.json";
import decideData from "../data/replays/decide.json";
import extractData from "../data/replays/extract.json";
import imagesData from "../data/replays/images.json";
import mapData from "../data/replays/map.json";
import parseData from "../data/replays/parse.json";
import readData from "../data/replays/read.json";
import researchData from "../data/replays/research.json";
import searchData from "../data/replays/search.json";
import type {
  AnswerCardView,
  AnswerCitation,
  DecideProviderView,
  DecideQuestionView,
  ExtractCitation,
  ExtractFieldMeta,
  ExtractRowView,
  ImageItemView,
  ImageProviderView,
  MapProviderView,
  ParseBlockView,
  ParseProviderView,
  ReadSilhouette,
  ResearchReportView,
  SearchResultItem,
  SearchRowView,
} from "./compare-types";
import type { ReplayProviderRun } from "./replays";
import { formatCost, formatTimeForUnit, hostOf } from "./replays";

const costForId = (runs: readonly ReplayProviderRun[], id: string): string => {
  const run = runs.find((entry) => entry.id === id);

  return run === undefined ? "—" : formatCost(run);
};

const stripMarkdownHeadings = (text: string): string =>
  text
    .replaceAll(/(?:^|\s)#{1,6}\s+/gu, " ")
    .replaceAll(/\s{2,}/gu, " ")
    .trim();

const formatSearchAvg = (
  shownCount: number,
  totalCount: number,
  avgSnippetChars: number
): string => {
  if (totalCount > shownCount) {
    return `${shownCount} of ${totalCount} shown`;
  }

  if (avgSnippetChars > 0) {
    return `${avgSnippetChars.toLocaleString("en-US")} chars avg`;
  }

  return "Titles and URLs only";
};

export const buildSearchRows = (unit: "s" | "min"): SearchRowView[] => {
  const okProviders = searchData.providers.filter((run) => run.ok);
  const hostCounts = new Map<string, Set<string>>();

  for (const run of okProviders) {
    for (const item of run.result?.results ?? []) {
      const host = hostOf(item.url);
      const set = hostCounts.get(host) ?? new Set<string>();
      set.add(run.id);
      hostCounts.set(host, set);
    }
  }

  return okProviders.map((run) => {
    const rawItems = run.result?.results ?? [];

    const items: SearchResultItem[] = rawItems.map((entry) => {
      const host = hostOf(entry.url);

      const item: SearchResultItem = {
        host,
        sameHost: (hostCounts.get(host)?.size ?? 0) > 1,
        url: entry.url,
      };

      if ("title" in entry && entry.title !== undefined) {
        item.title = entry.title;
      }

      if ("snippet" in entry && entry.snippet !== undefined) {
        item.snippet = stripMarkdownHeadings(entry.snippet);
      }

      if ("publishedAt" in entry && entry.publishedAt !== undefined) {
        item.publishedAt = entry.publishedAt;
      }

      if ("score" in entry && entry.score !== undefined) {
        item.score = entry.score;
      }

      if ("kind" in entry && entry.kind !== undefined) {
        item.kind = entry.kind;
      }

      return item;
    });

    const avgSnippetChars =
      "avgSnippetChars" in run.stats ? Number(run.stats.avgSnippetChars) : 0;

    const totalCount =
      "results" in run.stats ? Number(run.stats.results) : items.length;

    return {
      avgLabel: formatSearchAvg(items.length, totalCount, avgSnippetChars),
      avgSnippetChars,
      durationLabel: formatTimeForUnit(run.durationMs, unit),
      id: run.id,
      items,
      label: run.label,
      totalCount,
    };
  });
};

export const searchShownCountByProvider = (): ReadonlyMap<string, number> => {
  const counts = new Map<string, number>();

  for (const run of searchData.providers) {
    if (run.ok && run.result !== undefined) {
      counts.set(run.id, run.result.results.length);
    }
  }

  return counts;
};

export const buildReadSilhouettes = (unit: "s" | "min"): ReadSilhouette[] => {
  const okProviders = readData.providers.filter((run) => run.ok);
  const maxWords = Math.max(100, ...okProviders.map((run) => run.stats.words));
  const minLog = Math.log10(250);
  const maxLog = Math.log10(Math.max(maxWords, 1000));

  return okProviders.map((run) => {
    const { words, chars, headings, images } = run.stats;

    const ratio =
      (Math.log10(Math.max(words, 250)) - minLog) /
      Math.max(0.1, maxLog - minLog);

    const heightPct = Math.round(22 + Math.min(1, Math.max(0, ratio)) * 72);
    const { markdown } = run.result;

    const silhouette: ReadSilhouette = {
      chars,
      durationLabel: formatTimeForUnit(run.durationMs, unit),
      headings,
      heightPct,
      id: run.id,
      images,
      label: run.label,
      markdown,
      words,
    };

    if ("statusCode" in run.result && run.result.statusCode !== undefined) {
      silhouette.statusCode = run.result.statusCode;
    }

    return silhouette;
  });
};

const EXTRACT_FIELDS = [
  "productName",
  "display",
  "maxMemory",
  "expansionCards",
  "startingPrice",
] as const;

type ExtractFieldKey = (typeof EXTRACT_FIELDS)[number];

const readExtractFieldValue = (
  data: Partial<Record<ExtractFieldKey, string | number | null | undefined>>,
  field: ExtractFieldKey
): string | null => {
  const value = data[field];

  if (value === null || value === undefined) {
    return null;
  }

  const text = String(value);

  return text.trim() === "" ? null : text;
};

export interface ExtractDataView {
  firstCitedField: string | undefined;
  providers: { id: string; label: string; durationLabel: string }[];
  rows: ExtractRowView[];
}

export const extractFilledCountsByProvider = (): ReadonlyMap<
  string,
  number
> => {
  const counts = new Map<string, number>();

  for (const run of extractData.providers) {
    if (!run.ok) {
      continue;
    }

    let filled = 0;

    for (const field of EXTRACT_FIELDS) {
      const value = readExtractFieldValue(run.result.data, field);

      if (value !== null && !/^not specified$/iu.test(value.trim())) {
        filled += 1;
      }
    }

    counts.set(run.id, filled);
  }

  return counts;
};

export const buildExtractData = (unit: "s" | "min"): ExtractDataView => {
  const okProviders = extractData.providers.filter((run) => run.ok);

  const providers = okProviders.map((run) => ({
    durationLabel: formatTimeForUnit(run.durationMs, unit),
    id: run.id,
    label: run.label,
  }));

  const rows: ExtractRowView[] = EXTRACT_FIELDS.map((field) => ({
    cells: okProviders.map((run) => {
      const strVal = readExtractFieldValue(run.result.data, field);

      const literalNotSpecified =
        strVal !== null && /^not specified$/iu.test(strVal.trim());

      const cell: ExtractRowView["cells"][number] = {
        literalNotSpecified,
        providerId: run.id,
        value: strVal,
      };

      if ("fields" in run.result && run.result.fields !== undefined) {
        const matched = run.result.fields.find((item) => item.field === field);

        if (matched !== undefined) {
          const citations: ExtractCitation[] = matched.citations.map((cit) => {
            const out: ExtractCitation = {
              host: hostOf(cit.url),
              url: cit.url,
            };

            const [firstExcerpt] = cit.excerpts;

            if (firstExcerpt !== undefined) {
              out.excerpt = stripMarkdownHeadings(firstExcerpt);
            }

            if (cit.title !== undefined) {
              out.title = cit.title;
            }

            return out;
          });

          const meta: ExtractFieldMeta = {
            citations,
            field: matched.field,
          };

          if (matched.confidence !== undefined) {
            meta.confidence = matched.confidence;
          }

          if (matched.reasoning !== undefined) {
            meta.reasoning = matched.reasoning;
          }

          cell.citation = meta;
        }
      }

      return cell;
    }),
    field,
  }));

  const firstCitedField = rows.find((row) =>
    row.cells.some(
      (cell) =>
        cell.citation !== undefined && cell.citation.citations.length > 0
    )
  )?.field;

  return { firstCitedField, providers, rows };
};

interface RawAnswerCitation {
  url: string;
  title?: string;
  excerpts?: readonly string[];
}

const mapAnswerCitation = (cit: RawAnswerCitation): AnswerCitation => {
  const out: AnswerCitation = { host: hostOf(cit.url), url: cit.url };

  if (cit.title !== undefined) {
    out.title = cit.title;
  }

  const firstExcerpt = cit.excerpts?.[0];

  if (firstExcerpt !== undefined) {
    out.excerpt = firstExcerpt;
  }

  return out;
};

export const buildAnswerCards = (
  runs: readonly ReplayProviderRun[],
  unit: "s" | "min"
): AnswerCardView[] =>
  answerData.providers
    .filter((run) => run.ok)
    .map((run) => {
      const rawCitations: readonly RawAnswerCitation[] =
        run.result?.citations ?? [];

      const citations = rawCitations.slice(0, 5).map(mapAnswerCitation);

      const card: AnswerCardView = {
        answer: run.result?.answer ?? "",
        citations,
        citationsCount:
          "citations" in run.stats ? Number(run.stats.citations) : 0,
        costLabel: costForId(runs, run.id),
        durationLabel: formatTimeForUnit(run.durationMs, unit),
        hasContinuation: run.result?.hasContinuation === true,
        id: run.id,
        label: run.label,
        words: "words" in run.stats ? Number(run.stats.words) : 0,
      };

      if ("optionsNote" in run && run.optionsNote !== undefined) {
        card.optionsNote = run.optionsNote;
      }

      return card;
    });

interface ResearchSourceView {
  title?: string;
  url: string;
  host: string;
}

export const buildResearchReports = (
  runs: readonly ReplayProviderRun[],
  unit: "s" | "min"
): ResearchReportView[] =>
  researchData.providers
    .filter((run) => run.ok)
    .map((run) => {
      const { output } = run.result;

      const report: ResearchReportView = {
        costLabel: costForId(runs, run.id),
        durationLabel: formatTimeForUnit(run.durationMs, unit),
        id: run.id,
        isJson: output.trimStart().startsWith("{"),
        label: run.label,
        output,
        pollsCount: run.polls.length,
        sources: run.result.sources.slice(0, 6).map((src) => {
          const out: ResearchSourceView = {
            host: hostOf(src.url),
            url: src.url,
          };

          if ("title" in src && src.title !== undefined) {
            out.title = src.title;
          }

          return out;
        }),
        sourcesCount: run.stats.sources,
        words: run.stats.words,
      };

      if ("optionsNote" in run && run.optionsNote !== undefined) {
        report.optionsNote = run.optionsNote;
      }

      return report;
    });

interface RawImageEntry {
  url: string;
  thumbnailUrl?: string;
  title?: string;
  description?: string;
  sourceUrl?: string;
  width?: number;
  height?: number;
}

const mapImageItem = (entry: RawImageEntry): ImageItemView => {
  const item: ImageItemView = {
    displayUrl: entry.thumbnailUrl ?? entry.url,
    url: entry.url,
  };

  if (entry.description !== undefined) {
    item.description = entry.description;
  }

  if (entry.height !== undefined) {
    item.height = entry.height;
  }

  if (entry.width !== undefined) {
    item.width = entry.width;
  }

  if (entry.sourceUrl !== undefined) {
    item.sourceUrl = entry.sourceUrl;
    item.sourceHost = hostOf(entry.sourceUrl);
  }

  if (entry.title !== undefined) {
    item.title = entry.title;
  }

  return item;
};

export const buildImageProviders = (
  runs: readonly ReplayProviderRun[],
  unit: "s" | "min"
): ImageProviderView[] =>
  imagesData.providers
    .filter((run) => run.ok)
    .map((run) => {
      const rawItems: readonly RawImageEntry[] = run.result?.results ?? [];
      const items = rawItems.slice(0, 6).map(mapImageItem);

      return {
        costLabel: costForId(runs, run.id),
        durationLabel: formatTimeForUnit(run.durationMs, unit),
        id: run.id,
        items,
        label: run.label,
        withDimensions:
          "withDimensions" in run.stats ? Number(run.stats.withDimensions) : 0,
        withSourceUrl:
          "withSourceUrl" in run.stats ? Number(run.stats.withSourceUrl) : 0,
      };
    });

export const buildMapProviders = (
  runs: readonly ReplayProviderRun[],
  unit: "s" | "min"
): MapProviderView[] =>
  mapData.providers
    .filter((run) => run.ok)
    .map((run) => {
      const prov: MapProviderView = {
        costLabel: costForId(runs, run.id),
        durationLabel: formatTimeForUnit(run.durationMs, unit),
        id: run.id,
        label: run.label,
        links: run.result.links.slice(0, 10),
        urlsCount: run.stats.urls,
        withTitles: run.stats.withTitles,
      };

      if (run.optionsNote !== undefined) {
        prov.optionsNote = run.optionsNote;
      }

      return prov;
    });

export const buildParseProviders = (
  runs: readonly ReplayProviderRun[],
  unit: "s" | "min"
): ParseProviderView[] =>
  parseData.providers
    .filter((run) => run.ok)
    .map((run) => {
      const blocksSample: ParseBlockView[] = run.result.blocksSample.map(
        (block) => {
          const out: ParseBlockView = {
            page: block.page,
            text: block.text,
            type: block.type,
            wordCount: block.wordCount,
          };

          if ("box" in block && block.box !== undefined) {
            out.box = block.box;
          }

          return out;
        }
      );

      return {
        blocks: run.stats.blocks,
        blocksSample,
        costLabel: costForId(runs, run.id),
        durationLabel: formatTimeForUnit(run.durationMs, unit),
        id: run.id,
        label: run.label,
        lineBoxes: run.stats.lineBoxes,
        markdown: run.result.markdown,
        pages: run.stats.pages,
        pollsCount:
          "polls" in run && run.polls !== undefined ? run.polls.length : 0,
        wordBoxes: run.stats.wordBoxes,
      };
    });

const decideAnswerLabel = (
  choice: string | undefined,
  probability: number,
  probabilities: Readonly<Record<string, number>> | undefined
): string => {
  if (choice !== undefined) {
    if (probabilities !== undefined) {
      const keys = Object.keys(probabilities);
      const numericKeys = keys.map(Number);

      if (keys.length > 0 && numericKeys.every((num) => Number.isFinite(num))) {
        return `${choice} / ${Math.max(...numericKeys)}`;
      }
    }

    return choice;
  }

  return probability >= 0.5 ? "Yes" : "No";
};

const DECIDE_ORDER_MAP = new Map<string, number>([
  ["supportsUsb4", 0],
  ["repairability", 1],
  ["portFlexibility", 2],
]);

const readDecideProbability = (val: {
  confidence?: number;
  probability?: number;
}): number => {
  if (val.confidence !== undefined) {
    return val.confidence;
  }

  return val.probability ?? 0;
};

export const buildDecideProviders = (
  runs: readonly ReplayProviderRun[],
  unit: "s" | "min"
): DecideProviderView[] =>
  decideData.providers
    .filter((run) => run.ok)
    .map((run) => {
      const entries = Object.entries(run.result.answers);
      entries.sort(([a], [b]) => {
        const aRank = DECIDE_ORDER_MAP.get(a) ?? DECIDE_ORDER_MAP.size;
        const bRank = DECIDE_ORDER_MAP.get(b) ?? DECIDE_ORDER_MAP.size;

        return aRank - bRank;
      });

      const questions: DecideQuestionView[] = entries.map(([key, val]) => {
        const prob = readDecideProbability(val);
        const choice = "choice" in val ? val.choice : undefined;

        const probabilities =
          "probabilities" in val ? val.probabilities : undefined;

        return {
          key,
          label: decideAnswerLabel(choice, prob, probabilities),
          pctLabel: `${(prob * 100).toFixed(1)}%`,
          probability: prob,
        };
      });

      const prov: DecideProviderView = {
        citations: run.result.citations.slice(0, 6).map((cit) => ({
          host: hostOf(cit.url),
          title: cit.title,
          url: cit.url,
        })),
        citationsCount: run.stats.citations,
        costLabel: costForId(runs, run.id),
        durationLabel: formatTimeForUnit(run.durationMs, unit),
        id: run.id,
        label: run.label,
        questions,
        webGrounded: run.stats.webGrounded,
      };

      if (run.optionsNote !== undefined) {
        prov.optionsNote = run.optionsNote;
      }

      return prov;
    });
