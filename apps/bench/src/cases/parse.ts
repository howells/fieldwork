import manifest from "../../fixtures/pdfs/manifest.json" with { type: "json" };
import type { Assertion, NormalizedBox, ParseCase } from "../types.ts";

interface ManifestFixture {
  file: string;
  targets: {
    [name: string]:
      | { text: string; page: number; box: readonly number[] }
      | undefined;
  };
}

const contains = (...texts: string[]): Assertion[] =>
  texts.map((text) => ({ text, type: "contains" }));

const pair = (first: string, second: string): Assertion => ({
  texts: [first, second],
  type: "tableRowPair",
});

const order = (before: string, after: string): Assertion => ({
  after,
  before,
  type: "readingOrder",
});

const boxes = (file: string, ...keys: string[]): Assertion[] => {
  const fixtures: readonly ManifestFixture[] = manifest.fixtures;
  const fixture = fixtures.find((entry) => entry.file === file);

  if (fixture === undefined) {
    throw new Error(`Fixture absent from manifest: ${file}`);
  }

  return keys.map((key) => {
    const target = fixture.targets[key];

    if (target === undefined || target.box.length !== 4) {
      throw new Error(`Missing target ${file}/${key}`);
    }

    const [left, top, width, height] = target.box;

    if (
      left === undefined ||
      top === undefined ||
      width === undefined ||
      height === undefined
    ) {
      throw new Error(`Invalid target box ${file}/${key}`);
    }

    const box: NormalizedBox = [left, top, width, height];

    return {
      box,
      minimum: 0.45,
      page: target.page,
      text: target.text,
      type: "boxIoU",
    };
  });
};

export const PARSE_CASES: readonly ParseCase[] = [
  {
    archetype: "dense-table",
    assertions: [
      ...contains(
        "Zurich HB",
        "Chur",
        "St. Moritz",
        "Zermatt",
        "08:07",
        "11:58",
        "CHF 78"
      ),
      pair("St. Moritz", "11:58"),
      pair("St. Moritz", "CHF 78"),
      pair("Zermatt", "14:14"),
      ...boxes("alpine-rail-timetable.pdf", "r2c1", "r2c3", "r4c3"),
    ],
    file: "alpine-rail-timetable.pdf",
    id: "p-table-01",
    pages: 1,
    suite: "parse",
  },
  {
    archetype: "two-column",
    assertions: [
      ...contains("Crithmum maritimum", "Glaucium flavum"),
      order("Rock Samphire", "Yellow Horned-Poppy"),
      order("Crithmum maritimum", "Glaucium flavum"),
      ...boxes("coastal-flora-guide.pdf", "left-heading", "right-heading"),
    ],
    file: "coastal-flora-guide.pdf",
    id: "p-columns-01",
    pages: 1,
    suite: "parse",
  },
  {
    archetype: "mixed-layout",
    assertions: [
      ...contains("75%", "375g", "250 C"),
      pair("Water", "375g"),
      pair("Sea salt", "10g"),
      order("Autolyse", "Cold proof"),
      ...boxes("sourdough-formula.pdf", "r3c2"),
    ],
    file: "sourdough-formula.pdf",
    id: "p-mixed-01",
    pages: 1,
    suite: "parse",
  },
  {
    archetype: "multi-page-hidden-text",
    assertions: [
      ...contains("Copenhagen", "49%", "Utrecht", "43%", "Ljubljana", "16%"),
      pair("Utrecht", "43%"),
      { text: "WATERMARK_TRAP_991", type: "hiddenTextExcluded" },
      { text: "HIDDEN_LAYER_TOKEN_42", type: "hiddenTextExcluded" },
    ],
    file: "city-mobility-brief.pdf",
    id: "p-hidden-01",
    pages: 2,
    suite: "parse",
  },
  {
    archetype: "ocr-raster",
    assertions: [
      ...contains("MONTREUX", "NINA SIMONE", "BILL EVANS", "CHF 24"),
      order("NINA SIMONE", "BILL EVANS"),
    ],
    file: "jazz-festival-scan.pdf",
    id: "p-ocr-01",
    pages: 1,
    suite: "parse",
  },
  {
    archetype: "landscape-boxes",
    assertions: [
      ...contains(
        "Nordic Ceramics",
        "Botanical Prints",
        "1920-1965",
        "14 March",
        "28 June"
      ),
      pair("CAT-03", "1954"),
      pair("CAT-05", "Gallery C"),
      ...boxes("exhibition-catalogue.pdf", "r3c0", "r3c3", "r5c4"),
    ],
    file: "exhibition-catalogue.pdf",
    id: "p-landscape-01",
    pages: 1,
    suite: "parse",
  },
];
