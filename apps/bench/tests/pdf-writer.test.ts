import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { inflateSync } from "node:zlib";

import { afterEach, describe, expect, it } from "vitest";

import { generatePdfs } from "../src/generate-pdfs.ts";
import { PDF_DIRECTORY } from "../src/paths.ts";
import { createPdfFixtures } from "../src/pdf-fixtures.ts";
import { PdfWriter } from "../src/pdf-writer.ts";

const directories: string[] = [];

describe("deterministic original PDFs", () => {
  afterEach(async () => {
    await Promise.all(
      directories.splice(0).map(async (directory) => {
        await rm(directory, { force: true, recursive: true });
      })
    );
  });

  it.each(createPdfFixtures())(
    "has a valid header, trailer, cross-reference and committed bytes: $file",
    async (fixture) => {
      const text = fixture.bytes.toString("latin1");

      const offset = Number(
        /startxref\n(?<offset>\d+)/u.exec(text)?.groups?.offset
      );

      expect(fixture.bytes.subarray(0, 8).toString()).toBe("%PDF-1.4");
      expect(text).toMatch(/%%EOF\n$/u);
      expect(text.slice(offset, offset + 4)).toBe("xref");
      await expect(
        readFile(path.join(PDF_DIRECTORY, fixture.file))
      ).resolves.toStrictEqual(fixture.bytes);
    }
  );

  it("generates all six into a fresh directory and is byte-stable on repeat", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "fieldwork-pdf-"));
    directories.push(directory);
    const manifest = await generatePdfs(directory);

    expect(manifest.fixtures).toHaveLength(6);

    const comparisons = await Promise.all(
      manifest.fixtures.map(async (fixture) => ({
        committed: await readFile(path.join(PDF_DIRECTORY, fixture.file)),
        generated: await readFile(path.join(directory, fixture.file)),
      }))
    );

    for (const comparison of comparisons) {
      expect(comparison.generated).toStrictEqual(comparison.committed);
    }

    const first = await readFile(path.join(directory, "manifest.json"));

    await expect(
      readFile(path.join(PDF_DIRECTORY, "manifest.json"))
    ).resolves.toStrictEqual(first);

    await generatePdfs(directory);

    await expect(
      readFile(path.join(directory, "manifest.json"))
    ).resolves.toStrictEqual(first);
  });

  it("uses only a compressed grayscale image and zero text operators for OCR", async () => {
    const text = await readFile(
      path.join(PDF_DIRECTORY, "jazz-festival-scan.pdf"),
      "latin1"
    );

    expect(text).toContain("/Subtype /Image");
    expect(text).toContain("/ColorSpace /DeviceGray");
    expect(text).toContain("/Filter /FlateDecode");
    expect(text).not.toMatch(/\b(?:Tj|TJ)\b/u);
    expect(text).not.toContain("MONTREUX");
  });

  it("contains a complete high-contrast raster without antialiased grey pixels", async () => {
    const bytes = await readFile(
      path.join(PDF_DIRECTORY, "jazz-festival-scan.pdf")
    );

    const text = bytes.toString("latin1");
    const image = text.indexOf("/Subtype /Image");
    const start = text.indexOf("stream\n", image) + 7;
    const end = text.indexOf("\nendstream", start);
    const pixels = inflateSync(bytes.subarray(start, end));

    expect(pixels).toHaveLength(1200 * 1698);
    expect(new Set(pixels)).toStrictEqual(new Set([0, 255]));
  });

  it("emits the right column first while retaining the intended left-column headings", async () => {
    const text = await readFile(
      path.join(PDF_DIRECTORY, "coastal-flora-guide.pdf"),
      "latin1"
    );

    expect(text.indexOf("Yellow Horned-Poppy")).toBeLessThan(
      text.indexOf("Rock Samphire")
    );
    expect(text.indexOf("Glaucium flavum")).toBeLessThan(
      text.indexOf("Crithmum maritimum")
    );
  });

  it("includes genuinely invisible traps across two pages", async () => {
    const text = await readFile(
      path.join(PDF_DIRECTORY, "city-mobility-brief.pdf"),
      "latin1"
    );

    expect(text).toContain("3 Tr");
    expect(text).toContain("WATERMARK_TRAP_991");
    expect(text).toContain("HIDDEN_LAYER_TOKEN_42");
    expect(text).toContain("/Count 2");
  });

  it("keeps the exhibition sheet in exact landscape A4 dimensions", async () => {
    await expect(
      readFile(path.join(PDF_DIRECTORY, "exhibition-catalogue.pdf"), "latin1")
    ).resolves.toContain("/MediaBox [0 0 841.92 594.96]");
  });

  it.each(createPdfFixtures())(
    "keeps every known rectangle inside its page: $file",
    (fixture) => {
      for (const target of Object.values(fixture.targets)) {
        const [left, top, width, height] = target.box;

        expect(target.page >= 1 && target.page <= fixture.pages).toBe(true);
        expect(
          target.box.every(
            (value) => Number.isFinite(value) && value >= 0 && value <= 1
          )
        ).toBe(true);
        expect(width > 0 && height > 0).toBe(true);
        expect(left + width).toBeLessThanOrEqual(1);
        expect(top + height).toBeLessThanOrEqual(1);
      }
    }
  );

  it("refuses missing pages and unsupported glyphs", () => {
    const pdf = new PdfWriter();

    expect(() => {
      pdf.text(10, 10, "no page");
    }).toThrow("Create a page");

    pdf.page();

    expect(() => {
      pdf.text(10, 10, "🌱", 12, "unsupported");
    }).toThrow("No Helvetica metric");
  });
});
