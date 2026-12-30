import { jazzPoster } from "./pdf-glyphs.ts";
import { LANDSCAPE_A4, PdfWriter } from "./pdf-writer.ts";
import type { PdfFixture } from "./pdf-writer.ts";

const finish = (
  pdf: PdfWriter,
  file: string,
  archetype: string
): PdfFixture => ({
  archetype,
  bytes: pdf.bytes(),
  file,
  pages: pdf.pages.length,
  targets: pdf.targets,
});

const title = (pdf: PdfWriter, heading: string, subtitle: string) => {
  pdf.text(42, 42, heading, 24);
  pdf.text(42, 78, subtitle, 10);
  pdf.line(42, 104, pdf.current().width - 84, 0.3);
};

const table = (
  pdf: PdfWriter,
  rows: readonly (readonly string[])[],
  columns: number[],
  top: number
) => {
  for (const [rowIndex, row] of rows.entries()) {
    const y = top + rowIndex * 30;

    if (rowIndex === 0) {
      pdf.panel(42, y - 8, pdf.current().width - 84, 27);
    }

    for (const [column, text] of row.entries()) {
      const x = columns[column];

      if (x === undefined) {
        throw new Error(`Missing table column ${column}`);
      }

      pdf.text(x, y, text, 11, `r${rowIndex}c${column}`);
    }

    pdf.line(42, y + 21, pdf.current().width - 84);
  }
};

const alpine = (): PdfFixture => {
  const pdf = new PdfWriter();
  pdf.page();
  title(
    pdf,
    "ALPINE RAIL / SUMMER",
    "A fictional Swiss rail timetable - all times local - second class fares"
  );
  table(
    pdf,
    [
      ["From", "Destination", "Departs", "Arrives", "Platform", "Fare"],
      ["Zurich HB", "Chur", "08:07", "09:22", "8", "CHF 42"],
      ["Zurich HB", "St. Moritz", "08:07", "11:58", "8", "CHF 78"],
      ["Chur", "St. Moritz", "10:58", "12:58", "10", "CHF 36"],
      ["Zurich HB", "Zermatt", "10:02", "14:14", "31", "CHF 98"],
      ["Chur", "Zermatt", "09:26", "16:10", "4", "CHF 120"],
      ["St. Moritz", "Chur", "15:02", "17:04", "2", "CHF 36"],
      ["Zermatt", "Zurich HB", "16:13", "20:28", "3", "CHF 98"],
    ],
    [50, 142, 256, 329, 402, 482],
    140
  );
  pdf.text(42, 418, "1. Change at Chur for the Albula line to St. Moritz.", 10);
  pdf.text(42, 440, "2. Seat reservations required on panoramic services.", 10);
  pdf.text(
    42,
    462,
    "3. CHF fares are illustrative; bicycles need a separate ticket.",
    10
  );
  pdf.text(42, 782, "FIELDWORK ORIGINALS / RAIL / 01", 9);

  return finish(pdf, "alpine-rail-timetable.pdf", "dense-table");
};

const flora = (): PdfFixture => {
  const pdf = new PdfWriter();
  pdf.page();
  title(
    pdf,
    "COASTAL FLORA",
    "Two species from the shingle edge / a fictional pocket field guide"
  );
  // The right column intentionally precedes the left in the content stream.
  pdf.text(316, 136, "Yellow Horned-Poppy", 17, "right-heading");
  pdf.text(316, 167, "Glaucium flavum", 13);

  const right = [
    "A silver-leaved pioneer of shingle shores.",
    "Bright yellow flowers open in summer.",
    "Long curved seed pods resemble horns.",
    "Look above the highest tide line, where",
    "wind and salt leave little shelter.",
    "Flowers: June to September.",
    "Habitat: open gravel and coastal banks.",
    "Observe in place; leave plants rooted.",
  ];

  for (const [index, line] of right.entries()) {
    pdf.text(316, 202 + index * 23, line, 10.5);
  }

  pdf.text(42, 136, "Rock Samphire", 17, "left-heading");
  pdf.text(42, 167, "Crithmum maritimum", 13);

  const left = [
    "A fleshy perennial of cracks in sea cliffs.",
    "Its blue-green leaves branch like antlers.",
    "Small yellow-green flowers form umbels.",
    "On warm days the leaves smell of citrus.",
    "It tolerates salt spray and dry rock.",
    "Flowers: July to October.",
    "Habitat: sea walls and rocky headlands.",
    "Record the location without picking.",
  ];

  for (const [index, line] of left.entries()) {
    pdf.text(42, 202 + index * 23, line, 10.5);
  }

  pdf.line(42, 444, 511);
  pdf.text(
    42,
    466,
    "Read each column from top to bottom, starting at the left.",
    10
  );
  pdf.text(42, 782, "FIELDWORK ORIGINALS / NATURAL HISTORY / 02", 9);

  return finish(pdf, "coastal-flora-guide.pdf", "two-column");
};

const sourdough = (): PdfFixture => {
  const pdf = new PdfWriter();
  pdf.page();
  title(
    pdf,
    "COUNTRY SOURDOUGH",
    "Baker's formula / 500g total flour / one generous loaf"
  );
  table(
    pdf,
    [
      ["Ingredient", "Baker's percentage", "Weight"],
      ["Bread flour", "80%", "400g"],
      ["Whole wheat", "20%", "100g"],
      ["Water", "75%", "375g"],
      ["Levain", "20%", "100g"],
      ["Sea salt", "2%", "10g"],
    ],
    [50, 262, 466],
    140
  );
  pdf.text(42, 360, "1. Autolyse", 16);
  pdf.text(
    42,
    386,
    "Mix flour and water; rest for 45 minutes before adding levain and salt.",
    11
  );
  pdf.text(42, 426, "2. Bulk fermentation", 16);
  pdf.text(
    42,
    452,
    "Ferment for four hours, folding gently every 30 minutes for the first two.",
    11
  );
  pdf.text(42, 492, "3. Cold proof", 16);
  pdf.text(
    42,
    518,
    "Shape, place in a floured basket, and refrigerate overnight.",
    11
  );
  pdf.text(42, 558, "4. Bake at 250 C", 16);
  pdf.text(
    42,
    584,
    "Bake covered for 20 minutes, then uncovered at 220 C until deeply golden.",
    11
  );
  pdf.panel(42, 642, 511, 66);
  pdf.text(54, 656, "BAKER'S NOTE", 12);
  pdf.text(
    54,
    680,
    "Hold back a little water if your flour feels soft; dough should remain supple.",
    10
  );

  return finish(pdf, "sourdough-formula.pdf", "mixed-layout");
};

const mobility = (): PdfFixture => {
  const pdf = new PdfWriter();
  pdf.page();
  title(
    pdf,
    "CITY MOBILITY / 01",
    "Illustrative municipal cycling and emissions brief / not an official dataset"
  );
  pdf.text(42, 134, "Cycling share of journeys", 18);
  table(
    pdf,
    [
      ["City", "Cycling share"],
      ["Copenhagen", "49%"],
      ["Utrecht", "43%"],
    ],
    [50, 328],
    181
  );
  pdf.text(
    42,
    307,
    "Copenhagen 49%: frequent protected routes support everyday short trips.",
    11
  );
  pdf.text(
    42,
    333,
    "Utrecht 43%: station cycle parking connects local rides with regional rail.",
    11
  );
  pdf.text(42, 782, "MUNICIPAL RESEARCH / DECEMBER 2026 / PAGE 1 OF 2", 9);
  pdf.hidden("WATERMARK_TRAP_991");
  pdf.page();
  title(
    pdf,
    "CITY MOBILITY / 02",
    "Illustrative municipal cycling and emissions brief / not an official dataset"
  );
  pdf.text(42, 136, "Ljubljana 16%", 20);
  pdf.text(
    42,
    178,
    "Ljubljana 16%: a compact city centre makes cycling a practical daily choice.",
    11
  );
  pdf.text(
    42,
    218,
    "Lower transport emissions depend on safe routes and reliable public transit.",
    11
  );
  pdf.text(
    42,
    246,
    "Compare similar journey definitions before comparing the shares.",
    11
  );
  pdf.text(42, 782, "MUNICIPAL RESEARCH / DECEMBER 2026 / PAGE 2 OF 2", 9);
  pdf.hidden("HIDDEN_LAYER_TOKEN_42");

  return finish(pdf, "city-mobility-brief.pdf", "multi-page-hidden-text");
};

const jazz = (): PdfFixture => {
  const pdf = new PdfWriter();
  pdf.page();
  pdf.raster(jazzPoster());

  return finish(pdf, "jazz-festival-scan.pdf", "ocr-raster");
};

const exhibition = (): PdfFixture => {
  const pdf = new PdfWriter();
  pdf.page(LANDSCAPE_A4);
  title(
    pdf,
    "Nordic Ceramics & Botanical Prints, 1920-1965",
    "14 March - 28 June / a fictional museum exhibition"
  );
  table(
    pdf,
    [
      ["Catalogue No.", "Artist", "Title", "Year", "Gallery"],
      ["CAT-01", "Astrid Holm", "Birch Study", "1924", "Gallery A"],
      ["CAT-02", "Einar Lund", "Blue Vessel", "1938", "Gallery A"],
      ["CAT-03", "Ingrid Berg", "Meadow Forms", "1954", "Gallery B"],
      ["CAT-04", "Signe Dahl", "Fern Impressions", "1961", "Gallery B"],
      ["CAT-05", "Olav Strand", "Seed Pod Bowl", "1965", "Gallery C"],
    ],
    [50, 205, 397, 615, 705],
    148
  );
  pdf.text(
    42,
    382,
    "Works pair quiet ceramic forms with observations from the northern landscape.",
    12
  );
  pdf.text(
    42,
    412,
    "All artists, works and catalogue entries on this sheet are fictional.",
    11
  );
  pdf.text(42, 550, "FIELDWORK ORIGINALS / EXHIBITION / 06", 9);

  return finish(pdf, "exhibition-catalogue.pdf", "landscape-boxes");
};

export const createPdfFixtures = (): PdfFixture[] => [
  alpine(),
  flora(),
  sourdough(),
  mobility(),
  jazz(),
  exhibition(),
];
