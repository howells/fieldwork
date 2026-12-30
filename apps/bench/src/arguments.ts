import { parseArgs } from "node:util";

import { PROVIDERS } from "./providers.ts";
import type { RunOptions } from "./types.ts";

const positiveNumber = (value: string, name: string): number => {
  const number = Number(value);

  if (!Number.isFinite(number) || number <= 0) {
    throw new Error(`${name} must be positive and finite`);
  }

  return number;
};

export const parseArguments = (args: string[]): RunOptions => {
  // pnpm forwards an extra separator with `bench:dry -- --suite all`.
  const { values } = parseArgs({
    args: args.filter((argument) => argument !== "--"),
    options: {
      "allow-over-cap": { default: false, type: "boolean" },
      "budget-usd": { default: "3.00", type: "string" },
      "dry-run": { default: false, type: "boolean" },
      limit: { type: "string" },
      out: { type: "string" },
      providers: { type: "string" },
      resume: { type: "string" },
      suite: { default: "all", type: "string" },
    },
    strict: true,
  });

  const { suite } = values;

  if (
    suite !== "all" &&
    suite !== "search" &&
    suite !== "read" &&
    suite !== "parse"
  ) {
    throw new Error("--suite must be search, read, parse or all");
  }

  const names = values.providers?.split(",").map((name) => name.trim());

  if (
    names !== undefined &&
    names.some((name) => !PROVIDERS.some((provider) => provider === name))
  ) {
    throw new Error("Unknown --providers entry");
  }

  const providers =
    names === undefined
      ? undefined
      : PROVIDERS.filter((provider) => names.includes(provider));

  const limit =
    values.limit === undefined
      ? undefined
      : positiveNumber(values.limit, "--limit");

  if (limit !== undefined && !Number.isSafeInteger(limit)) {
    throw new Error("--limit must be a whole number");
  }

  return {
    allowOverCap: values["allow-over-cap"],
    budgetUsd: positiveNumber(values["budget-usd"], "--budget-usd"),
    dryRun: values["dry-run"],
    limit,
    out: values.out,
    providers,
    resume: values.resume,
    suite,
  };
};
