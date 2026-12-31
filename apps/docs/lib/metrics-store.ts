// Private, per-call records. The same allowlist is used on the way in and out.
// In particular, no error text, job IDs or provider-defined usage keys pass it.
import type { GatewayCall } from "@howells/fieldwork-mcp";
import * as z from "zod/mini";

const ttlMs = 30 * 24 * 60 * 60 * 1000;
const prefix = "fieldwork:call:";
const id = z.string().check(z.regex(/^[\w-]{43}$/u));
const count = z.optional(z.number());

const Summary = z.object({
  agentId: z.string(),
  durationMs: z.number(),
  errorCode: z.optional(z.string()),
  outcome: z.enum(["success", "error"]),
  provider: z.optional(z.string()),
  requestId: z.uuid(),
  startedAt: z.number(),
  tool: z.string(),
  transport: z.enum(["http", "mcp"]),
  usage: z.optional(
    z.object({
      costUsd: count,
      credits: count,
      units: z.optional(
        z.object({
          browser_ms: count,
          inputTokens: count,
          input_tokens: count,
          outputTokens: count,
          output_tokens: count,
          pages: count,
          queries: count,
          requests: count,
          searches: count,
          tokensIn: count,
          tokensOut: count,
          uptime_ms: count,
        })
      ),
    })
  ),
});

const RecordSchema = z.extend(Summary, {
  metrics: z.object({
    badStatusPages: count,
    content: z.optional(z.boolean()),
    cutFields: count,
    emptyPages: count,
    emptyPagesAfterCut: count,
    failedPages: count,
    limit: count,
    maxAge: count,
    maxCharacters: count,
    omittedCharacters: count,
    partial: z.optional(z.boolean()),
    queryId: z.optional(id),
    requestFingerprint: z.optional(id),
    requestedUrls: z.number(),
    resultUrlIds: z.optional(z.array(id)),
    resumed: z.boolean(),
    returnedPages: count,
    returnedResults: count,
    urlIds: z.array(id),
    warnings: count,
  }),
});

export type CallRecord = z.infer<typeof RecordSchema>;

/** Operational logs never contain fingerprints. */
export const callSummary = (entry: GatewayCall) => z.parse(Summary, entry);

const command = async (
  environment: NodeJS.ProcessEnv,
  args: readonly (string | number)[]
) => {
  const url = environment.KV_REST_API_URL;

  const token =
    args[0] === "SET"
      ? environment.KV_REST_API_TOKEN
      : environment.KV_REST_API_READ_ONLY_TOKEN;

  if (url === undefined || url === "" || token === undefined || token === "") {
    throw new Error("Missing Fieldwork metrics store credentials");
  }

  const response = await fetch(url, {
    body: JSON.stringify(args),
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(3000),
  });

  // The store can echo the command in errors. Never pass its message through.
  if (!response.ok) {
    throw new Error(`Metrics store returned HTTP ${response.status}`);
  }

  const reply = z.parse(z.object({ result: z.json() }), await response.json());

  return reply.result;
};

/** One atomic write with an absolute expiry, even if delivery is retried. */
export const saveCall = async (
  entry: GatewayCall,
  environment: NodeJS.ProcessEnv
): Promise<void> => {
  const record = z.parse(RecordSchema, entry);

  const args = [
    "SET",
    prefix + record.requestId,
    JSON.stringify(record),
    "PXAT",
    record.startedAt + record.durationMs + ttlMs,
  ];

  const result = await command(environment, args);

  if (result !== "OK") {
    throw new Error("The metrics write was not acknowledged");
  }
};

/** SCAN may return the same key twice. A key can expire before MGET. */
export const readCalls = async (environment: NodeJS.ProcessEnv) => {
  const calls = new Map<string, CallRecord>();

  const scanPage = async (cursor: string): Promise<void> => {
    const scan = await command(environment, [
      "SCAN",
      cursor,
      "MATCH",
      `${prefix}*`,
      "COUNT",
      100,
    ]);

    const [next, keys] = z.parse(
      z.tuple([z.string(), z.array(z.string())]),
      scan
    );

    if (keys.length > 0) {
      const batch = await command(environment, ["MGET", ...keys]);

      for (const value of z.parse(z.array(z.nullable(z.string())), batch)) {
        if (value !== null) {
          const record = z.parse(RecordSchema, JSON.parse(value));
          calls.set(record.requestId, record);
        }
      }
    }

    if (next !== "0") {
      await scanPage(next);
    }
  };

  await scanPage("0");

  return [...calls.values()];
};
