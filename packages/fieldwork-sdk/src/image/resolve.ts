// Resolution, on the server only: an image URL rewritten to the image CDN's
// largest original, from srcfull's pattern data (data/patterns.json). Nothing
// here fetches: a rewritten URL is a guess the page never showed.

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
    /[?&]\d+=/gu,
  ],
  where: [],
};

const applies = (url: URL, token: string) => {
  const host = url.hostname.toLowerCase();
  if (token.includes("/")) {
    return url.href.toLowerCase().includes(token);
  }
  if (token.startsWith(".")) {
    return host.endsWith(token);
  }
  if (token.endsWith(".")) {
    return host.startsWith(token);
  }
  return host === token || host.endsWith(`.${token}`);
};

const extract = (url: string, rule: NonNullable<Pattern["extract"]>) => {
  if (!rule.pattern.test(url)) {
    return url;
  }
  return new URL(
    url.replace(rule.pattern, rule.replacement),
    `${new URL(url).origin}/`
  ).href;
};

/** Removes each parameter, keeping the `?` that opened the query so the next parameter still follows one. */
const strip = (url: string, rules: readonly RegExp[]) => {
  let current = url;
  for (const rule of rules) {
    current = current.replaceAll(rule, (match) =>
      match.startsWith("?") ? "?" : ""
    );
  }
  return current.replace(/\?&+/u, "?").replace(/[?&]+(?=#|$)/u, "");
};

const unsuffix = (url: string, suffixes: readonly string[]) => {
  const parsed = new URL(url);
  for (const suffix of suffixes) {
    parsed.pathname = parsed.pathname.replace(
      new RegExp(`${suffix}(?<extension>\\.\\w+)$`, "u"),
      "$<extension>"
    );
  }
  return parsed.href;
};

const rewrite = (url: string, pattern: Pattern) => {
  let current = url;
  if (pattern.extract !== undefined) {
    current = extract(current, pattern.extract);
  }
  if (pattern.strip !== undefined) {
    current = strip(current, pattern.strip);
  }
  if (pattern.suffixes !== undefined) {
    current = unsuffix(current, pattern.suffixes);
  }
  return current;
};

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

const sizeOf = (url: string, pattern: Pattern) => {
  const size = pattern.size?.exec(url)?.groups;
  if (size?.width === undefined || size.height === undefined) {
    return {};
  }
  return { height: Number(size.height), width: Number(size.width) };
};

/**
 * The largest original of the image at `url`, from the URL alone: the first
 * CDN pattern that changes it strips resize parameters and size suffixes, or
 * rewrites it to the master or original path. Covers Condé Nast, Cloudinary,
 * Cloudflare Images, Fastly IO, Shopify, Sanity, imgix, WordPress,
 * Squarespace, Contentful, Prismic, Bunny, ImageKit, Storyblok, Builder and
 * SpeedSize, then common resize parameters on any host. Never fetches.
 */
export const resolveOriginal = (url: string): ResolvedOriginal => {
  const parsed = new URL(url);
  for (const pattern of [...PATTERNS, GENERIC]) {
    const matches =
      pattern === GENERIC ||
      pattern.where.some((token) => applies(parsed, token));
    const original = matches ? rewrite(url, pattern) : url;
    if (original !== url) {
      return { url: original, verified: false, ...sizeOf(original, pattern) };
    }
  }
  return { url, verified: true };
};
