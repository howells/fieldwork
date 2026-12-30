import { appendFile, readFile } from "node:fs/promises";

import { isBenchRecord } from "./record-validation.ts";
import type { BenchRecord } from "./types.ts";

export const readRecords = async (path: string): Promise<BenchRecord[]> => {
  const text = await readFile(path, "utf-8");
  const records: BenchRecord[] = [];

  for (const [index, line] of text.split("\n").entries()) {
    if (line.trim().length === 0) {
      continue;
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(line);
    } catch (error) {
      throw new Error(`Invalid JSONL at line ${index + 1}`, { cause: error });
    }

    if (!isBenchRecord(parsed)) {
      throw new Error(`Invalid benchmark record at line ${index + 1}`);
    }

    records.push(parsed);
  }

  return records;
};

export const serializeRecord = (
  record: BenchRecord,
  secrets: readonly string[] = []
): string => {
  let json = JSON.stringify(record);

  for (const secret of secrets) {
    if (secret.length === 0) {
      continue;
    }

    const escaped = JSON.stringify(secret).slice(1, -1);
    json = json.replaceAll(escaped, "[REDACTED]");
    json = json.replaceAll(encodeURIComponent(secret), "[REDACTED]");
  }

  return `${json}\n`;
};

export const appendRecord = async (
  path: string,
  record: BenchRecord,
  secrets: readonly string[] = []
): Promise<void> => {
  await appendFile(path, serializeRecord(record, secrets), "utf-8");
};
