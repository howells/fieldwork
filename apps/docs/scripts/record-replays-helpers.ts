import path from "node:path";
import { performance } from "node:perf_hooks";

import type { Meta } from "@howells/fieldwork-sdk";
import { FieldworkError } from "@howells/fieldwork-sdk";

import sdkPkg from "../../../packages/fieldwork-sdk/package.json" with { type: "json" };
import type {
  ReplayCapability,
  ReplayError,
  ReplayFixture,
  ReplayPoll,
  ReplayProviderRun,
  ReplayUsage,
} from "../lib/replay-types";

export const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
export const OUT_DIR = path.resolve(import.meta.dirname, "../data/replays");
const ENV_PATH = path.join(REPO_ROOT, ".env.local");

try {
  process.loadEnvFile(ENV_PATH);
} catch {
  // Environment may already carry the keys.
}

const SDK_VERSION = sdkPkg.version;

const PROVIDER_ENV = {
  brave: "BRAVE_API_KEY",
  browserbase: "BROWSERBASE_API_KEY",
  exa: "EXA_API_KEY",
  firecrawl: "FIRECRAWL_API_KEY",
  kernel: "KERNEL_API_KEY",
  kitesurf: "KITESURF_API_KEY",
  llamaparse: "LLAMA_CLOUD_API_KEY",
  parallel: "PARALLEL_API_KEY",
  perplexity: "PERPLEXITY_API_KEY",
  reducto: "REDUCTO_API_KEY",
  serpapi: "SERPAPI_API_KEY",
  tavily: "TAVILY_API_KEY",
} as const satisfies Record<string, string>;

const LABELS = {
  brave: "Brave",
  browserbase: "Browserbase",
  exa: "Exa",
  firecrawl: "Firecrawl",
  kernel: "Kernel",
  kitesurf: "Kitesurf",
  llamaparse: "LlamaParse",
  parallel: "Parallel",
  perplexity: "Perplexity",
  reducto: "Reducto",
  serpapi: "SerpApi",
  tavily: "Tavily",
} as const satisfies Record<string, string>;

const PROVIDER_ENV_MAP = new Map<string, string>(Object.entries(PROVIDER_ENV));
const LABELS_MAP = new Map<string, string>(Object.entries(LABELS));

const envValue = (name: string): string | undefined =>
  // oxlint-disable-next-line no-restricted-properties -- manual recorder checks configured keys
  process.env[name];

export const hasKey = (providerId: string): boolean => {
  const keyName = PROVIDER_ENV_MAP.get(providerId);

  return keyName !== undefined && Boolean(envValue(keyName));
};

const SECRET_VALUES = Object.values(PROVIDER_ENV)
  .flatMap((name) => {
    const value = envValue(name);

    return name === PROVIDER_ENV.kitesurf && value !== undefined
      ? [value, ...value.split(":")]
      : [value];
  })
  .filter((value): value is string => value !== undefined && value.length >= 8);

export const assertNoSecrets = (text: string, label: string): void => {
  for (const secret of SECRET_VALUES) {
    if (text.includes(secret)) {
      throw new Error(`Refusing to write ${label}: secret value leaked`);
    }
  }
};

export const wordCount = (text: string | undefined): number => {
  if (text === undefined || text.trim() === "") {
    return 0;
  }

  return text.trim().split(/\s+/u).length;
};

export const truncateText = (
  text: string | undefined,
  maxChars: number
): string | undefined => {
  if (text === undefined) {
    return undefined;
  }

  if (text.length <= maxChars) {
    return text;
  }

  return `${text.slice(0, maxChars).trimEnd()}…`;
};

const SENSITIVE_FIELD_RE =
  /(?<prefix>"(?:csrf-token|google-apis-key|datadog-client-token|analytics-key|base_url|cdp_ws_url|webdriver_ws_url|session_id|set-cookie)"\s*:\s*)"[^"]*"/giu;

const SIGNED_QUERY_RE =
  /\?[^"\\]*(?:X-Amz-Signature|X-Amz-Security-Token)=[^"\\]*/gu;

interface RawSerialization {
  rawBytes: number;
  rawPreview: string;
}

const serializeRaw = (shaped: ShapedPayload): RawSerialization | undefined => {
  if (shaped.raw === undefined) {
    return undefined;
  }

  const rawJson = JSON.stringify(shaped.raw);
  const rawBytes = Buffer.byteLength(rawJson, "utf-8");

  // Rendered pages can carry credentials in tags or scripts, outside JSON fields.
  if (/<(?:!doctype\s+html|html|head|body)\b/iu.test(rawJson)) {
    return { rawBytes, rawPreview: "[Rendered HTML omitted]" };
  }

  const full = JSON.stringify(shaped.raw, null, 2)
    .replaceAll(SENSITIVE_FIELD_RE, '$<prefix>"[redacted]"')
    .replaceAll(SIGNED_QUERY_RE, "?[signed-params-redacted]");

  const maxChars = 2400;

  const rawPreview =
    full.length <= maxChars
      ? full
      : `${full.slice(0, maxChars).trimEnd()}\n… (${rawBytes.toLocaleString("en-US")} bytes total)`;

  return { rawBytes, rawPreview };
};

interface ObservedOutcome<T> {
  durationMs: number;
  ttfbMs?: number;
  httpCalls: number;
  polls?: ReplayPoll[];
  value?: T;
  error?: ReplayError;
}

const buildOutcome = <T>(
  durationMs: number,
  httpCalls: number,
  polls: ReplayPoll[],
  ttfbMs: number | undefined
): ObservedOutcome<T> => {
  const outcome: ObservedOutcome<T> = { durationMs, httpCalls };

  if (polls.length > 0) {
    outcome.polls = polls;
  }

  if (ttfbMs !== undefined) {
    outcome.ttfbMs = ttfbMs;
  }

  return outcome;
};

const observeCall = async <T>(
  run: (observedFetch: typeof fetch) => Promise<T>
): Promise<ObservedOutcome<T>> => {
  const start = performance.now();
  let ttfbMs: number | undefined;
  let httpCalls = 0;
  const polls: ReplayPoll[] = [];

  const observedFetch: typeof fetch = async (input, init) => {
    const callIndex = httpCalls;
    httpCalls += 1;
    const response = await fetch(input, init);
    const atMs = Math.round(performance.now() - start);

    if (callIndex === 0) {
      ttfbMs = atMs;
    } else {
      polls.push({ atMs, statusCode: response.status });
    }

    return response;
  };

  try {
    const value = await run(observedFetch);
    const durationMs = Math.round(performance.now() - start);
    const outcome = buildOutcome<T>(durationMs, httpCalls, polls, ttfbMs);
    outcome.value = value;

    return outcome;
  } catch (error) {
    const durationMs = Math.round(performance.now() - start);
    const outcome = buildOutcome<T>(durationMs, httpCalls, polls, ttfbMs);

    if (error instanceof FieldworkError) {
      const replayError: ReplayError = {
        code: error.code,
        message: error.message,
      };

      if (error.status !== undefined) {
        replayError.status = error.status;
      }

      outcome.error = replayError;
    } else {
      outcome.error = {
        code: "UnknownError",
        message: error instanceof Error ? error.message : String(error),
      };
    }

    return outcome;
  }
};

const cleanUsage = (meta: Meta | undefined): ReplayUsage | undefined => {
  const usage = meta?.usage;

  if (usage === undefined) {
    return undefined;
  }

  const out: ReplayUsage = {};

  if (usage.credits !== undefined) {
    out.credits = usage.credits;
  }

  if (usage.costUsd !== undefined) {
    out.costUsd = usage.costUsd;
  }

  if (usage.units !== undefined && Object.keys(usage.units).length > 0) {
    out.units = usage.units;
  }

  return Object.keys(out).length > 0 ? out : undefined;
};

export interface ShapedPayload {
  stats: Record<string, string | number | boolean>;
  result: object;
  meta?: Meta;
  raw?: unknown;
}

export interface ProviderTask<T> {
  id: string;
  optionsNote?: string;
  call: (observedFetch: typeof fetch) => Promise<T>;
  shape: (value: T) => ShapedPayload;
}

export interface CapabilityRunConfig<T> {
  capability: ReplayCapability;
  label: string;
  summary: string;
  defaultSpeed: 1 | 2 | 5;
  codeSnippet: string;
  requestSummary: string;
  tasks: readonly ProviderTask<T>[];
}

const buildRunRecord = <T>(
  task: ProviderTask<T>,
  outcome: ObservedOutcome<T>
): ReplayProviderRun => {
  const base: ReplayProviderRun = {
    durationMs: outcome.durationMs,
    httpCalls: outcome.httpCalls,
    id: task.id,
    label: LABELS_MAP.get(task.id) ?? task.id,
    ok: outcome.value !== undefined,
    stats: {},
  };

  if (task.optionsNote !== undefined) {
    base.optionsNote = task.optionsNote;
  }

  if (outcome.polls !== undefined) {
    base.polls = outcome.polls;
  }

  if (outcome.ttfbMs !== undefined) {
    base.ttfbMs = outcome.ttfbMs;
  }

  if (outcome.value === undefined) {
    if (outcome.error !== undefined) {
      base.error = outcome.error;
    }

    console.log(
      `  ${task.id}: ERROR ${outcome.error?.code ?? "Error"} (${outcome.durationMs}ms)`
    );

    return base;
  }

  const shaped = task.shape(outcome.value);
  const rawInfo = serializeRaw(shaped);
  const usage = cleanUsage(shaped.meta);
  base.result = shaped.result;
  base.stats = shaped.stats;

  if (rawInfo !== undefined) {
    base.rawBytes = rawInfo.rawBytes;
    base.rawPreview = rawInfo.rawPreview;
  }

  if (usage !== undefined) {
    base.usage = usage;
  }

  console.log(`  ${task.id}: ok (${outcome.durationMs}ms)`);

  return base;
};

export const runCapability = async <T>(
  config: CapabilityRunConfig<T>
): Promise<ReplayFixture> => {
  const unrecordedProviders = config.tasks
    .map((task) => task.id)
    .filter((id) => !hasKey(id))
    .map((id) => LABELS_MAP.get(id) ?? id);

  const activeTasks = config.tasks.filter((task) => hasKey(task.id));
  console.log(
    `Recording ${config.capability} across ${activeTasks.map((t) => t.id).join(", ")}...`
  );

  const runs = await Promise.all(
    activeTasks.map(async (task): Promise<ReplayProviderRun> => {
      const outcome = await observeCall(task.call);

      return buildRunRecord(task, outcome);
    })
  );

  runs.sort((a, b) => {
    if (a.ok !== b.ok) {
      return a.ok ? -1 : 1;
    }

    return a.durationMs - b.durationMs;
  });

  return {
    capability: config.capability,
    codeSnippet: config.codeSnippet,
    defaultSpeed: config.defaultSpeed,
    label: config.label,
    providers: runs,
    recordedAt: new Date().toISOString(),
    requestSummary: config.requestSummary,
    sdkVersion: SDK_VERSION,
    summary: config.summary,
    unrecordedProviders,
  };
};
