import { fileURLToPath } from "node:url";

export const PACKAGE_ROOT = fileURLToPath(new URL("../", import.meta.url));
export const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

export const PDF_DIRECTORY = fileURLToPath(
  new URL("../fixtures/pdfs/", import.meta.url)
);
