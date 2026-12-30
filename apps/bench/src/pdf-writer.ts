import { deflateSync } from "node:zlib";

import type { NormalizedBox } from "./types.ts";

export const A4 = { height: 841.92, width: 594.96 };
export const LANDSCAPE_A4 = { height: 594.96, width: 841.92 };

interface PageSize {
  width: number;
  height: number;
}

interface PdfPage extends PageSize {
  commands: string[];
  image?: RasterImage;
}

export interface RasterImage {
  width: number;
  height: number;
  pixels: Uint8Array;
}

export interface PdfTarget {
  text: string;
  page: number;
  box: NormalizedBox;
}

export interface PdfFixture {
  file: string;
  archetype: string;
  pages: number;
  targets: Record<string, PdfTarget>;
  bytes: Buffer;
}

// Standard Helvetica AFM advance widths, in thousandths of an em. The fixtures
// use the PDF base font, so redistribution requires no third-party font file.
const LETTER_WIDTHS = {
  A: 667,
  B: 667,
  C: 722,
  D: 722,
  E: 667,
  F: 611,
  G: 778,
  H: 722,
  I: 278,
  J: 500,
  K: 667,
  L: 556,
  M: 833,
  N: 722,
  O: 778,
  P: 667,
  Q: 778,
  R: 722,
  S: 667,
  T: 611,
  U: 722,
  V: 667,
  W: 944,
  X: 667,
  Y: 667,
  Z: 611,
  a: 556,
  b: 556,
  c: 500,
  d: 556,
  e: 556,
  f: 278,
  g: 556,
  h: 556,
  i: 222,
  j: 222,
  k: 500,
  l: 222,
  m: 833,
  n: 556,
  o: 556,
  p: 556,
  q: 556,
  r: 333,
  s: 500,
  t: 278,
  u: 556,
  v: 500,
  w: 722,
  x: 500,
  y: 500,
  z: 500,
};

interface FontMetrics {
  [character: string]: number;
}

const WIDTHS: FontMetrics = {
  ...LETTER_WIDTHS,
  " ": 278,
  "!": 278,
  '"': 355,
  "#": 556,
  $: 556,
  "%": 889,
  "&": 667,
  "'": 191,
  "(": 333,
  ")": 333,
  "*": 389,
  "+": 584,
  ",": 278,
  "-": 333,
  ".": 278,
  "/": 278,
  ":": 278,
  ";": 278,
  "<": 584,
  "=": 584,
  ">": 584,
  "?": 556,
  "@": 1015,
  "[": 278,
  "\\": 278,
  "]": 278,
  "^": 469,
  _: 556,
  "`": 333,
  "{": 334,
  "|": 260,
  "}": 334,
  "~": 584,
  ...Object.fromEntries("0123456789".split("").map((digit) => [digit, 556])),
};

const decimal = (value: number) => Number(value.toFixed(5)).toString();

const literal = (text: string) =>
  text.replaceAll(/(?<character>[()\\])/gu, "\\$<character>");

const textWidth = (text: string, size: number) => {
  let width = 0;

  for (const character of text) {
    const advance = WIDTHS[character];

    if (advance === undefined) {
      throw new Error(`No Helvetica metric for ${character}`);
    }

    width += (advance * size) / 1000;
  }

  return width;
};

const streamObject = (dictionary: string, bytes: Uint8Array) =>
  Buffer.concat([
    Buffer.from(
      `<< ${dictionary} /Length ${bytes.byteLength} >>\nstream\n`,
      "ascii"
    ),
    bytes,
    Buffer.from("\nendstream", "ascii"),
  ]);

const serialize = (objects: readonly Buffer[], root: number): Buffer => {
  const chunks = [
    Buffer.from("%PDF-1.4\n%\u00E2\u00E3\u00CF\u00D3\n", "latin1"),
  ];

  const offsets = [0];
  let length = chunks[0]?.length ?? 0;

  for (const [index, object] of objects.entries()) {
    const chunk = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`),
      object,
      Buffer.from("\nendobj\n"),
    ]);

    offsets.push(length);
    chunks.push(chunk);
    length += chunk.length;
  }

  const entries = offsets
    .slice(1)
    .map((offset) => `${offset.toString().padStart(10, "0")} 00000 n `);

  chunks.push(
    Buffer.from(
      [
        `xref\n0 ${offsets.length}\n0000000000 65535 f `,
        ...entries,
        `trailer\n<< /Size ${offsets.length} /Root ${root} 0 R >>\nstartxref\n${length}\n%%EOF\n`,
      ].join("\n")
    )
  );

  return Buffer.concat(chunks);
};

/** Small PDF 1.4 writer. Coordinates at the public boundary use a top-left origin. */
export class PdfWriter {
  readonly pages: PdfPage[] = [];
  readonly targets: Record<string, PdfTarget> = {};

  page(size: PageSize = A4): number {
    this.pages.push({ ...size, commands: [] });

    return this.pages.length;
  }

  current(): PdfPage {
    const page = this.pages.at(-1);

    if (page === undefined) {
      throw new Error("Create a page before drawing");
    }

    return page;
  }

  text(x: number, top: number, text: string, size = 11, target?: string): void {
    const page = this.current();
    const baseline = page.height - top - size * 0.718;
    page.commands.push(
      `BT /F1 ${size} Tf 0 g 1 0 0 1 ${decimal(x)} ${decimal(baseline)} Tm (${literal(text)}) Tj ET`
    );

    if (target !== undefined) {
      this.targets[target] = {
        box: [
          x / page.width,
          top / page.height,
          textWidth(text, size) / page.width,
          (size * 0.925) / page.height,
        ],
        page: this.pages.length,
        text,
      };
    }
  }

  hidden(text: string): void {
    this.current().commands.push(
      `BT /F1 11 Tf 3 Tr 1 0 0 1 40 40 Tm (${literal(text)}) Tj 0 Tr ET`
    );
  }

  line(x: number, top: number, width: number, shade = 0.72): void {
    const page = this.current();
    const y = decimal(page.height - top);
    page.commands.push(
      `q ${shade} G 0.6 w ${x} ${y} m ${decimal(x + width)} ${y} l S Q`
    );
  }

  panel(x: number, top: number, width: number, height: number): void {
    const page = this.current();
    page.commands.push(
      `q 0.94 g ${x} ${decimal(page.height - top - height)} ${width} ${height} re f Q`
    );
  }

  raster(image: RasterImage): void {
    const page = this.current();
    page.image = image;
    page.commands.push(`q ${page.width} 0 0 ${page.height} 0 0 cm /Im1 Do Q`);
  }

  bytes(): Buffer {
    const objects: Buffer[] = [];

    const add = (body: string | Buffer) => {
      objects.push(Buffer.isBuffer(body) ? body : Buffer.from(body, "ascii"));

      return objects.length;
    };

    const catalog = add("");
    const tree = add("");
    const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
    const children: number[] = [];

    for (const page of this.pages) {
      const content = add(
        streamObject("", Buffer.from(page.commands.join("\n"), "ascii"))
      );

      const image =
        page.image === undefined
          ? undefined
          : add(
              streamObject(
                `/Type /XObject /Subtype /Image /Width ${page.image.width} /Height ${page.image.height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`,
                deflateSync(page.image.pixels)
              )
            );

      const resources = `/Font << /F1 ${font} 0 R >>${image === undefined ? "" : ` /XObject << /Im1 ${image} 0 R >>`}`;
      children.push(
        add(
          `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${page.width} ${page.height}] /Resources << ${resources} >> /Contents ${content} 0 R >>`
        )
      );
    }

    objects[catalog - 1] = Buffer.from(
      `<< /Type /Catalog /Pages ${tree} 0 R >>`
    );
    objects[tree - 1] = Buffer.from(
      `<< /Type /Pages /Count ${children.length} /Kids [${children.map((id) => `${id} 0 R`).join(" ")}] >>`
    );

    return serialize(objects, catalog);
  }
}
