// Loads the prerecorded provider replay fixtures from apps/docs/data/replays/.
// Each JSON file was captured once against the real provider APIs via
// apps/docs/scripts/record-replays.ts; nothing here is synthetic or estimated.
import answerData from "../data/replays/answer.json";
import decideData from "../data/replays/decide.json";
import extractData from "../data/replays/extract.json";
import imagesData from "../data/replays/images.json";
import mapData from "../data/replays/map.json";
import parseData from "../data/replays/parse.json";
import readData from "../data/replays/read.json";
import researchData from "../data/replays/research.json";
import searchData from "../data/replays/search.json";
import { CAPABILITY_ROWS, PROVIDERS } from "./capabilities";
import type {
  ReplayCapability,
  ReplayError,
  ReplayFixture,
  ReplayPoll,
  ReplayProviderRun,
  ReplayUsage,
} from "./replay-types";
import { REPLAY_CAPABILITIES } from "./replay-types";

export { REPLAY_CAPABILITIES } from "./replay-types";

export type {
  ReplayCapability,
  ReplayFixture,
  ReplayProviderRun,
} from "./replay-types";

interface RawUsageJson {
  credits?: number;
  costUsd?: number;
  units?: Readonly<Record<string, number | undefined>>;
}

interface RawProviderJson {
  id: string;
  label: string;
  optionsNote?: string;
  ok: boolean;
  error?: ReplayError;
  durationMs: number;
  ttfbMs?: number;
  httpCalls: number;
  polls?: readonly ReplayPoll[];
  usage?: RawUsageJson;
  stats: Readonly<Record<string, string | number | boolean | undefined>>;
  rawPreview?: string;
  rawBytes?: number;
}

interface RawFixtureJson {
  label: string;
  summary: string;
  recordedAt: string;
  sdkVersion: string;
  defaultSpeed: number;
  codeSnippet: string;
  requestSummary: string;
  unrecordedProviders: readonly string[];
  providers: readonly RawProviderJson[];
}

const toSpeed = (value: number): 1 | 2 | 5 => {
  if (value === 5) {
    return 5;
  }

  if (value === 2) {
    return 2;
  }

  if (value === 1) {
    return 1;
  }

  throw new Error(`Invalid replay defaultSpeed: ${value}`);
};

export const requireNumberStat = (
  run: ReplayProviderRun,
  key: string
): number => {
  const value = run.stats[key];

  if (value === undefined) {
    throw new Error(`Missing stat "${key}" on replay run "${run.id}"`);
  }

  const num = Number(value);

  if (!Number.isFinite(num)) {
    throw new TypeError(
      `Non-numeric stat "${key}" (${String(value)}) on replay run "${run.id}"`
    );
  }

  return num;
};

export const requireBoolStat = (
  run: ReplayProviderRun,
  key: string
): boolean => {
  const value = run.stats[key];

  if (value !== true && value !== false) {
    throw new Error(`Missing boolean stat "${key}" on replay run "${run.id}"`);
  }

  return value;
};

const normalizeUsage = (raw: RawUsageJson): ReplayUsage => {
  const usage: ReplayUsage = {};

  if (raw.credits !== undefined) {
    usage.credits = raw.credits;
  }

  if (raw.costUsd !== undefined) {
    usage.costUsd = raw.costUsd;
  }

  if (raw.units !== undefined) {
    const units: Record<string, number> = {};

    for (const [key, val] of Object.entries(raw.units)) {
      if (val !== undefined) {
        units[key] = val;
      }
    }

    usage.units = units;
  }

  return usage;
};

const normalizeProvider = (raw: RawProviderJson): ReplayProviderRun => {
  const stats: Record<string, string | number | boolean> = {};

  for (const [key, val] of Object.entries(raw.stats)) {
    if (val !== undefined) {
      stats[key] = val;
    }
  }

  const run: ReplayProviderRun = {
    durationMs: raw.durationMs,
    httpCalls: raw.httpCalls,
    id: raw.id,
    label: raw.label,
    ok: raw.ok,
    stats,
  };

  if (raw.optionsNote !== undefined) {
    run.optionsNote = raw.optionsNote;
  }

  if (raw.error !== undefined) {
    run.error = raw.error;
  }

  if (raw.ttfbMs !== undefined) {
    run.ttfbMs = raw.ttfbMs;
  }

  if (raw.polls !== undefined) {
    run.polls = [...raw.polls];
  }

  if (raw.usage !== undefined) {
    run.usage = normalizeUsage(raw.usage);
  }

  if (raw.rawPreview !== undefined) {
    run.rawPreview = raw.rawPreview;
  }

  if (raw.rawBytes !== undefined) {
    run.rawBytes = raw.rawBytes;
  }

  return run;
};

const normalizeFixture = (
  capability: ReplayCapability,
  raw: RawFixtureJson
): ReplayFixture => ({
  capability,
  codeSnippet: raw.codeSnippet,
  defaultSpeed: toSpeed(raw.defaultSpeed),
  label: raw.label,
  providers: raw.providers.map(normalizeProvider),
  recordedAt: raw.recordedAt,
  requestSummary: raw.requestSummary,
  sdkVersion: raw.sdkVersion,
  summary: raw.summary,
  unrecordedProviders: [...raw.unrecordedProviders],
});

export const REPLAYS: Readonly<Record<ReplayCapability, ReplayFixture>> = {
  answer: normalizeFixture("answer", answerData),
  decide: normalizeFixture("decide", decideData),
  extract: normalizeFixture("extract", extractData),
  images: normalizeFixture("images", imagesData),
  map: normalizeFixture("map", mapData),
  parse: normalizeFixture("parse", parseData),
  read: normalizeFixture("read", readData),
  research: normalizeFixture("research", researchData),
  search: normalizeFixture("search", searchData),
};

export const REPLAY_LIST: readonly ReplayFixture[] = REPLAY_CAPABILITIES.map(
  (capability) => REPLAYS[capability]
);

/** Canonical provider order from the SDK capability matrix. */
export const CANONICAL_PROVIDER_ORDER: readonly string[] = PROVIDERS.map(
  (provider) => provider.label
);

/** Providers that do not offer a given capability, in canonical order. */
export const unsupportedProvidersFor = (
  capability: ReplayCapability
): string[] => {
  const row = CAPABILITY_ROWS.find((entry) => entry.name === capability);
  const supported = new Set(row?.providers);

  return CANONICAL_PROVIDER_ORDER.filter((label) => !supported.has(label));
};

/** Clean axis upper bound and tick positions (in ms) for a fixture. */
export interface ReplayAxis {
  maxMs: number;
  stepMs: number;
  ticksMs: number[];
  unit: "s" | "min";
}

const stepForSeconds = (slowest: number): number => {
  if (slowest <= 2500) {
    return 500;
  }

  if (slowest <= 5000) {
    return 1000;
  }

  if (slowest <= 12_000) {
    return 2000;
  }

  return 8000;
};

export const axisFor = (fixture: ReplayFixture): ReplayAxis => {
  const slowest = Math.max(
    500,
    ...fixture.providers.map((run) => run.durationMs)
  );

  const unit = slowest > 60_000 ? "min" : "s";
  const stepMs = unit === "min" ? 30_000 : stepForSeconds(slowest);
  const maxMs = Math.ceil(slowest / stepMs) * stepMs;
  const ticksMs: number[] = [];

  for (let ms = 0; ms <= maxMs; ms += stepMs) {
    ticksMs.push(ms);
  }

  return { maxMs, stepMs, ticksMs, unit };
};

export const formatAxisTick = (
  ms: number,
  unit: "s" | "min",
  stepMs: number,
  withUnit = true
): string => {
  if (unit === "min") {
    if (ms === 0) {
      return "0:00";
    }

    const minutes = Math.floor(ms / 60_000);
    const seconds = Math.round((ms % 60_000) / 1000);

    return `${minutes}:${String(seconds).padStart(2, "0")}`;
  }

  const seconds = ms / 1000;
  let num = seconds.toFixed(1);

  if (ms === 0) {
    num = "0";
  } else if (stepMs >= 5000) {
    num = String(seconds);
  }

  return withUnit ? `${num} s` : num;
};

export const formatBytes = (bytes: number | undefined): string => {
  if (bytes === undefined) {
    return "";
  }

  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} kB`;
};

export const formatCost = (run: ReplayProviderRun): string => {
  const { usage } = run;

  if (usage === undefined) {
    return "—";
  }

  if (usage.costUsd !== undefined) {
    return `$${usage.costUsd.toFixed(3)}`;
  }

  if (usage.credits !== undefined) {
    return `${usage.credits} ${usage.credits === 1 ? "credit" : "credits"}`;
  }

  const { units } = usage;

  if (units === undefined) {
    return "—";
  }

  if (units.sku_search !== undefined) {
    return `${units.sku_search} ${units.sku_search === 1 ? "search" : "searches"}`;
  }

  if (units.sku_extract_excerpts !== undefined) {
    return `${units.sku_extract_excerpts} extract`;
  }

  if (units.browser_ms !== undefined) {
    return `${(units.browser_ms / 1000).toFixed(1)} s browser`;
  }

  if (units.uptime_ms !== undefined) {
    return `${(units.uptime_ms / 1000).toFixed(1)} s VM`;
  }

  if (units.pages !== undefined) {
    return `${units.pages} ${units.pages === 1 ? "page" : "pages"}`;
  }

  if (units.input_tokens !== undefined) {
    return `${units.input_tokens.toLocaleString("en-US")} tok`;
  }

  return "—";
};

export const formatTimeForUnit = (ms: number, unit: "s" | "min"): string => {
  if (unit === "min") {
    const totalSeconds = Math.round(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;

    return `${minutes}:${String(seconds).padStart(2, "0")}`;
  }

  return `${(ms / 1000).toFixed(2)} s`;
};

export const hostOf = (rawUrl: string): string =>
  new URL(rawUrl).hostname.replace(/^www\./u, "");
