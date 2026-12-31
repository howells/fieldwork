import { defineConfig } from "tsdown";

export default defineConfig({
  clean: false,
  dts: true,
  entry: {
    brave: "src/adapters/brave.ts",
    browserbase: "src/adapters/browserbase.ts",
    dataforseo: "src/adapters/dataforseo.ts",
    exa: "src/adapters/exa.ts",
    firecrawl: "src/adapters/firecrawl.ts",
    image: "src/image.ts",
    index: "src/index.ts",
    kernel: "src/adapters/kernel.ts",
    kitesurf: "src/adapters/kitesurf.ts",
    llamaparse: "src/adapters/llamaparse.ts",
    parallel: "src/adapters/parallel.ts",
    perplexity: "src/adapters/perplexity.ts",
    reducto: "src/adapters/reducto.ts",
    serpapi: "src/adapters/serpapi.ts",
    tavily: "src/adapters/tavily.ts",
    tools: "src/tools.ts",
    zyte: "src/adapters/zyte.ts",
  },
  format: ["esm"],
  outExtensions: () => ({ dts: ".d.ts", js: ".js" }),
  sourcemap: false,
});
