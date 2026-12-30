import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseEnv } from "node:util";

import { REPO_ROOT } from "./paths.ts";
import { KEY_NAMES, PROVIDERS } from "./providers.ts";
import type { Provider } from "./types.ts";

/** Read only in the explicit live branch. Configuration stays in CLI flags;
 * this file reads credentials only, and never emits names or values.
 */
export const loadKeys = async (
  root = REPO_ROOT
): Promise<Map<Provider, string>> => {
  let text: string;

  try {
    text = await readFile(path.join(root, ".env.local"), "utf-8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return new Map();
    }

    throw new Error("Unable to read the repository credential file", {
      cause: error,
    });
  }

  const environment = parseEnv(text);
  const keys = new Map<Provider, string>();

  for (const provider of PROVIDERS) {
    const value = environment[KEY_NAMES[provider]];

    if (value !== undefined && value.trim().length > 0) {
      keys.set(provider, value.trim());
    }
  }

  return keys;
};
