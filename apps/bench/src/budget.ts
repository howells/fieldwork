import { PROVIDERS } from "./providers.ts";
import type { PlanEntry, Provider, Suite } from "./types.ts";

/** Planning reserves dated 2026-12-10, in USD per operation (parse: per page).
 * These deliberately include headroom; they are assumptions, not tariff quotes.
 * No retries, generated answers, research or LLM judge calls are in this plan.
 */
export const COST_ESTIMATES: Record<
  Suite,
  Partial<Record<Provider, number>>
> = {
  parse: { firecrawl: 0.03, llamaparse: 0.05, reducto: 0.05 },
  read: {
    browserbase: 0.015,
    exa: 0.005,
    firecrawl: 0.01,
    kernel: 0.03,
    // Cloudflare Browser Run Kitesurf beta is free as of 2026-12-31.
    // https://developers.cloudflare.com/browser-run/kitesurf/
    kitesurf: 0,
    parallel: 0.005,
    tavily: 0.004,
  },
  search: {
    brave: 0.005,
    browserbase: 0.015,
    dataforseo: 0.005,
    exa: 0.01,
    firecrawl: 0.015,
    parallel: 0.01,
    perplexity: 0.01,
    serpapi: 0.015,
    tavily: 0.016,
  },
};

export const roundUsd = (value: number): number =>
  Math.round(value * 1_000_000) / 1_000_000;

export interface ProviderEstimate {
  provider: Provider;
  search: number;
  read: number;
  parse: number;
  calls: number;
  skipped: number;
  maxEstimatedUsd: number;
}

export interface PlanEstimate {
  providers: ProviderEstimate[];
  totalCalls: number;
  skipped: number;
  maxEstimatedUsd: number;
}

export const estimateCall = (
  suite: Suite,
  provider: Provider,
  pages = 1
): number => {
  const estimate = COST_ESTIMATES[suite][provider];

  if (estimate === undefined) {
    throw new Error(`No cost estimate for ${suite}/${provider}`);
  }

  return roundUsd(estimate * pages);
};

export const estimatePlan = (plan: readonly PlanEntry[]): PlanEstimate => {
  const providers = PROVIDERS.filter((provider) =>
    plan.some((entry) => entry.provider === provider)
  ).map((provider) => {
    const entries = plan.filter((entry) => entry.provider === provider);
    const calls = entries.filter((entry) => entry.status === "ready");

    return {
      calls: calls.length,
      maxEstimatedUsd: roundUsd(
        calls.reduce((sum, entry) => sum + entry.estimatedCostUsd, 0)
      ),
      parse: calls.filter((entry) => entry.testCase.suite === "parse").length,
      provider,
      read: calls.filter((entry) => entry.testCase.suite === "read").length,
      search: calls.filter((entry) => entry.testCase.suite === "search").length,
      skipped: entries.length - calls.length,
    };
  });

  return {
    maxEstimatedUsd: roundUsd(
      providers.reduce((sum, provider) => sum + provider.maxEstimatedUsd, 0)
    ),
    providers,
    skipped: providers.reduce((sum, provider) => sum + provider.skipped, 0),
    totalCalls: providers.reduce((sum, provider) => sum + provider.calls, 0),
  };
};

export const assertBudget = (
  estimate: PlanEstimate,
  budgetUsd: number,
  allowOverCap = false
): void => {
  if (!Number.isFinite(budgetUsd) || budgetUsd <= 0) {
    throw new Error("--budget-usd must be positive and finite");
  }

  if (budgetUsd > 5 && !allowOverCap) {
    throw new Error("The USD 5.00 cap requires --allow-over-cap");
  }

  if (estimate.maxEstimatedUsd > budgetUsd) {
    throw new Error(
      `Refusing live run: estimated USD ${estimate.maxEstimatedUsd.toFixed(6)} exceeds budget USD ${budgetUsd.toFixed(6)}`
    );
  }
};
