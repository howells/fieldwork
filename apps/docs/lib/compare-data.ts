// Build-time view models for `/compare` and the homepage replay teaser.
// Every number, poll timestamp, cost, error code and output snippet comes
// verbatim from `apps/docs/data/replays/*.json`.
import { CAPABILITY_ROWS } from "./capabilities";
import {
  buildAnswerCards,
  buildDecideProviders,
  buildExtractData,
  buildImageProviders,
  buildMapProviders,
  buildParseProviders,
  buildReadSilhouettes,
  buildResearchReports,
  buildSearchRows,
  extractFilledCountsByProvider,
  searchShownCountByProvider,
} from "./compare-builders";
import { annotateRawLines } from "./compare-raw";
import type {
  AxisTickView,
  CompareCapabilityView,
  RaceLaneView,
  TeaserRowView,
} from "./compare-types";
import type {
  ReplayCapability,
  ReplayFixture,
  ReplayProviderRun,
} from "./replays";
import {
  REPLAY_CAPABILITIES,
  REPLAYS,
  axisFor,
  formatAxisTick,
  formatBytes,
  formatCost,
  formatTimeForUnit,
  requireBoolStat,
  requireNumberStat,
  unsupportedProvidersFor,
} from "./replays";

export type {
  AxisTickView,
  CompareCapabilityView,
  RaceLaneView,
  RawLineView,
  TeaserRowView,
} from "./compare-types";

export { REPLAY_CAPABILITIES } from "./replays";

export type { ReplayCapability } from "./replays";

const SEARCH_SHOWN_COUNTS = searchShownCountByProvider();
const EXTRACT_FILLED_COUNTS = extractFilledCountsByProvider();

const DOCS_HREF_BY_CAPABILITY: Record<ReplayCapability, string> = {
  answer: "/docs/capabilities",
  decide: "/docs/capabilities",
  extract: "/docs/structured-output",
  images: "/docs/capabilities",
  map: "/docs/capabilities",
  parse: "/docs/results",
  read: "/docs/results",
  research: "/docs/long-jobs",
  search: "/docs/capabilities",
};

const accountSkipReason = (run: ReplayProviderRun): string | undefined => {
  if (run.ok) {
    return undefined;
  }

  const code = run.error?.code;
  const message = run.error?.message ?? "";

  if (code === "Unauthorized") {
    return "our API key was rejected";
  }

  if (code === "InvalidRequest" && /plan does not include/iu.test(message)) {
    return "our plan does not include this endpoint";
  }

  return undefined;
};

const formatRecordedDate = (iso: string): string => {
  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) {
    throw new TypeError(`Invalid replay recordedAt timestamp: ${iso}`);
  }

  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    year: "numeric",
  }).format(date);
};

interface OutputSummary {
  empty: boolean;
  label: string;
}

const formatSearchOutput = (run: ReplayProviderRun): OutputSummary => {
  const total = requireNumberStat(run, "results");
  const shown = SEARCH_SHOWN_COUNTS.get(run.id);

  if (shown === undefined) {
    throw new Error(`Missing search result count for "${run.id}"`);
  }

  if (total > shown) {
    return { empty: false, label: `${shown} web, ${total} total` };
  }

  const avg = requireNumberStat(run, "avgSnippetChars");

  const suffix =
    avg > 0 ? `${avg.toLocaleString("en-US")} chars avg` : "titles and URLs";

  return { empty: total === 0, label: `${total} results, ${suffix}` };
};

const formatReadOutput = (
  run: ReplayProviderRun,
  polls: number
): OutputSummary => {
  const words = requireNumberStat(run, "words").toLocaleString("en-US");

  if (polls > 0) {
    return { empty: false, label: `${words} words, ${polls} polls` };
  }

  if (run.stats.statusCode !== undefined) {
    return {
      empty: false,
      label: `${words} words, HTTP ${String(run.stats.statusCode)}`,
    };
  }

  const headings = requireNumberStat(run, "headings");

  return { empty: false, label: `${words} words, ${headings} headings` };
};

const formatExtractOutput = (
  run: ReplayProviderRun,
  polls: number
): OutputSummary => {
  const filled = EXTRACT_FILLED_COUNTS.get(run.id);

  if (filled === undefined) {
    throw new Error(`Missing extract filled count for "${run.id}"`);
  }

  const total = requireNumberStat(run, "fieldsTotal");
  const cited = requireNumberStat(run, "citedFields");
  const parts = [`${filled} of ${total} fields`];

  if (cited > 0) {
    parts.push(`${cited} cited`);
  }

  if (polls > 0) {
    parts.push(`${polls} polls`);
  }

  return { empty: filled === 0, label: parts.join(", ") };
};

const formatAnswerOutput = (run: ReplayProviderRun): OutputSummary => {
  const words = requireNumberStat(run, "words");
  const citations = requireNumberStat(run, "citations");
  const parts = [`${words} words`, `${citations} citations`];

  if (requireBoolStat(run, "hasContinuation")) {
    parts.push("follow-up");
  }

  return { empty: words === 0, label: parts.join(", ") };
};

const formatResearchOutput = (
  run: ReplayProviderRun,
  polls: number
): OutputSummary => {
  const words = requireNumberStat(run, "words").toLocaleString("en-US");
  const sources = requireNumberStat(run, "sources");
  const parts = [`${words} words`, `${sources} sources`];

  if (polls > 0) {
    parts.push(`${polls} polls`);
  }

  return { empty: false, label: parts.join(", ") };
};

const formatImagesOutput = (run: ReplayProviderRun): OutputSummary => {
  const count = requireNumberStat(run, "images");
  const dims = requireNumberStat(run, "withDimensions");
  const detail = dims > 0 ? `${dims} with size` : "no size";

  return { empty: count === 0, label: `${count} images, ${detail}` };
};

const formatMapOutput = (run: ReplayProviderRun): OutputSummary => {
  const urls = requireNumberStat(run, "urls");

  if (urls === 0) {
    return { empty: true, label: "0 URLs returned" };
  }

  const titled = requireNumberStat(run, "withTitles");

  return { empty: false, label: `${urls} URLs, ${titled} titled` };
};

interface SkippedAccount {
  label: string;
  reason: string;
}

const formatParseOutput = (
  run: ReplayProviderRun,
  polls: number
): OutputSummary => {
  const blocks = requireNumberStat(run, "blocks");
  const wordBoxes = requireNumberStat(run, "wordBoxes");
  let wordBoxDetail = "no word boxes";

  if (wordBoxes > 0) {
    wordBoxDetail = `${wordBoxes} word boxes`;
  } else if (run.optionsNote === "blocks: true") {
    wordBoxDetail = "blocks only";
  }

  const parts = [
    `${blocks} ${blocks === 1 ? "block" : "blocks"}`,
    wordBoxDetail,
  ];

  if (polls > 0) {
    parts.push(`${polls} polls`);
  }

  return { empty: blocks === 0, label: parts.join(", ") };
};

const formatDecideOutput = (run: ReplayProviderRun): OutputSummary => {
  const count = requireNumberStat(run, "questions");
  const citations = requireNumberStat(run, "citations");

  const suffix = requireBoolStat(run, "webGrounded")
    ? `${citations} web citations`
    : "context only";

  return { empty: count === 0, label: `${count} answers, ${suffix}` };
};

const OUTPUT_FORMATTERS: Record<
  ReplayCapability,
  (run: ReplayProviderRun, polls: number) => OutputSummary
> = {
  answer: formatAnswerOutput,
  decide: formatDecideOutput,
  extract: formatExtractOutput,
  images: formatImagesOutput,
  map: formatMapOutput,
  parse: formatParseOutput,
  read: formatReadOutput,
  research: formatResearchOutput,
  search: formatSearchOutput,
};

const formatOutput = (
  capability: ReplayCapability,
  run: ReplayProviderRun
): OutputSummary => {
  if (!run.ok) {
    const code = run.error?.code ?? "Error";

    const status =
      run.error?.status === undefined ? "" : ` (${run.error.status})`;

    return { empty: false, label: `${code}${status}` };
  }

  return OUTPUT_FORMATTERS[capability](run, run.polls?.length ?? 0);
};

const inlineCallFor = (fixture: ReplayFixture): string => {
  const flat = fixture.codeSnippet
    .replaceAll(/\s*\n\s*/gu, " ")
    .replaceAll(/\(\s+/gu, "(")
    .replaceAll(/\s+\)/gu, ")")
    .replaceAll(/,\s*\}/gu, " }")
    .replaceAll(/,\s*\)/gu, ")");

  const idx = flat.indexOf("web.");

  return idx === -1 ? flat : flat.slice(idx).replace(/;$/u, "");
};

const buildFooterLines = (
  fixture: ReplayFixture,
  skippedAccounts: readonly SkippedAccount[]
): string[] => {
  const unsupported = unsupportedProvidersFor(fixture.capability);
  const lines: string[] = [];

  if (unsupported.length > 0) {
    lines.push(`Not offered: ${unsupported.join(", ")}`);
  }

  const capRow = CAPABILITY_ROWS.find((row) => row.name === fixture.capability);
  const recordedLabels = new Set(fixture.providers.map((run) => run.label));

  const extraUnrecorded = (capRow?.providers ?? []).filter(
    (label) => !recordedLabels.has(label)
  );

  const notRecorded = [
    ...new Set([
      ...fixture.unrecordedProviders,
      ...skippedAccounts.map((skipped) => skipped.label),
      ...extraUnrecorded,
    ]),
  ];

  if (notRecorded.length > 0) {
    lines.push(`Not recorded: ${notRecorded.join(", ")}`);
  }

  return lines;
};

const tickAlignFor = (
  index: number,
  length: number
): "left" | "center" | "right" => {
  if (index === 0) {
    return "left";
  }

  if (index === length - 1) {
    return "right";
  }

  return "center";
};

const pickDefaultSelected = (
  capability: ReplayCapability,
  okLanes: readonly RaceLaneView[],
  lanes: readonly RaceLaneView[]
): string => {
  if (capability === "read" && okLanes.some((lane) => lane.id === "exa")) {
    return "exa";
  }

  if (
    capability === "extract" &&
    okLanes.some((lane) => lane.id === "parallel")
  ) {
    return "parallel";
  }

  return okLanes[0]?.id ?? lanes[0]?.id ?? "";
};

const pickExampleProvider = (
  defaultSelectedId: string,
  okLanes: readonly RaceLaneView[]
): CompareCapabilityView["exampleProvider"] => {
  const match =
    okLanes.find((lane) => lane.id === defaultSelectedId) ?? okLanes[0];

  if (match === undefined) {
    throw new Error("No succeeding replay provider for capability");
  }

  return { id: match.id, label: match.label };
};

const buildLane = (
  fixture: ReplayFixture,
  run: ReplayProviderRun,
  maxMs: number,
  unit: "s" | "min"
): RaceLaneView => {
  const out = formatOutput(fixture.capability, run);
  const polls = run.polls ?? [];
  const rawBytesLabel = formatBytes(run.rawBytes);

  const lane: RaceLaneView = {
    barPct: Math.min(100, (run.durationMs / maxMs) * 100),
    costLabel: formatCost(run),
    durationLabel: formatTimeForUnit(run.durationMs, unit),
    durationMs: run.durationMs,
    empty: out.empty,
    id: run.id,
    label: run.label,
    ok: run.ok,
    outputLabel: out.label,
    pollPcts: polls.map((poll) => Math.min(100, (poll.atMs / maxMs) * 100)),
    pollsCount: polls.length,
    rawBytesLabel,
    rawLines: annotateRawLines(
      fixture.capability,
      run.rawPreview,
      rawBytesLabel
    ),
    rawPreview: run.rawPreview ?? "",
  };

  if (run.error?.code !== undefined) {
    lane.errorCode = run.error.code;
  }

  if (run.error?.message !== undefined) {
    lane.errorMessage = run.error.message;
  }

  if (run.error?.status !== undefined) {
    lane.errorStatus = run.error.status;
  }

  if (run.optionsNote !== undefined) {
    const note =
      run.optionsNote === "renders JS in headless Chromium"
        ? "Headless Chromium"
        : run.optionsNote;

    lane.optionsNote = note;
    lane.optionsIsCode = /[:={}"]/u.test(note);
  }

  return lane;
};

const attachCapabilityDetail = (
  base: CompareCapabilityView,
  fixture: ReplayFixture
): void => {
  const { unit } = base.axis;
  const okRuns = fixture.providers.filter((run) => run.ok);

  switch (fixture.capability) {
    case "search": {
      base.searchRows = buildSearchRows(unit);
      break;
    }

    case "read": {
      base.readSilhouettes = buildReadSilhouettes(unit);
      break;
    }

    case "extract": {
      const data = buildExtractData(unit);
      base.extractRows = data.rows;
      base.extractProviders = data.providers;

      if (data.firstCitedField !== undefined) {
        base.extractFirstCitedField = data.firstCitedField;
      }

      break;
    }

    case "answer": {
      base.answerCards = buildAnswerCards(okRuns, unit);
      break;
    }

    case "research": {
      base.researchReports = buildResearchReports(okRuns, unit);
      break;
    }

    case "images": {
      base.imageProviders = buildImageProviders(okRuns, unit);
      break;
    }

    case "map": {
      base.mapProviders = buildMapProviders(okRuns, unit);
      break;
    }

    case "parse": {
      base.parseProviders = buildParseProviders(okRuns, unit);
      break;
    }

    case "decide": {
      base.decideProviders = buildDecideProviders(okRuns, unit);
      break;
    }
  }
};

const buildCapabilityView = (fixture: ReplayFixture): CompareCapabilityView => {
  const skippedAccounts: SkippedAccount[] = [];
  const visibleRuns: ReplayProviderRun[] = [];

  for (const run of fixture.providers) {
    const skip = accountSkipReason(run);

    if (skip === undefined) {
      visibleRuns.push(run);
    } else {
      skippedAccounts.push({ label: run.label, reason: skip });
    }
  }

  const visibleFixture: ReplayFixture = {
    ...fixture,
    providers: visibleRuns,
  };

  const axis = axisFor(visibleFixture);

  const axisTicks: AxisTickView[] = axis.ticksMs.map((ms, index) => ({
    align: tickAlignFor(index, axis.ticksMs.length),
    label: formatAxisTick(
      ms,
      axis.unit,
      axis.stepMs,
      index === axis.ticksMs.length - 1
    ),
    ms,
    percent: (ms / axis.maxMs) * 100,
  }));

  const lanes = visibleRuns.map((run) =>
    buildLane(visibleFixture, run, axis.maxMs, axis.unit)
  );

  const okLanes = lanes.filter((lane) => lane.ok);
  const errorLanes = lanes.filter((lane) => !lane.ok);
  const slowestMs = Math.max(...visibleRuns.map((run) => run.durationMs), 0);
  const capRow = CAPABILITY_ROWS.find((row) => row.name === fixture.capability);

  if (capRow === undefined) {
    throw new Error(
      `Missing capability matrix row for "${fixture.capability}"`
    );
  }

  const supportedCount = capRow.providers.length;
  const hasUnreportedCost = lanes.some((lane) => lane.costLabel === "—");

  const defaultRawPair: [string, string?] =
    fixture.capability === "search" &&
    okLanes.some((lane) => lane.id === "exa") &&
    okLanes.some((lane) => lane.id === "firecrawl")
      ? ["exa", "firecrawl"]
      : [okLanes[0]?.id ?? "", okLanes[1]?.id];

  const defaultSelectedId = pickDefaultSelected(
    fixture.capability,
    okLanes,
    lanes
  );

  const base: CompareCapabilityView = {
    axis,
    axisTicks,
    capability: fixture.capability,
    codeSnippet: fixture.codeSnippet,
    defaultRawPair,
    defaultSelectedId,
    defaultSpeed: fixture.defaultSpeed,
    docsHref: DOCS_HREF_BY_CAPABILITY[fixture.capability],
    errorCount: errorLanes.length,
    errorLanes,
    exampleProvider: pickExampleProvider(defaultSelectedId, okLanes),
    footerLines: buildFooterLines(visibleFixture, skippedAccounts),
    hasPolls: lanes.some((lane) => lane.pollsCount > 0),
    hasUnreportedCost,
    inlineCall: inlineCallFor(visibleFixture),
    label: fixture.label,
    lanes,
    okCount: okLanes.length,
    okLanes,
    recordedAtLabel: formatRecordedDate(fixture.recordedAt),
    requestSummary: fixture.requestSummary,
    sdkVersion: fixture.sdkVersion,
    slowestLabel: formatTimeForUnit(slowestMs, axis.unit),
    slowestMs,
    summary: fixture.summary,
    supportedCount,
  };

  attachCapabilityDetail(base, visibleFixture);

  return base;
};

export const COMPARE_BY_CAPABILITY: Readonly<
  Record<ReplayCapability, CompareCapabilityView>
> = {
  answer: buildCapabilityView(REPLAYS.answer),
  decide: buildCapabilityView(REPLAYS.decide),
  extract: buildCapabilityView(REPLAYS.extract),
  images: buildCapabilityView(REPLAYS.images),
  map: buildCapabilityView(REPLAYS.map),
  parse: buildCapabilityView(REPLAYS.parse),
  read: buildCapabilityView(REPLAYS.read),
  research: buildCapabilityView(REPLAYS.research),
  search: buildCapabilityView(REPLAYS.search),
};

export const COMPARE_VIEWS: readonly CompareCapabilityView[] =
  REPLAY_CAPABILITIES.map((capability) => COMPARE_BY_CAPABILITY[capability]);

export const RECORDED_META = (() => {
  const dates = [...new Set(COMPARE_VIEWS.map((view) => view.recordedAtLabel))];
  const versions = [...new Set(COMPARE_VIEWS.map((view) => view.sdkVersion))];

  const dateLabel =
    dates.length <= 1
      ? (dates[0] ?? "")
      : `${dates[0] ?? ""} – ${dates.at(-1) ?? ""}`;

  return {
    dateLabel,
    sdkLabel: versions.join(", "),
  };
})();

const TEASER_IDS = ["tavily", "parallel", "firecrawl"] as const;

export const HOME_TEASER = (() => {
  const { search } = COMPARE_BY_CAPABILITY;

  const picked = TEASER_IDS.flatMap((id) => {
    const found = search.lanes.find((lane) => lane.id === id);

    return found === undefined ? [] : [found];
  });

  const maxMs = Math.max(1, ...picked.map((lane) => lane.durationMs));

  const rows: TeaserRowView[] = picked.map((lane) => ({
    barPct: Math.round((lane.durationMs / maxMs) * 10_000) / 100,
    costLabel: lane.costLabel,
    durationLabel: lane.durationLabel,
    durationMs: lane.durationMs,
    factory: lane.id,
    id: lane.id,
    label: lane.label,
    outputLabel: lane.outputLabel,
  }));

  return {
    query: search.requestSummary,
    rows,
    totalCount: search.okCount,
  };
})();
