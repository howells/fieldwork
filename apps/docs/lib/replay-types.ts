export const REPLAY_CAPABILITIES = [
  "search",
  "read",
  "extract",
  "answer",
  "research",
  "images",
  "map",
  "parse",
  "decide",
] as const;

export type ReplayCapability = (typeof REPLAY_CAPABILITIES)[number];

export interface ReplayPoll {
  atMs: number;
  statusCode: number;
}

export interface ReplayUsage {
  credits?: number;
  costUsd?: number;
  units?: Record<string, number>;
}

export interface ReplayError {
  code: string;
  message: string;
  status?: number;
}

export interface ReplayProviderRun {
  id: string;
  label: string;
  optionsNote?: string;
  ok: boolean;
  error?: ReplayError;
  durationMs: number;
  ttfbMs?: number;
  httpCalls: number;
  polls?: ReplayPoll[];
  usage?: ReplayUsage;
  stats: Record<string, string | number | boolean>;
  result?: unknown;
  rawPreview?: string;
  rawBytes?: number;
}

export interface ReplayFixture {
  capability: ReplayCapability;
  label: string;
  summary: string;
  recordedAt: string;
  sdkVersion: string;
  defaultSpeed: 1 | 2 | 5;
  codeSnippet: string;
  requestSummary: string;
  unrecordedProviders: string[];
  providers: ReplayProviderRun[];
}
