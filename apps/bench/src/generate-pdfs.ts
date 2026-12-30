import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PACKAGE_ROOT, PDF_DIRECTORY } from "./paths.ts";
import { createPdfFixtures } from "./pdf-fixtures.ts";
import type { PdfTarget } from "./pdf-writer.ts";

export interface PdfManifest {
  version: 1;
  licence: string;
  coordinates: string;
  fixtures: {
    file: string;
    archetype: string;
    pages: number;
    targets: Record<string, PdfTarget>;
  }[];
}

export const generatePdfs = async (
  directory = PDF_DIRECTORY
): Promise<PdfManifest> => {
  await mkdir(directory, { recursive: true });
  const fixtures = createPdfFixtures();

  const manifest: PdfManifest = {
    coordinates:
      "Normalized [left, top, width, height], top-left origin; text advance width and Helvetica ascender/descender rectangle (718/-207 units). Pages start at 1.",
    fixtures: fixtures.map(({ file, archetype, pages, targets }) => ({
      archetype,
      file,
      pages,
      targets,
    })),
    licence:
      "CC0-1.0: original fictional fixture text, layout and raster glyphs dedicated to the public domain.",
    version: 1,
  };

  await Promise.all(
    fixtures.map(async (fixture) => {
      await writeFile(path.join(directory, fixture.file), fixture.bytes);
    })
  );

  const formatter = fileURLToPath(
    new URL(
      "bin/howells-oxfmt.mjs",
      import.meta.resolve("@howells/lint/package.json")
    )
  );

  const formatted = execFileSync(
    process.execPath,
    [formatter, "--stdin-filepath", "manifest.json"],
    {
      cwd: PACKAGE_ROOT,
      encoding: "utf-8",
      input: `${JSON.stringify(manifest, null, 2)}\n`,
    }
  );

  await writeFile(path.join(directory, "manifest.json"), formatted);

  return manifest;
};

if (import.meta.main) {
  const manifest = await generatePdfs();
  process.stdout.write(
    `Generated ${manifest.fixtures.length} deterministic PDF fixtures.\n`
  );
}
