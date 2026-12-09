// Schemas for LlamaParse's responses. Each reads a response without failing: a missing or mistyped field is absent, not an error.
// `documentBlocks` turns its items, boxes in page points, into the normalized blocks with boxes in fractions of the page.
// The adapter in ../llamaparse.ts parses each response with one of these.

import * as z from "zod/mini";

import { enclosing } from "../../document.js";
import {
  anything,
  arrayOf,
  looseObject,
  optionalAnyString,
  optionalId,
  optionalNumber,
  optionalScalar,
  optionalString,
  withOriginal,
} from "../../parse.js";
import type {
  Box,
  DocumentBlock,
  LineBox,
  TableCell,
  WordBox,
} from "../../types.js";
import { compact } from "../../util.js";

/** A box in page points, from the page's top-left corner. */
const PointBox = looseObject({
  h: optionalNumber,
  w: optionalNumber,
  x: optionalNumber,
  y: optionalNumber,
});

/** A word or a line: `span` is `[start, end)` in UTF-8 bytes of its item's `md`, or of its cell's text in a table. */
const Word = looseObject({ bbox: PointBox, span: arrayOf(z.number()) });

const Line = looseObject({
  bbox: PointBox,
  span: arrayOf(z.number()),
  words: arrayOf(Word),
});

const OneBox = z.record(z.string(), z.unknown());
const BoxList = arrayOf(PointBox);

/** A list of boxes; one box on its own reads as a list of one, and anything else as none. */
const PointBoxes = z.prefault(
  z.pipe(
    z.unknown(),
    z.transform((value) =>
      z.parse(BoxList, z.safeParse(OneBox, value).success ? [value] : value)
    )
  ),
  []
);

const Cell = looseObject({ bbox: PointBoxes, lines: arrayOf(Line) });

/** An item of a page. Its own `items` (a header's, a list's) are read one level at a time. */
const Item = looseObject({
  bbox: arrayOf(PointBox),
  grounding: looseObject({
    lines: arrayOf(Line),
    rows: arrayOf(arrayOf(Cell)),
  }),
  items: arrayOf(anything),
  md: optionalAnyString,
  /** A table's cells as text; a number reads as its digits. */
  rows: arrayOf(arrayOf(optionalScalar)),
  type: optionalString,
  value: optionalAnyString,
});

/** A page of items: in `items.pages` of a job, and a row of the grounded items. */
export const ItemsPage = looseObject({
  items: arrayOf(Item),
  page_height: optionalNumber,
  page_number: optionalNumber,
  page_width: optionalNumber,
});

/** `POST /api/v2/parse/upload`. */
export const JobStart = looseObject({ id: withOriginal(optionalId) });

/** `GET /api/v2/parse/{id}`, as it arrived beside the value read from it. */
export const JobResult = withOriginal(
  looseObject({
    images_content_metadata: looseObject({
      images: arrayOf(
        looseObject({
          filename: optionalString,
          presigned_url: optionalString,
        })
      ),
    }),
    items: looseObject({ pages: arrayOf(ItemsPage) }),
    job: looseObject({
      error_message: optionalString,
      /** The file's name as uploaded, or as read from its address. */
      name: optionalString,
      status: optionalString,
      usage: looseObject({ credits: optionalNumber }),
    }),
    markdown: looseObject({
      pages: arrayOf(
        looseObject({
          markdown: optionalAnyString,
          page_number: optionalNumber,
        })
      ),
    }),
    result_content_metadata: looseObject({
      grounded_items: looseObject({ presigned_url: optionalString }),
    }),
  })
);

/** A parse job's result: `value` is what the schema read, `original` the response as it arrived, for `raw` and error causes. */
export type JobResultBlock = z.output<typeof JobResult>;
type ItemsPageBlock = z.output<typeof ItemsPage>;
type ItemBlock = z.output<typeof Item>;
type PointBoxBlock = z.output<typeof PointBox>;
type LineBlock = z.output<typeof Line>;
type WordBlock = z.output<typeof Word>;

/** A page's size in points. */
export interface PageSize {
  width: number;
  height: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const fraction = (box: PointBoxBlock, size: PageSize): Box | undefined => {
  const { h, w, x, y } = box;
  if (
    x === undefined ||
    y === undefined ||
    w === undefined ||
    h === undefined
  ) {
    return undefined;
  }
  return {
    height: h / size.height,
    left: x / size.width,
    top: y / size.height,
    width: w / size.width,
  };
};

const around = (
  boxes: readonly PointBoxBlock[],
  size: PageSize
): Box | undefined =>
  enclosing(
    boxes
      .map((box) => fraction(box, size))
      .filter((box): box is Box => box !== undefined)
  );

/** Each word or line that has a box and a span, with the text its span covers. */
const placed = (
  spans: readonly (WordBlock | LineBlock)[],
  bytes: Uint8Array,
  size: PageSize
): { box: Box; text: string }[] =>
  spans.flatMap((each) => {
    const box = fraction(each.bbox, size);
    const [start, end] = each.span;
    if (box === undefined || start === undefined || end === undefined) {
      return [];
    }
    return [{ box, text: decoder.decode(bytes.slice(start, end)) }];
  });

/** The words and the lines of `lines`, whose spans count bytes of `text`. */
const grounded = (
  lines: readonly LineBlock[],
  text: string,
  size: PageSize
) => {
  const bytes = encoder.encode(text);
  return {
    lines: placed(lines, bytes, size),
    words: lines.flatMap((line) => placed(line.words, bytes, size)),
  };
};

const tableOf = (item: ItemBlock, size: PageSize) => {
  const cells: TableCell[] = [];
  const lines: LineBox[] = [];
  const words: WordBox[] = [];
  for (const [row, groundedRow] of item.grounding.rows.entries()) {
    for (const [column, cell] of groundedRow.entries()) {
      const text = item.rows[row]?.[column];
      if (text !== undefined) {
        const inCell = grounded(cell.lines, text, size);
        const boxes = cell.bbox
          .map((box) => fraction(box, size))
          .filter((box): box is Box => box !== undefined);
        cells.push(
          compact({
            box: enclosing(boxes),
            boxes: boxes.length > 0 ? boxes : undefined,
            column,
            lines: inCell.lines.length > 0 ? inCell.lines : undefined,
            row,
            text,
          })
        );
        // A loop, not a spread: a cell's words can outnumber the argument limit.
        for (const line of inCell.lines) {
          lines.push(line);
        }
        for (const word of inCell.words) {
          words.push(word);
        }
      }
    }
  }
  return { cells, lines, words };
};

/** The page header or footer an item is, if it is one. */
const containerOf = (item: ItemBlock) =>
  item.type === "header" || item.type === "footer" ? item.type : undefined;

const blocksOfItem = (
  item: ItemBlock,
  page: number,
  size: PageSize | undefined,
  container?: DocumentBlock["container"]
): DocumentBlock[] => {
  // A header, a footer or a list holds its content in items of its own.
  if (item.items.length > 0) {
    return item.items.flatMap((child) =>
      blocksOfItem(
        z.parse(Item, child),
        page,
        size,
        container ?? containerOf(item)
      )
    );
  }
  const text = item.md ?? item.value ?? "";
  if (size === undefined) {
    return [compact({ container, page, text, type: item.type ?? "unknown" })];
  }
  const table = tableOf(item, size);
  const own = grounded(item.grounding.lines, text, size);
  const lines = [...own.lines, ...table.lines];
  const words = [...own.words, ...table.words];
  return [
    compact({
      box: around(item.bbox, size),
      cells: table.cells.length > 0 ? table.cells : undefined,
      container,
      lines: lines.length > 0 ? lines : undefined,
      page,
      text,
      type: item.type ?? "unknown",
      words: words.length > 0 ? words : undefined,
    }),
  ];
};

/** A page's size in points, when LlamaParse gave a usable one. */
const sizeOf = (entry: ItemsPageBlock): PageSize | undefined =>
  entry.page_width !== undefined &&
  entry.page_height !== undefined &&
  entry.page_width > 0 &&
  entry.page_height > 0
    ? { height: entry.page_height, width: entry.page_width }
    : undefined;

/** Each page's size in points, by page number. */
export const pageSizes = (
  pages: readonly ItemsPageBlock[]
): Map<number, PageSize> => {
  const sizes = new Map<number, PageSize>();
  for (const entry of pages) {
    const size = sizeOf(entry);
    if (entry.page_number !== undefined && size !== undefined) {
      sizes.set(entry.page_number, size);
    }
  }
  return sizes;
};

/** The blocks of each page, its boxes turned from points into fractions of the page. */
export const documentBlocks = (
  pages: readonly ItemsPageBlock[]
): DocumentBlock[] =>
  pages.flatMap((entry) => {
    const page = entry.page_number;
    if (page === undefined) {
      return [];
    }
    const size = sizeOf(entry);
    return entry.items.flatMap((item) => blocksOfItem(item, page, size));
  });
