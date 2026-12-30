/// <reference lib="dom" />

// Drives the rendered capability matrix (components/home/capability-matrix
// .astro) from its TanStack table (lib/matrix.ts): it moves and hides the
// server-rendered rows and columns rather than drawing new ones.

import { COUNT, createMatrix, METHOD } from "./matrix";
import type { Matrix, MatrixData } from "./matrix";

/** The floating header's height: the table's header sticks just under it. */
const HEADER = 64;

const need = <T extends Element>(
  root: Element,
  selector: string,
  type: abstract new () => T
): T => {
  const element = root.querySelector(selector);

  if (!(element instanceof type)) {
    throw new TypeError(`the capability matrix is missing ${selector}`);
  }

  return element;
};

interface View {
  data: MatrixData;
  table: Matrix;
  /** The providers being compared; none means all of them. */
  compared: Set<string>;
  body: HTMLTableSectionElement;
  head: HTMLTableSectionElement;
  empty: HTMLTableRowElement;
  emptyMessage: HTMLElement;
  filter: HTMLInputElement;
  status: HTMLElement;
  reset: HTMLButtonElement;
  resets: HTMLButtonElement[];
  scroll: HTMLElement;
  chips: HTMLButtonElement[];
  sorts: HTMLButtonElement[];
  rows: Map<string, HTMLTableRowElement>;
  columns: Map<string, HTMLElement[]>;
}

/** The table's data, read back from the rows the server rendered. */
const dataOf = (
  rows: HTMLTableRowElement[],
  chips: HTMLButtonElement[]
): MatrixData => ({
  providers: chips.map((chip) => chip.dataset.matrixProvider ?? ""),
  rows: rows.map((row) => ({
    name: row.dataset.row ?? "",
    providers: (row.dataset.providers ?? "").split(" ").filter(Boolean),
    summary: row.dataset.summary ?? "",
  })),
});

const viewOf = (root: HTMLElement): View => {
  const body = need(root, "[data-matrix-body]", HTMLTableSectionElement);

  const rowList = [
    ...body.querySelectorAll<HTMLTableRowElement>("tr[data-row]"),
  ];

  const chips = [
    ...root.querySelectorAll<HTMLButtonElement>("[data-matrix-provider]"),
  ];

  const data = dataOf(rowList, chips);

  const columns = new Map(
    [METHOD, COUNT, ...data.providers].map((column) => [
      column,
      [...root.querySelectorAll<HTMLElement>(`[data-col="${column}"]`)],
    ])
  );

  return {
    body,
    chips,
    columns,
    compared: new Set(),
    data,
    empty: need(root, "[data-matrix-empty]", HTMLTableRowElement),
    emptyMessage: need(root, "[data-matrix-empty-message]", HTMLElement),
    filter: need(root, "[data-matrix-filter]", HTMLInputElement),
    head: need(root, "thead", HTMLTableSectionElement),
    reset: need(root, "[data-matrix-reset]", HTMLButtonElement),
    resets: [
      ...root.querySelectorAll<HTMLButtonElement>("[data-matrix-reset]"),
    ],
    rows: new Map(rowList.map((row) => [row.dataset.row ?? "", row])),
    scroll: need(root, "[data-matrix-scroll]", HTMLElement),
    sorts: [...root.querySelectorAll<HTMLButtonElement>("[data-sort]")],
    status: need(root, "[data-matrix-status]", HTMLElement),
    table: createMatrix(data),
  };
};

/** Measured rather than guessed from the viewport: comparing fewer providers can make a phone's table fit too. */
const fit = ({ scroll }: View) => {
  delete scroll.dataset.fits;
  scroll.toggleAttribute(
    "data-fits",
    scroll.scrollWidth <= scroll.clientWidth + 1
  );
};

/** Rows in the model's order; the ones filtered out hide, and the ones no compared provider offers step back. */
const renderRows = ({
  compared,
  empty,
  emptyMessage,
  filter,
  rows,
  table,
}: View) => {
  const model = table.getRowModel().rows;
  const shown = new Set(model.map((row) => row.id));

  for (const row of model) {
    const element = rows.get(row.id);

    if (element !== undefined) {
      empty.before(element);

      const offered = row.original.providers.some(
        (label) => compared.size === 0 || compared.has(label)
      );

      element.toggleAttribute("data-none", !offered);
    }
  }

  for (const [id, element] of rows) {
    element.hidden = !shown.has(id);
  }

  empty.hidden = model.length > 0;

  if (model.length === 0) {
    const query = filter.value.trim();
    emptyMessage.textContent =
      query === ""
        ? "No methods match these filters."
        : `No methods match "${query}".`;
  }
};

const renderColumns = ({ columns, data, table }: View) => {
  for (const label of data.providers) {
    const visible = table.getColumn(label)?.getIsVisible() ?? true;

    for (const cell of columns.get(label) ?? []) {
      cell.hidden = !visible;
    }
  }
};

const renderControls = ({
  chips,
  compared,
  filter,
  reset,
  sorts,
  status,
  table,
  data,
}: View) => {
  for (const button of sorts) {
    const sorted =
      table.getColumn(button.dataset.sort ?? "")?.getIsSorted() ?? false;

    const th = button.closest("th");

    if (sorted === false) {
      th?.removeAttribute("aria-sort");
    } else {
      th?.setAttribute(
        "aria-sort",
        sorted === "asc" ? "ascending" : "descending"
      );
    }

    button.setAttribute("aria-pressed", String(sorted !== false));
  }

  for (const chip of chips) {
    chip.setAttribute(
      "aria-pressed",
      String(compared.has(chip.dataset.matrixProvider ?? ""))
    );
  }

  const shown = table.getRowModel().rows.length;
  const total = data.rows.length;
  status.textContent =
    shown === total ? `${total} methods` : `${shown} of ${total} methods`;
  reset.hidden =
    table.atoms.sorting.get().length === 0 &&
    filter.value === "" &&
    compared.size === 0;
};

const render = (view: View) => {
  renderRows(view);
  renderColumns(view);
  renderControls(view);
  fit(view);
};

const applyCompared = ({ compared, data, table }: View) => {
  table.setColumnVisibility(
    Object.fromEntries(
      data.providers.map((label) => [
        label,
        compared.size === 0 || compared.has(label),
      ])
    )
  );
};

const bindSorting = (view: View) => {
  for (const button of view.sorts) {
    button.addEventListener("click", () => {
      const column = view.table.getColumn(button.dataset.sort ?? "");

      if (column === undefined) {
        throw new Error(
          `the capability matrix has no column ${button.dataset.sort ?? ""}`
        );
      }

      const next = column.getNextSortingOrder();
      view.table.setSorting(
        next === false ? [] : [{ desc: next === "desc", id: column.id }]
      );
      render(view);
    });
  }
};

const bindFiltering = (view: View) => {
  view.filter.addEventListener("input", () => {
    view.table.setGlobalFilter(view.filter.value.trim());
    render(view);
  });

  for (const chip of view.chips) {
    chip.addEventListener("click", () => {
      const label = chip.dataset.matrixProvider ?? "";

      if (!view.compared.delete(label)) {
        view.compared.add(label);
      }

      applyCompared(view);
      render(view);
    });
  }

  for (const button of view.resets) {
    button.addEventListener("click", () => {
      view.compared.clear();
      view.filter.value = "";
      view.table.setGlobalFilter("");
      view.table.setSorting([]);
      applyCompared(view);
      render(view);
      view.filter.focus();
    });
  }
};

/** The column under the pointer lights up with its row, so a cell reads as a pair. */
const bindCrosshair = (root: HTMLElement, { columns }: View) => {
  let hot: string | null = null;

  const heat = (column: string | null) => {
    const next = column === METHOD || column === COUNT ? null : column;

    if (next === hot) {
      return;
    }

    for (const cell of columns.get(hot ?? "") ?? []) {
      cell.classList.remove("is-hot");
    }

    hot = next;

    for (const cell of columns.get(hot ?? "") ?? []) {
      cell.classList.add("is-hot");
    }
  };

  root.addEventListener("pointerover", (event) => {
    const cell =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>("tbody [data-col]")
        : null;

    heat(cell?.dataset.col ?? null);
  });
  root.addEventListener("pointerleave", () => {
    heat(null);
  });
};

const bindScrolling = (view: View) => {
  const { body, head, scroll } = view;
  scroll.addEventListener(
    "scroll",
    () => {
      scroll.toggleAttribute("data-scrolled", scroll.scrollLeft > 0);
    },
    { passive: true }
  );
  new ResizeObserver(() => {
    fit(view);
  }).observe(scroll);

  // Once the header sticks, it hides the rows passing above it.
  const stick = () => {
    scroll.toggleAttribute(
      "data-stuck",
      head.getBoundingClientRect().top <= HEADER + 0.5 &&
        body.getBoundingClientRect().top < HEADER
    );
  };

  addEventListener("scroll", stick, { passive: true });
  stick();
};

export const bindMatrix = (root: HTMLElement) => {
  const view = viewOf(root);
  bindSorting(view);
  bindFiltering(view);
  bindCrosshair(root, view);
  bindScrolling(view);
  render(view);
};
