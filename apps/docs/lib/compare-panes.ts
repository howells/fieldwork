/// <reference lib="dom" />

// The output panes under a Compare replay: the Normalized and Raw switch, and
// the picker for which raw responses show side by side.
import { byPointer, enter } from "./enter";
import { bindIndicator } from "./indicator";

export const need = (root: HTMLElement, selector: string): HTMLElement => {
  const element = root.querySelector<HTMLElement>(selector);

  if (element === null) {
    throw new Error(`Compare is missing ${selector}`);
  }

  return element;
};

export const bindViewToggle = (panel: HTMLElement): void => {
  const viewButtons = [
    ...panel.querySelectorAll<HTMLButtonElement>("[data-view-mode]"),
  ];

  const normalizedPane = panel.querySelector<HTMLElement>(
    "[data-pane-normalized]"
  );

  const rawPane = panel.querySelector<HTMLElement>("[data-pane-raw]");
  const legendEl = panel.querySelector<HTMLElement>("[data-normalized-legend]");

  const setViewMode = (mode: "normalized" | "raw") => {
    for (const btn of viewButtons) {
      btn.setAttribute("aria-pressed", String(btn.dataset.viewMode === mode));
    }

    if (normalizedPane !== null) {
      normalizedPane.hidden = mode !== "normalized";
    }

    if (rawPane !== null) {
      rawPane.hidden = mode !== "raw";
    }

    if (legendEl !== null) {
      legendEl.hidden = mode !== "normalized";
    }
  };

  const place = bindIndicator(need(panel, "[data-views]"));

  for (const btn of viewButtons) {
    btn.addEventListener("click", (event) => {
      if (btn.getAttribute("aria-pressed") === "true") {
        return;
      }

      const mode = btn.dataset.viewMode === "raw" ? "raw" : "normalized";
      setViewMode(mode);
      place(byPointer(event));
      const pane = mode === "raw" ? rawPane : normalizedPane;

      if (byPointer(event) && pane !== null) {
        enter(pane);
      }
    });
  }
};

export const bindRawPicker = (panel: HTMLElement): void => {
  const rawPickers = [
    ...panel.querySelectorAll<HTMLButtonElement>("[data-raw-pick]"),
  ];

  if (rawPickers.length === 0) {
    return;
  }

  const rawCards = [...panel.querySelectorAll<HTMLElement>("[data-raw-card]")];
  const rawCountEl = panel.querySelector<HTMLElement>("[data-raw-count]");

  const selectedRaw = rawPickers.flatMap((btn) =>
    btn.getAttribute("aria-pressed") === "true"
      ? [btn.dataset.rawPick ?? ""]
      : []
  );

  const maxRaw = Math.min(2, rawPickers.length);

  const syncRaw = () => {
    for (const btn of rawPickers) {
      const active = selectedRaw.includes(btn.dataset.rawPick ?? "");
      btn.setAttribute("aria-pressed", String(active));
    }

    for (const card of rawCards) {
      card.hidden = !selectedRaw.includes(card.dataset.rawCard ?? "");
    }

    if (rawCountEl !== null) {
      rawCountEl.textContent = `${selectedRaw.length} of ${rawPickers.length} selected`;
    }
  };

  for (const btn of rawPickers) {
    btn.addEventListener("click", () => {
      const id = btn.dataset.rawPick ?? "";
      const idx = selectedRaw.indexOf(id);

      if (idx === -1) {
        if (selectedRaw.length >= maxRaw) {
          selectedRaw.shift();
        }

        selectedRaw.push(id);
      } else if (selectedRaw.length > 1) {
        selectedRaw.splice(idx, 1);
      }

      syncRaw();
    });
  }

  syncRaw();
};
