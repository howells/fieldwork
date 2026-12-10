# Fieldwork benchmark

Private assertion-based benchmark for `search`, `read` and `parse`. The scorer uses no LLM and makes no network calls. The corpus has 20 search cases, 20 read URLs and six original PDF fixtures covering seven pages.

Run from the repository root on Node 24.15 or later:

```sh
pnpm --filter @howells/fieldwork-bench build
pnpm --filter @howells/fieldwork-bench bench:dry -- --suite all
pnpm --filter @howells/fieldwork-bench bench:dry -- --suite search --providers exa,tavily --limit 3
pnpm --filter @howells/fieldwork-bench bench:score -- runs/capture.jsonl --out runs/score
```

Dry runs list every case/provider pair, unsupported filters and the cost reserve without reading credentials. They assume all keys are available. `--limit N` selects the first N cases across the selected suites.

Live runs require explicit approval under the repository's rules. Once approved, `bench:run` reads API keys from the root `.env.local`, skips missing keys, and records unsupported filter combinations without calling those providers. The default budget is USD 3.00; the full plan reserves USD 4.15, so it requires a sufficient explicit `--budget-usd`. Budgets above USD 5.00 also require `--allow-over-cap`. The dated reserves in `src/budget.ts` are conservative planning assumptions, not verified tariff quotes or an invoice limit. Retries are disabled.

`--out <capture.jsonl>` creates a new capture. `--resume <capture.jsonl>` skips every saved case/provider pair, including errors and skips, and appends new results to that file unless a different output is supplied. Completed providers are saved immediately; providers run concurrently within each case. The SDK owns asynchronous job polling. Resuming the capture deduplicates finished operations; it does not restart jobs from failed records.

Captures preserve SDK results and raw responses, redacting echoed credentials. Offline scoring produces Markdown and JSON with assertion/case pass rates, error/block rates, latency, polls, estimated/reported costs and Pareto frontiers. Unsupported pairs and missing keys are excluded from scoring denominators. Reported USD takes precedence when the SDK supplies it; otherwise the reserve is used. Providers cover different suites, so compare the grouped scores as well as aggregate scores.

Search assertions inspect the first five results. SerpApi Google exposes no result-count option; DataForSEO uses depth 10 because its depth counts SERP elements. Both complete SDK responses remain in the capture. Filters are sent only when the SDK supports them.

Parse requests enable Firecrawl blocks/pages and LlamaParse/Reducto word boxes. Geometry assertions compare normalized top-left coordinates against exact PDF text bounds in `fixtures/pdfs/manifest.json`. Large block boxes can score below the cell threshold. The hidden-text case checks every normalized text-bearing field, while raw transport data is retained only as evidence.

The PDFs, their text/layouts and embedded bitmap glyphs are original fixtures dedicated to the public domain under CC0 1.0. The subjects and numerical examples are illustrative. `build` regenerates the same PDF bytes and manifest, offline.
