import { describe, expect, it } from "vitest";

import { bestImages, resolveOriginal } from "../../src/image.js";
import { nth } from "../helpers.js";
import { kernelReading } from "./kernel-reading.js";

const page = "https://site.test/story";

/** The best image on a page whose one content image is `src`. */
const bestOf = async (img: string) => {
  const { web } = kernelReading(
    page,
    `<html><body><main><img src="${img}" alt="A photo"></main></body></html>`
  );

  const { images } = await bestImages(web, page, { render: "never" });

  return nth(images, 0);
};

describe("each image at its largest original", () => {
  it("rewrites a Condé Nast resized copy to its master, unverified, keeping the page's URL", async () => {
    const shown =
      "https://media.houseandgarden.co.uk/photos/63e509b43404638ef031982b/1:1/w_1600%2Cc_limit/filename.jpg";

    const image = await bestOf(shown);

    expect(image).toMatchObject({
      url: "https://media.houseandgarden.co.uk/photos/63e509b43404638ef031982b/master/w_2560,c_limit/image.jpg",
      variants: [shown],
      verified: false,
    });
  });

  it.each([
    {
      cdn: "Cloudinary",
      original: "https://res.cloudinary.com/demo/image/upload/v1234/sample.jpg",
      shown:
        "https://res.cloudinary.com/demo/image/upload/w_400,h_300,c_fill/v1234/sample.jpg",
    },
    {
      cdn: "Cloudflare Images",
      original: "https://example.com/original.jpg",
      shown:
        "https://example.com/cdn-cgi/image/width=800,quality=80/https://example.com/original.jpg",
    },
    {
      cdn: "Fastly IO",
      original: "https://www.fastly.io/image.jpg",
      shown: "https://www.fastly.io/image.jpg?width=300&fit=crop&bg-color=fff",
    },
    {
      cdn: "Shopify",
      original:
        "https://polinas-potent-potions.myshopify.com/cdn/shop/files/science-beakers-blue-light-new.jpg",
      shown:
        "https://polinas-potent-potions.myshopify.com/cdn/shop/files/science-beakers-blue-light-new_large.jpg?v=1683744744",
    },
    {
      cdn: "imgix",
      original: "https://assets.imgix.net/image.jpg",
      shown:
        "https://assets.imgix.net/image.jpg?w=800&h=600&fit=crop&auto=format",
    },
    {
      cdn: "WordPress",
      original: "https://example.com/wp-content/uploads/2024/01/image.jpg",
      shown: "https://example.com/wp-content/uploads/2024/01/image-800x600.jpg",
    },
    {
      cdn: "Squarespace",
      original:
        "https://static1.squarespace.com/static/5134cbefe4b0c6fb04df8065/t/69b2d4e7b86fcf5aa700ae16/1773327591839/2025-homepage-thumbnail.png",
      shown:
        "https://static1.squarespace.com/static/5134cbefe4b0c6fb04df8065/t/69b2d4e7b86fcf5aa700ae16/1773327591839/2025-homepage-thumbnail.png?format=1500w",
    },
    {
      cdn: "Contentful",
      original: "https://images.ctfassets.net/space/asset.jpg",
      shown: "https://images.ctfassets.net/space/asset.jpg?w=800&h=600&fm=webp",
    },
    {
      cdn: "Prismic",
      original: "https://images.prismic.io/project/image.jpg",
      shown:
        "https://images.prismic.io/project/image.jpg?w=800&h=600&auto=format",
    },
    {
      cdn: "Bunny",
      original: "https://example.b-cdn.net/image.jpg",
      shown:
        "https://example.b-cdn.net/image.jpg?width=800&height=600&quality=80",
    },
    {
      cdn: "ImageKit",
      original:
        "https://ik.imagekit.io/ikmedia/docs_images/examples/example_fashion_1.jpg",
      shown:
        "https://ik.imagekit.io/ikmedia/tr:w-200/docs_images/examples/example_fashion_1.jpg",
    },
    {
      cdn: "Builder",
      original:
        "https://cdn.builder.io/api/v1/image/assets%2FYJIGb4i01jvw0SRdL5Bt%2F869bfbaec9c64415ae68235d9b7b1425",
      shown:
        "https://cdn.builder.io/api/v1/image/assets%2FYJIGb4i01jvw0SRdL5Bt%2F869bfbaec9c64415ae68235d9b7b1425?width=500",
    },
    {
      cdn: "SpeedSize",
      original: "https://www.tilebar.com/media/catalog/product/sample.jpg",
      shown:
        "https://aicdn.speedsize.com/e0ef94ef-bbea-450b-a400-575c3145c135/www.tilebar.com/media/catalog/product/sample.jpg?w=800&q=80",
    },
    {
      cdn: "the Next.js image optimizer, then the CDN it wraps,",
      original: "https://cms.site.test/wp-content/uploads/2026/10/room.jpg",
      shown:
        "https://site.test/_next/image?url=https%3A%2F%2Fcms.site.test%2Fwp-content%2Fuploads%2F2026%2F10%2Froom-1024x768.jpg&w=3840&q=75",
    },
    {
      cdn: "the Next.js image optimizer with a path on the page's site",
      original: "https://site.test/images/hero.jpg",
      shown:
        "https://site.test/_next/image?url=%2Fimages%2Fhero.jpg&w=1080&q=75",
    },
    {
      cdn: "Vercel's image optimizer",
      original: "https://site.test/images/hero.jpg",
      shown:
        "https://site.test/_vercel/image?url=%2Fimages%2Fhero.jpg&w=1080&q=75",
    },
    {
      cdn: "any other host, by its resize parameters,",
      original: "https://photos.site.test/lake.jpg?crop=center",
      shown: "https://photos.site.test/lake.jpg?w=640&q=75&crop=center",
    },
  ])("rewrites $cdn to the original", async ({ original, shown }) => {
    const image = await bestOf(shown);

    expect(image).toMatchObject({
      url: original,
      variants: [shown],
      verified: false,
    });
  });

  it.each([
    {
      cdn: "Sanity",
      height: 600,
      original:
        "https://cdn.sanity.io/images/project/production/abc123-800x600.jpg",
      shown:
        "https://cdn.sanity.io/images/project/production/abc123-800x600.jpg?w=400",
      width: 800,
    },
    {
      cdn: "Storyblok",
      height: 2381,
      original:
        "https://a.storyblok.com/f/212319/3174x2381/f525b9e092/demo-sunflower.png",
      shown:
        "https://a.storyblok.com/f/212319/3174x2381/f525b9e092/demo-sunflower.png/m/500x300/filters:quality(80):brightness(-10)",
      width: 3174,
    },
  ])(
    "rewrites $cdn to the original, at the size its URL names",
    async ({ height, original, shown, width }) => {
      const image = await bestOf(shown);

      expect(image).toMatchObject({
        height,
        measured: false,
        url: original,
        variants: [shown],
        verified: false,
        width,
      });
    }
  );

  it("ranks an image the page gives no size by the size its CDN's URL names", async () => {
    const { web } = kernelReading(
      page,
      `<html><body><main>
        <img src="https://site.test/inline.jpg" width="800" height="600" alt="Inline">
        <img src="https://a.storyblok.com/f/1/3000x2000/ab12/lead.jpg/m/400x0" alt="Lead">
      </main></body></html>`
    );

    const { images } = await bestImages(web, page, { render: "never" });

    expect(images.map((image) => image.url)).toStrictEqual([
      "https://a.storyblok.com/f/1/3000x2000/ab12/lead.jpg",
      "https://site.test/inline.jpg",
    ]);
  });

  it("keeps the page's URL, verified, when no pattern rewrites it", async () => {
    const shown = "https://site.test/photos/harbour.jpg";

    const image = await bestOf(shown);

    expect(image).toMatchObject({ url: shown, variants: [], verified: true });
  });

  it("reads Sanity and Storyblok dimensions even when the URL is already the original", () => {
    expect(
      resolveOriginal(
        "https://cdn.sanity.io/images/project/production/abc123-2400x1600.jpg"
      )
    ).toStrictEqual({
      height: 1600,
      url: "https://cdn.sanity.io/images/project/production/abc123-2400x1600.jpg",
      verified: true,
      width: 2400,
    });
    expect(
      resolveOriginal(
        "https://a.storyblok.com/f/212319/3174x2381/f525b9e092/demo.png"
      )
    ).toStrictEqual({
      height: 2381,
      url: "https://a.storyblok.com/f/212319/3174x2381/f525b9e092/demo.png",
      verified: true,
      width: 3174,
    });
  });

  it("reports the CDN original's embedded dimensions instead of smaller resized markup dimensions", async () => {
    const { web } = kernelReading(
      page,
      `<html><body><main>
        <img src="https://cdn.sanity.io/images/p/prod/hero-3000x2000.jpg?w=400" width="400" height="267" alt="Hero">
      </main></body></html>`
    );

    const { images } = await bestImages(web, page, { render: "never" });

    expect(nth(images, 0)).toMatchObject({
      height: 2000,
      measured: false,
      url: "https://cdn.sanity.io/images/p/prod/hero-3000x2000.jpg",
      verified: false,
      width: 3000,
    });
  });

  it("strips generic numeric query parameters cleanly without leaving their value behind", () => {
    expect(
      resolveOriginal("https://photos.site.test/lake.jpg?123=456&keep=1")
    ).toStrictEqual({
      url: "https://photos.site.test/lake.jpg?keep=1",
      verified: false,
    });
  });

  it.each([
    "not a url",
    "https://site.test/_next/image?url=&w=800&q=75",
    "https://site.test/_next/image?url=http://[bad&w=800&q=75",
    "https://site.test/_next/image?url=data:image/svg+xml,%3Csvg/%3E&w=800&q=75",
    "https://site.test/_next/image?url=javascript:alert(1)&w=800&q=75",
    "https://site.test/cdn-cgi/image/width=800/javascript:alert(1)",
    "https://site.test/cdn-cgi/image/width=800/http://[bad",
  ])("does not crash or escape http(s) on %s", (malformed) => {
    const resolved = resolveOriginal(malformed);

    expect(resolved.url).toBe(malformed);
    expect(resolved.verified).toBe(true);
  });
});
