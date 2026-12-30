// The one test below the `bestImages` seam: the collector runs as a page
// script, so its built source must work with nothing in scope but globals.

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createDocument } from "@mixmark-io/domino";
import { describe, expect, it } from "vitest";

import type { CollectDocument, ImageCandidate } from "../../src/image.js";

const built = fileURLToPath(new URL("../../dist/image.js", import.meta.url));

const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf-8");

type Collect = (document: CollectDocument, baseUrl: string) => ImageCandidate[];

/** The built collector's page-script source, evaluated with only globals in scope. */
const isolatedCollector = async (): Promise<Collect> => {
  if (!existsSync(built)) {
    throw new Error("dist/image.js is missing; run `pnpm build` first");
  }

  const { collectImagesSource }: { collectImagesSource: string } = await import(
    built
  );

  // oxlint-disable-next-line eslint/no-new-func, typescript/no-implied-eval, typescript/no-unsafe-call, typescript/no-unsafe-assignment -- evaluating the collector's source with only globals in scope is what this test proves
  const isolated: Collect = new Function(`return (${collectImagesSource});`)();

  return isolated;
};

/** The collector as built, called directly. */
const builtCollector = async (): Promise<Collect> => {
  const { collectImages }: { collectImages: Collect } = await import(built);

  return collectImages;
};

describe("collectImages as a page script", () => {
  it.each(["shop.html", "news.html", "blog.html", "portfolio.html"])(
    "gathers the same candidates from %s with nothing in scope",
    async (page) => {
      const collectImages = await builtCollector();
      const isolated = await isolatedCollector();
      const html = fixture(page);
      const base = "https://site.test/page";

      const candidates = isolated(createDocument(html), base);

      expect(candidates.length).toBeGreaterThan(0);
      expect(candidates).toStrictEqual(
        collectImages(createDocument(html), base)
      );
    }
  );

  it("reads noscript fallbacks the same as text, as a browser exposes them, and as elements, as domino parses them", async () => {
    const isolated = await isolatedCollector();
    const html = fixture("blog.html");
    const asElements = createDocument(html);
    const asText = createDocument(html);
    // Replace each noscript's parsed elements with one text node of the same markup.
    Array.from(asText.querySelectorAll("noscript"), (noscript) =>
      Object.assign(noscript, { textContent: noscript.innerHTML })
    );

    const fromText = isolated(asText, "https://blog.test/hebrides");

    expect(
      fromText.filter((candidate) => candidate.source === "noscript")
    ).toHaveLength(2);
    expect(fromText).toStrictEqual(
      isolated(asElements, "https://blog.test/hebrides")
    );
  });
});
