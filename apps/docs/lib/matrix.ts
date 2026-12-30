// The home page's capability matrix as a TanStack table: the rows are the
// SDK's methods, a column per provider says whether it offers each one, and
// a last column counts them. Sorting, the text filter and the providers being
// compared are all table state; the component renders whatever row model
// this returns.

import {
  columnFilteringFeature,
  columnVisibilityFeature,
  constructTable,
  createColumnHelper,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_includesString,
  globalFilteringFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
} from "@tanstack/table-core";
import { storeReactivityBindings } from "@tanstack/table-core/store-reactivity-bindings";

export interface MatrixRow {
  name: string;
  summary: string;
  /** Labels of the providers that offer this method. */
  providers: string[];
}

export interface MatrixData {
  rows: MatrixRow[];
  providers: string[];
}

const features = tableFeatures({
  columnFilteringFeature,
  columnVisibilityFeature,
  coreReactivityFeature: storeReactivityBindings(),
  filterFns: { includesString: filterFn_includesString },
  filteredRowModel: createFilteredRowModel(),
  globalFilteringFeature,
  rowSortingFeature,
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
  sortedRowModel: createSortedRowModel(),
});

const helper = createColumnHelper<typeof features, MatrixRow>();

/** The id of the method column and of the count column. */
export const METHOD = "method";
export const COUNT = "count";
const SUMMARY = "summary";

export const createMatrix = ({ providers, rows }: MatrixData) => {
  const columns = helper.columns([
    helper.accessor("name", { id: METHOD, sortFn: "alphanumeric" }),
    helper.accessor("summary", { enableSorting: false, id: SUMMARY }),
    // A provider column sorts the methods it offers first.
    ...providers.map((label) =>
      helper.accessor((row) => (row.providers.includes(label) ? 1 : 0), {
        enableGlobalFilter: false,
        id: label,
        sortDescFirst: true,
        sortFn: "basic",
      })
    ),
    helper.accessor((row) => row.providers.length, {
      enableGlobalFilter: false,
      id: COUNT,
      sortDescFirst: true,
      sortFn: "basic",
    }),
  ]);

  return constructTable({
    columns,
    data: rows,
    features,
    getColumnCanGlobalFilter: (column) =>
      column.id === METHOD || column.id === SUMMARY,
    getRowId: (row) => row.name,
    globalFilterFn: "includesString",
  });
};

export type Matrix = ReturnType<typeof createMatrix>;
