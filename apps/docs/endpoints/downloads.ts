import { readFile } from "node:fs/promises";
import path from "node:path";

import results from "../data/benchmark.json";

// These seven downloads are emitted at build time. Only the scored, public
// snapshot and the synthetic source documents belong on the site.
const pdfs = results
  .filter(({ task }) => task === "pdf")
  .map(({ input }) => input);

export const getStaticPaths = () =>
  ["results.json", ...pdfs].map((file) => ({
    params: { file },
  }));

export const GET = async ({
  params: { file },
}: {
  params: { file: string };
}) => {
  if (file === "results.json") {
    return Response.json(results);
  }

  if (
    !pdfs.includes(file) ||
    path.basename(file) !== file ||
    !file.endsWith(".pdf")
  ) {
    throw new Error(`Unknown PDF fixture: ${file}`);
  }

  const pdf = await readFile(path.resolve("../bench/fixtures/pdfs", file));

  return new Response(pdf, { headers: { "Content-Type": "application/pdf" } });
};
