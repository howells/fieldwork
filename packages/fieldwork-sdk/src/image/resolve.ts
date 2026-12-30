// Resolution: an image URL rewritten to the image CDN's largest original,
// from srcfull's pattern data (data/patterns.json). Nothing here fetches: a
// rewritten URL is a guess the page never showed. It runs on the server and,
// serialised with `toString()`, in the render script, where it picks the
// originals to load; so it is one self-contained
// function. Types are erased, so the interfaces are free.

/** One CDN's rewrite rules. */
interface Pattern {
  /** Where it applies: a host ("cdn.sanity.io"), a host suffix (".imgix.net"), a host prefix ("media.") or, with a slash, a part of the URL. */
  where: readonly string[];
  /** Rewrites the URL to the original's: `$<name>` names a group of the pattern. */
  extract?: { pattern: RegExp; replacement: string };
  /** Query parameters to remove, each starting with `?` or `&`. */
  strip?: readonly RegExp[];
  /** Size suffixes to remove from the end of the file name, before its extension. */
  suffixes?: readonly string[];
  /** The original's width and height, as the groups `width` and `height`, when the URL names them. */
  size?: RegExp;
}

/** An image's largest original, as far as the URL alone tells. */
export interface ResolvedOriginal {
  /** The original's URL: `url` itself when no pattern rewrites it. */
  url: string;
  /** Whether `url` is the one given: false when a pattern built it, so it may not load. */
  verified: boolean;
  /** The original's width in pixels, when the CDN's URL names it. */
  width?: number;
  /** The original's height in pixels, when the CDN's URL names it. */
  height?: number;
}

/**
 * The largest original of the image at `url`, from the URL alone: the first
 * CDN pattern that changes it strips resize parameters and size suffixes, or
 * rewrites it to the master or original path. Unwraps Next.js's and
 * Vercel's image optimizers first. Covers Condé Nast, Cloudinary,
 * Cloudflare Images, Fastly IO, Shopify, Sanity, imgix, WordPress,
 * Squarespace, Contentful, Prismic, Bunny, ImageKit, Storyblok, Builder and
 * SpeedSize, then common resize parameters on any host. Never fetches.
 *
 * Self-contained so it can be serialised into a page script; see the file
 * comment.
 */
export const resolveOriginal = (url: string): ResolvedOriginal => {
  /** The CDNs, in srcfull's order; the first whose rules change a URL wins. */
  const PATTERNS: readonly Pattern[] = [
    // Condé Nast (Vogue, GQ, Wired, House & Garden): the bare ID answers 503, so ask for the master at its widest.
    {
      extract: {
        pattern:
          /^(?<photo>https?:\/\/media\.[^/]+\/photos\/[a-f0-9]{24})(?:\/.*)?$/u,
        replacement: "$<photo>/master/w_2560,c_limit/image.jpg",
      },
      where: ["media."],
    },
    // Cloudinary: the transformation segments after /upload/, each like w_400,h_300.
    {
      extract: {
        pattern:
          /^(?<upload>https?:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload)\/(?:[a-z]{1,3}_[^/]*\/)+(?<file>.+)$/u,
        replacement: "$<upload>/$<file>",
      },
      where: ["res.cloudinary.com"],
    },
    // Cloudflare Image Resizing: the source URL or path after the options.
    {
      extract: {
        pattern: /^https?:\/\/[^/]+\/cdn-cgi\/image\/[^/]+\/(?<source>.+)$/u,
        replacement: "$<source>",
      },
      where: ["/cdn-cgi/image/"],
    },
    // Fastly Image Optimizer.
    {
      strip: [
        /[?&]width=\d+/gu,
        /[?&]height=\d+/gu,
        /[?&]quality=\d+/gu,
        /[?&]fit=[^&#]+/gu,
        /[?&]crop=[^&#]+/gu,
        /[?&]dpr=[\d.]+/gu,
        /[?&]format=[^&#]+/gu,
        /[?&]bg-color=[^&#]+/gu,
      ],
      where: ["fastly.io"],
    },
    // Shopify.
    {
      strip: [
        /[?&]v=[^&#]+/gu,
        /[?&]width=\d+/gu,
        /[?&]height=\d+/gu,
        /[?&]crop=[^&#]+/gu,
        /[?&]originalWidth=\d+/gu,
        /[?&]originalHeight=\d+/gu,
      ],
      suffixes: [
        "_small",
        "_medium",
        "_large",
        "_grande",
        "_master",
        String.raw`_\d+x\d*`,
        String.raw`_\d*x\d+`,
      ],
      where: ["cdn.shopify.com", "/cdn/shop/"],
    },
    // Sanity: every query parameter is a transformation; the file name carries the original's size.
    {
      size: /-(?<width>\d+)x(?<height>\d+)\.\w+$/u,
      strip: [/\?.*/gu],
      where: ["cdn.sanity.io"],
    },
    // imgix.
    {
      strip: [
        /[?&]w=\d+/gu,
        /[?&]h=\d+/gu,
        /[?&]fit=\w+/gu,
        /[?&]auto=[\w,]+/gu,
        /[?&]q=\d+/gu,
        /[?&]fm=\w+/gu,
        /[?&]dpr=[\d.]+/gu,
        /[?&]crop=[\w,]+/gu,
      ],
      where: [".imgix.net"],
    },
    // WordPress media uploads.
    {
      suffixes: [String.raw`-\d+x\d+`, "-scaled"],
      where: ["wp-content/uploads"],
    },
    // Squarespace.
    {
      strip: [/[?&]format=\w+/gu, /[?&]content-type=[^&#]+/gu],
      where: ["images.squarespace-cdn.com/content/", "squarespace.com/static/"],
    },
    // Contentful.
    {
      strip: [
        /[?&]w=\d+/gu,
        /[?&]h=\d+/gu,
        /[?&]q=\d+/gu,
        /[?&]fm=\w+/gu,
        /[?&]fit=\w+/gu,
      ],
      where: ["images.ctfassets.net", "images-www.contentful.com"],
    },
    // Prismic.
    {
      strip: [/[?&]w=\d+/gu, /[?&]h=\d+/gu, /[?&]q=\d+/gu, /[?&]auto=[\w,]+/gu],
      where: ["images.prismic.io"],
    },
    // Bunny CDN.
    {
      strip: [/[?&]width=\d+/gu, /[?&]height=\d+/gu, /[?&]quality=\d+/gu],
      where: ["b-cdn.net"],
    },
    // ImageKit: the tr: transformation segment.
    {
      extract: {
        pattern:
          /^(?<account>https?:\/\/ik\.imagekit\.io\/[^/]+)\/tr:[^/]+\/(?<file>.+)$/u,
        replacement: "$<account>/$<file>",
      },
      where: ["ik.imagekit.io"],
    },
    // Storyblok: the /m/ transformation after the file; the path carries the original's size.
    {
      extract: {
        pattern:
          /^(?<file>https?:\/\/a\.storyblok\.com\/f\/\d+\/\d+x\d+\/[^/]+\/[^/?]+)(?:\/m\/[^?]+)?(?:\?.*)?$/u,
        replacement: "$<file>",
      },
      size: /\/f\/\d+\/(?<width>\d+)x(?<height>\d+)\//u,
      where: ["a.storyblok.com"],
    },
    // Builder.io Image API.
    {
      strip: [
        /[?&]width=\d+/gu,
        /[?&]height=\d+/gu,
        /[?&]quality=\d+/gu,
        /[?&]fit=[^&#]+/gu,
        /[?&]position=[^&#]+/gu,
        /[?&]format=[^&#]+/gu,
      ],
      where: ["cdn.builder.io/api/v1/image/", "builder.io/api/v1/image/"],
    },
    // SpeedSize: a proxy; unwrap to the image on the original site.
    {
      extract: {
        pattern:
          /^https?:\/\/(?:aicdn|sfycdn)\.speedsize\.com\/[^/]+\/(?:https?:\/\/)?(?<source>(?:www\.)?[^/?#]+\/.+)$/u,
        replacement: "https://$<source>",
      },
      strip: [
        /[?&]w=\d+/gu,
        /[?&]h=\d+/gu,
        /[?&]width=\d+/gu,
        /[?&]height=\d+/gu,
        /[?&]quality=\d+/gu,
        /[?&]q=\d+/gu,
        /[?&]format=[^&#]+/gu,
        /[?&]fmt=[^&#]+/gu,
        /[?&]fit=[^&#]+/gu,
        /[?&]resize=[^&#]+/gu,
      ],
      where: ["aicdn.speedsize.com", "sfycdn.speedsize.com"],
    },
  ];

  /** Any other host: the usual resize parameters, tried when no CDN's rules apply. */
  const GENERIC: Pattern = {
    strip: [
      /[?&]w=\d+/gu,
      /[?&]h=\d+/gu,
      /[?&]width=\d+/gu,
      /[?&]height=\d+/gu,
      /[?&]resize=\d+(?:,\d+)?/gu,
      /[?&]size=\d+/gu,
      /[?&]quality=\d+/gu,
      /[?&]q=\d+/gu,
      /[?&]\d+=[^&#]*/gu,
    ],
    where: [],
  };

  const protocols = new Set(["http:", "https:"]);

  /** Parses `value` against `base` and returns it only when it is http or https. */
  const httpUrl = (value: string, base?: string): URL | undefined => {
    try {
      const candidate = new URL(value, base);

      return protocols.has(candidate.protocol) ? candidate : undefined;
    } catch {
      return undefined;
    }
  };

  /** Rewrites `input` with one CDN pattern, keeping only a valid http or https URL. */
  const rewrite = (pattern: Pattern, input: string, origin: string): string => {
    let current = input;
    const { extract, strip, suffixes } = pattern;

    if (extract !== undefined && extract.pattern.test(current)) {
      const extracted = httpUrl(
        current.replace(extract.pattern, extract.replacement),
        `${origin}/`
      );

      if (extracted !== undefined) {
        current = extracted.href;
      }
    }

    if (strip !== undefined) {
      // Each parameter goes, keeping the `?` that opened the query so the next parameter still follows one.
      for (const rule of strip) {
        current = current.replaceAll(rule, (match) =>
          match.startsWith("?") ? "?" : ""
        );
      }

      current = current.replace(/\?&+/u, "?").replace(/[?&]+(?=#|$)/u, "");
    }

    if (suffixes !== undefined) {
      const rewritten = httpUrl(current);

      if (rewritten !== undefined) {
        for (const suffix of suffixes) {
          rewritten.pathname = rewritten.pathname.replace(
            new RegExp(`${suffix}(?<extension>\\.\\w+)$`, "u"),
            "$<extension>"
          );
        }

        current = rewritten.href;
      }
    }

    return current;
  };

  // Next.js's and Vercel's image optimizers: the image is the `url` parameter,
  // and the optimizer refuses a URL without its `w` and `q`, so unwrap it
  // rather than strip them, then resolve the image it wraps.
  const page = httpUrl(url);

  if (page === undefined) {
    return { url, verified: true };
  }

  const wrapped = /\/_(?:next|vercel)\/image$/u.test(page.pathname)
    ? page.searchParams.get("url")?.trim()
    : undefined;

  const unwrapped =
    wrapped !== undefined && wrapped !== ""
      ? httpUrl(wrapped, page.origin)
      : undefined;

  // An optimizer URL that wraps no web image is the page's own: stripping its
  // `w` and `q` would break it.
  if (wrapped !== undefined && unwrapped === undefined) {
    return { url, verified: true };
  }

  const source = unwrapped === undefined ? url : unwrapped.href;
  const parsed = unwrapped ?? page;
  const host = parsed.hostname.toLowerCase();
  const href = parsed.href.toLowerCase();

  /** Whether a `where` token names this URL. */
  const applies = (token: string) => {
    if (token.includes("/")) {
      return href.includes(token);
    }

    if (token.startsWith(".")) {
      return host.endsWith(token);
    }

    if (token.endsWith(".")) {
      return host.startsWith(token);
    }

    return host === token || host.endsWith(`.${token}`);
  };

  /** Resolves one pattern against `source`, returning a result when it rewrites or names dimensions. */
  const resolveWith = (pattern: Pattern): ResolvedOriginal | undefined => {
    const current = rewrite(pattern, source, parsed.origin);
    const named = pattern.size?.exec(current)?.groups;
    const hasSize = named?.width !== undefined && named.height !== undefined;

    if (current === source && !hasSize) {
      return undefined;
    }

    return {
      url: current,
      verified: current === url,
      ...(hasSize && {
        height: Number(named.height),
        width: Number(named.width),
      }),
    };
  };

  for (const pattern of [...PATTERNS, GENERIC]) {
    if (pattern !== GENERIC && !pattern.where.some(applies)) {
      continue;
    }

    const resolved = resolveWith(pattern);

    if (resolved !== undefined) {
      return resolved;
    }
  }

  return { url: source, verified: source === url };
};
