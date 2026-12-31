import { env, stdout } from "node:process";

import { metricsReport } from "../lib/metrics-report.ts";
import { readCalls } from "../lib/metrics-store.ts";

const calls = await readCalls(env);

const report = {
  calls: calls.length,
  groups: metricsReport(calls),
  oldest: calls.length
    ? new Date(Math.min(...calls.map((call) => call.startedAt))).toISOString()
    : null,
  through: new Date().toISOString(),
};

stdout.write(`${JSON.stringify(report, null, 2)}\n`);
