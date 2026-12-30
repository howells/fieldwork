import { describe, expect, it } from "vitest";

import type { ImageCandidate } from "../../src/image/collect.js";
import { rankImages } from "../../src/image/rank.js";

const layout = { height: 400, lcp: false, top: 0, width: 600 };
const context = { alt: "", chrome: false, figure: false, layout };

describe("rankImages at the scale of a large rendered page", () => {
  it("ranks one image laid out more times than one call can take as arguments", () => {
    const candidates: ImageCandidate[] = Array.from(
      { length: 150_000 },
      (_, element) => ({
        context,
        element,
        source: "img",
        url: "https://shop.test/a.jpg",
      })
    );

    // A measured size marks the page as rendered, so the layout boxes rank it.
    const measured = new Map([
      ["https://shop.test/a.jpg", { height: 400, width: 600 }],
    ]);

    const images = rankImages(candidates, measured);

    expect(images.map((image) => image.url)).toStrictEqual([
      "https://shop.test/a.jpg",
    ]);
  });

  it("groups a chain of elements longer than the stack is deep", () => {
    // Each element names its own image and the next one's, so the groups chain.
    const length = 20_000;

    const candidates: ImageCandidate[] = Array.from(
      { length },
      (_, index) => length - 1 - index
    ).flatMap((element) => [
      {
        context,
        element,
        source: "img",
        url: `https://shop.test/${element}.jpg`,
      },
      {
        context,
        element,
        source: "img",
        url: `https://shop.test/${element + 1}.jpg`,
      },
    ]);

    expect(rankImages(candidates).length).toBeGreaterThan(0);
  });
});
