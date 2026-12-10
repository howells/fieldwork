import { PARSE_CASES } from "./cases/parse.ts";
import { READ_CASES } from "./cases/read.ts";
import { SEARCH_CASES } from "./cases/search.ts";
import type { BenchCase } from "./types.ts";

export const CASES: readonly BenchCase[] = [
  ...SEARCH_CASES,
  ...READ_CASES,
  ...PARSE_CASES,
];
