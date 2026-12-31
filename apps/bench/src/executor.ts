import { readFile } from "node:fs/promises";
import path from "node:path";

import type {
  DocumentInput,
  Page,
  ParsedDocument,
  SearchResponse,
} from "@howells/fieldwork-sdk";

import { PDF_DIRECTORY } from "./paths.ts";
import { FACTORIES } from "./providers.ts";
import type { BenchResult, PlanEntry, Provider, SearchCase } from "./types.ts";

interface ClientConfig {
  apiKey: string;
  fetch: typeof fetch;
  retries: 0;
}

const CALL_OPTIONS = { retries: 0, timeout: 120_000 };
const LLAMA_POLL = /^\/api\/v2\/parse\/[^/]+$/u;
const REDUCTO_POLL = /^\/job\/[^/]+$/u;

export interface ExecutionResult {
  result: BenchResult;
  polls: number;
}

export type Executor = (entry: PlanEntry) => Promise<ExecutionResult>;

const search = async (
  provider: Provider,
  config: ClientConfig,
  testCase: SearchCase
): Promise<SearchResponse> => {
  const options = {
    ...CALL_OPTIONS,
    ...testCase.options,
    limit: testCase.limit,
  };

  switch (provider) {
    case "exa": {
      return await FACTORIES.exa(config).operations.search(
        testCase.query,
        options
      );
    }

    case "firecrawl": {
      return await FACTORIES.firecrawl(config).operations.search(
        testCase.query,
        options
      );
    }

    case "tavily": {
      return await FACTORIES.tavily(config).operations.search(
        testCase.query,
        options
      );
    }

    case "parallel": {
      return await FACTORIES.parallel(config).operations.search(
        testCase.query,
        options
      );
    }

    case "perplexity": {
      return await FACTORIES.perplexity(config).operations.search(
        testCase.query,
        options
      );
    }

    case "brave": {
      return await FACTORIES.brave(config).operations.search(
        testCase.query,
        options
      );
    }

    case "browserbase": {
      return await FACTORIES.browserbase(config).operations.search(
        testCase.query,
        { ...CALL_OPTIONS, limit: testCase.limit }
      );
    }

    case "serpapi": {
      return await FACTORIES.serpapi(config).operations.search(testCase.query, {
        ...CALL_OPTIONS,
        ...testCase.options,
      });
    }

    case "dataforseo": {
      return await FACTORIES.dataforseo(config).operations.search(
        testCase.query,
        { ...CALL_OPTIONS, ...testCase.options, depth: 10 }
      );
    }

    case "kernel":
    case "kitesurf":
    case "llamaparse":
    case "reducto": {
      throw new Error(`${provider} has no search capability`);
    }
  }

  throw new Error("Unknown search provider");
};

const read = async (
  provider: Provider,
  config: ClientConfig,
  url: string
): Promise<Page> => {
  switch (provider) {
    case "exa": {
      return await FACTORIES.exa(config).operations.read(url, CALL_OPTIONS);
    }

    case "firecrawl": {
      return await FACTORIES.firecrawl(config).operations.read(
        url,
        CALL_OPTIONS
      );
    }

    case "tavily": {
      return await FACTORIES.tavily(config).operations.read(url, CALL_OPTIONS);
    }

    case "parallel": {
      return await FACTORIES.parallel(config).operations.read(
        url,
        CALL_OPTIONS
      );
    }

    case "browserbase": {
      return await FACTORIES.browserbase(config).operations.read(
        url,
        CALL_OPTIONS
      );
    }

    case "kernel": {
      return await FACTORIES.kernel(config).operations.read(url, CALL_OPTIONS);
    }

    case "kitesurf": {
      return await FACTORIES.kitesurf(config).operations.read(
        url,
        CALL_OPTIONS
      );
    }

    case "brave":
    case "serpapi":
    case "dataforseo":
    case "perplexity":
    case "llamaparse":
    case "reducto": {
      throw new Error(`${provider} has no read capability`);
    }
  }

  throw new Error("Unknown read provider");
};

const parse = async (
  provider: Provider,
  config: ClientConfig,
  document: DocumentInput
): Promise<ParsedDocument> => {
  switch (provider) {
    case "firecrawl": {
      return await FACTORIES.firecrawl(config).operations.parse(document, {
        ...CALL_OPTIONS,
        blocks: true,
        pages: true,
      });
    }

    case "llamaparse": {
      return await FACTORIES.llamaparse(config).operations.parse(document, {
        ...CALL_OPTIONS,
        wordBoxes: true,
      });
    }

    case "reducto": {
      return await FACTORIES.reducto(config).operations.parse(document, {
        ...CALL_OPTIONS,
        wordBoxes: true,
      });
    }

    case "exa":
    case "tavily":
    case "parallel":
    case "perplexity":
    case "brave":
    case "serpapi":
    case "dataforseo":
    case "browserbase":
    case "kernel":
    case "kitesurf": {
      throw new Error(`${provider} has no parse capability`);
    }
  }

  throw new Error("Unknown parse provider");
};

export class ExecutionFailureError extends Error {
  override readonly name = "ExecutionFailureError";
  readonly polls: number;

  constructor(cause: unknown, polls: number) {
    super("Benchmark operation failed", { cause });
    this.polls = polls;
  }
}

/** The only function that can reach provider APIs; callers must pass explicit
 * keys after budget validation. SDK runJob owns all polling and job resumption.
 */
export const createExecutor =
  (
    keys: ReadonlyMap<Provider, string>,
    transport: typeof fetch = fetch
  ): Executor =>
  async (entry) => {
    const apiKey = keys.get(entry.provider);

    if (apiKey === undefined || entry.status !== "ready") {
      throw new Error("Executor requires a ready pair with a key");
    }

    let polls = 0;

    const trackedFetch: typeof fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);

      const method =
        init?.method ?? (input instanceof Request ? input.method : "GET");

      if (
        method === "GET" &&
        ((entry.provider === "llamaparse" && LLAMA_POLL.test(url.pathname)) ||
          (entry.provider === "reducto" && REDUCTO_POLL.test(url.pathname)))
      ) {
        polls += 1;
      }

      return await transport(input, init);
    };

    const config: ClientConfig = { apiKey, fetch: trackedFetch, retries: 0 };

    try {
      const { testCase } = entry;
      let result: BenchResult;

      switch (testCase.suite) {
        case "search": {
          result = await search(entry.provider, config, testCase);
          break;
        }

        case "read": {
          result = await read(entry.provider, config, testCase.url);
          break;
        }

        case "parse": {
          const data = await readFile(path.join(PDF_DIRECTORY, testCase.file));
          result = await parse(entry.provider, config, {
            data,
            name: testCase.file,
          });
          break;
        }
      }

      return { polls, result };
    } catch (error) {
      throw new ExecutionFailureError(error, polls);
    }
  };
