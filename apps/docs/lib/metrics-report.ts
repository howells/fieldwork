import type { CallRecord } from "./metrics-store.ts";

const minute = 60_000;
const day = 24 * 60 * minute;
const followUpWindow = 30 * minute;

const ended = (call: CallRecord) => call.startedAt + call.durationMs;

// A later read is evidence of interest in a result, not a judgement about
// relevance. Match only the same agent key and only after the search finished.
const searchFollowUps = (calls: readonly CallRecord[]) => {
  const nextRead = new Map<string, number>();
  const nextQuery = new Map<string, CallRecord>();
  const followed = new Set<string>();
  const switched = new Set<string>();

  // Walk backwards. This also handles concurrent searches whose completions
  // interleave with reads. The nearest read after completion is sufficient.
  const events = calls
    .filter((call) =>
      ["search_web", "read_page", "read_pages"].includes(call.tool)
    )
    .flatMap((call) => {
      const start = { at: call.startedAt, call, completed: false };

      return call.tool === "search_web"
        ? [start, { at: ended(call), call, completed: true }]
        : [start];
    })
    .toSorted(
      (a, b) => b.at - a.at || Number(b.completed) - Number(a.completed)
    );

  for (const { at, call, completed } of events) {
    const key = (url: string) => `${call.agentId}:${url}`;

    if (completed) {
      if (
        (call.metrics.resultUrlIds ?? []).some((url) => {
          const read = nextRead.get(key(url));

          return read !== undefined && read - at <= followUpWindow;
        })
      ) {
        followed.add(call.requestId);
      }

      const next =
        call.metrics.queryId === undefined
          ? undefined
          : nextQuery.get(key(call.metrics.queryId));

      if (
        next !== undefined &&
        next.startedAt - at <= followUpWindow &&
        call.provider !== undefined &&
        next.provider !== call.provider
      ) {
        switched.add(call.requestId);
      }
    } else if (call.tool === "search_web") {
      if (call.metrics.queryId !== undefined && call.provider !== undefined) {
        nextQuery.set(key(call.metrics.queryId), call);
      }
    } else if (!call.metrics.resumed) {
      for (const url of call.metrics.urlIds) {
        nextRead.set(key(url), at);
      }
    }
  }

  return { followed, switched };
};

// Model a fixed 24-hour window from the original completion. A repeat never
// renews that window. Explicit freshness requirements and partial or empty
// results stay out of this estimate.
const repeatCounts = (calls: readonly CallRecord[]) => {
  const fetched = new Map<string, number>();
  let comparable = 0;
  let repeats = 0;

  for (const call of calls) {
    const m = call.metrics;
    const fingerprint = m.requestFingerprint;

    if (
      fingerprint === undefined ||
      call.outcome !== "success" ||
      m.resumed ||
      m.maxAge !== undefined ||
      m.partial === true ||
      (m.failedPages ?? 0) > 0 ||
      (m.emptyPages ?? 0) > 0 ||
      (m.badStatusPages ?? 0) > 0 ||
      m.returnedPages === 0 ||
      m.returnedResults === 0
    ) {
      continue;
    }

    comparable += 1;
    const previous = fetched.get(fingerprint);

    if (previous !== undefined && call.startedAt < previous + day) {
      if (call.startedAt >= previous) {
        repeats += 1;
      } else {
        fetched.set(fingerprint, Math.min(previous, ended(call)));
      }
    } else {
      fetched.set(fingerprint, ended(call));
    }
  }

  return { comparable, repeats };
};

const total = (values: (number | undefined)[]) => {
  const present = values.filter((value) => value !== undefined);

  return present.length
    ? present.reduce((sum, value) => sum + value, 0)
    : undefined;
};

const counts = (values: string[]) =>
  Object.fromEntries(
    [...Map.groupBy(values, (value) => value)].map(([value, rows]) => [
      value,
      rows.length,
    ])
  );

/** Report aggregates only. No fingerprint or request identifier is printed. */
export const metricsReport = (records: readonly CallRecord[]) => {
  const calls = records.toSorted((a, b) => a.startedAt - b.startedAt);
  const { followed, switched } = searchFollowUps(calls);

  const groups = Map.groupBy(
    calls,
    (call) => `${call.tool}/${call.provider ?? "unselected"}`
  );

  return [...groups.entries()].map(([group, items]) => {
    const success = items.filter((call) => call.outcome === "success");

    const times = success
      .map((item) => item.durationMs)
      .toSorted((a, b) => a - b);

    const metrics = success.map((call) => call.metrics);
    const failures = items.filter((call) => call.outcome === "error");

    const searches = success.filter(
      (call) => (call.metrics.resultUrlIds?.length ?? 0) > 0
    );

    const usd = items.map((call) => call.usage?.costUsd);
    const credits = items.map((call) => call.usage?.credits);

    return {
      group,
      calls: items.length,
      transports: counts(items.map((item) => item.transport)),
      errors: failures.length,
      errorCodes: counts(failures.map((item) => item.errorCode ?? "unknown")),
      successP50ms: times[Math.ceil(times.length / 2) - 1],
      successP95ms: times[Math.ceil(times.length * 0.95) - 1],
      cut: metrics.filter((m) => (m.cutFields ?? 0) > 0).length,
      partial: metrics.filter((m) => m.partial === true).length,
      withWarnings: metrics.filter((m) => (m.warnings ?? 0) > 0).length,
      empty: metrics.filter(
        (m) =>
          m.returnedResults === 0 ||
          m.returnedPages === 0 ||
          (m.emptyPages ?? 0) > 0
      ).length,
      badStatusPages: total(metrics.map((m) => m.badStatusPages)),
      batchesWithFailures: metrics.filter((m) => (m.failedPages ?? 0) > 0)
        .length,
      failedPages: total(metrics.map((m) => m.failedPages)),
      returnedPages: total(metrics.map((m) => m.returnedPages)),
      emptyPages: total(metrics.map((m) => m.emptyPages)),
      emptyPagesAfterCut: total(metrics.map((m) => m.emptyPagesAfterCut)),
      fresh: items.filter((call) => call.metrics.maxAge === 0).length,
      ...repeatCounts(items),
      search:
        items[0]?.tool === "search_web"
          ? {
              nonempty: searches.length,
              withContent: searches.filter(
                (call) => call.metrics.content === true
              ).length,
              followedByRead: searches.filter((call) =>
                followed.has(call.requestId)
              ).length,
              followedByProviderChange: items.filter((call) =>
                switched.has(call.requestId)
              ).length,
            }
          : undefined,
      reportedUsd: total(usd),
      callsReportingUsd: usd.filter((value) => value !== undefined).length,
      reportedCredits: total(credits),
      callsReportingCredits: credits.filter((value) => value !== undefined)
        .length,
    };
  });
};
