/// <reference lib="dom" />

// Client controller for `/compare`: live-paced `requestAnimationFrame` replay,
// speed selector (`1× / 2× / 5×`), `Jump to end`, capability tab switching
// synced to `?cap=`, `Normalized | Raw` switcher keeping the race panel intact,
// 2-of-N raw payload picker, and interactive result/silhouette selection.
import { bindAll } from "./bind";
import { reducedMotion } from "./reveal";

const formatClock = (ms: number, unit: "s" | "min"): string => {
  if (unit === "min") {
    const totalSeconds = Math.round(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;

    return `${minutes}:${String(seconds).padStart(2, "0")}`;
  }

  return `${(ms / 1000).toFixed(2)} s`;
};

const formatReplayStatus = (
  okDone: number,
  errDone: number,
  inFlight: number,
  finished: boolean
): string => {
  const parts: string[] = [];

  if (errDone > 0) {
    const errWord = errDone === 1 ? "error" : "errors";
    parts.push(`${okDone} succeeded`, `${errDone} ${errWord}`);
  } else if (finished && okDone > 1) {
    parts.push(`All ${okDone} succeeded`);
  } else {
    parts.push(`${okDone} succeeded`);
  }

  if (inFlight > 0) {
    parts.push(`${inFlight} running`);
  }

  return parts.join(", ");
};

const updateBarElement = (bar: HTMLElement | null, barPct: number): void => {
  if (bar === null) {
    return;
  }

  if (bar.tagName.toLowerCase() === "rect") {
    bar.setAttribute("width", String((barPct / 100) * 1000));
  } else {
    bar.style.width = `${barPct}%`;
  }
};

interface ReplayController {
  stop: () => void;
}

const setText = (el: HTMLElement | null, value: string): void => {
  if (el !== null) {
    el.textContent = value;
  }
};

const applyLaneText = (
  lane: HTMLElement,
  done: boolean,
  clamped: number,
  unit: "s" | "min"
): void => {
  const outEl = lane.querySelector<HTMLElement>("[data-lane-output]");
  const costEl = lane.querySelector<HTMLElement>("[data-lane-cost]");
  const timeEl = lane.querySelector<HTMLElement>("[data-lane-time]");

  if (done) {
    setText(outEl, lane.dataset.outputLabel ?? "");
    setText(costEl, lane.dataset.costLabel ?? "—");
    setText(timeEl, lane.dataset.durationLabel ?? "");

    return;
  }

  setText(outEl, "Running");
  setText(costEl, "");
  setText(timeEl, formatClock(clamped, unit));
};

const updateLaneAt = (
  panel: HTMLElement,
  lane: HTMLElement,
  clamped: number,
  maxMs: number,
  headPct: number,
  unit: "s" | "min"
): "ok" | "error" | "running" => {
  const durationMs = Number(lane.dataset.durationMs ?? "0");
  const ok = lane.dataset.ok === "true";
  const done = clamped >= durationMs;
  const barPct = Math.min(100, (Math.min(clamped, durationMs) / maxMs) * 100);

  updateBarElement(lane.querySelector<HTMLElement>("[data-bar]"), barPct);

  if (done) {
    lane.dataset.state = ok ? "done" : "error";
  } else {
    lane.dataset.state = "waiting";
  }

  for (const tick of lane.querySelectorAll<SVGElement>("[data-poll-pct]")) {
    const pct = Number(tick.dataset.pollPct ?? "0");
    tick.style.opacity = pct <= headPct ? "1" : "0";
  }

  applyLaneText(lane, done, clamped, unit);

  const providerId = lane.dataset.providerId ?? "";

  for (const target of panel.querySelectorAll<HTMLElement>(
    `[data-reveal-provider="${providerId}"]`
  )) {
    target.dataset.arrived = done ? "true" : "false";
  }

  if (!done) {
    return "running";
  }

  return ok ? "ok" : "error";
};

interface ReplayElements {
  clockEl: HTMLElement | null;
  jumpButton: HTMLButtonElement | null;
  pauseIcon: SVGElement | null;
  playButton: HTMLButtonElement | null;
  playIcon: SVGElement | null;
  playLabel: HTMLElement | null;
  playheads: HTMLElement[];
  speedButtons: HTMLButtonElement[];
  statusEl: HTMLElement | null;
}

const queryReplayElements = (panel: HTMLElement): ReplayElements => ({
  clockEl: panel.querySelector<HTMLElement>("[data-replay-clock]"),
  jumpButton: panel.querySelector<HTMLButtonElement>("[data-replay-jump]"),
  pauseIcon: panel.querySelector<SVGElement>("[data-icon-pause]"),
  playButton: panel.querySelector<HTMLButtonElement>("[data-replay-toggle]"),
  playIcon: panel.querySelector<SVGElement>("[data-icon-play]"),
  playLabel: panel.querySelector<HTMLElement>("[data-replay-label]"),
  playheads: [...panel.querySelectorAll<HTMLElement>("[data-playhead]")],
  speedButtons: [...panel.querySelectorAll<HTMLButtonElement>("[data-speed]")],
  statusEl: panel.querySelector<HTMLElement>("[data-replay-status]"),
});

interface ReplayState {
  elapsedMs: number;
  frame: number;
  lastNow: number;
  running: boolean;
  speed: number;
}

const playButtonText = (state: ReplayState, slowestMs: number): string => {
  if (state.running) {
    return "Pause";
  }

  if (state.elapsedMs > 0 && state.elapsedMs < slowestMs) {
    return "Resume";
  }

  return "Replay";
};

const syncReplayControls = (
  els: ReplayElements,
  state: ReplayState,
  slowestMs: number
): void => {
  setText(els.playLabel, playButtonText(state, slowestMs));

  if (els.playIcon !== null) {
    els.playIcon.style.display = state.running ? "none" : "";
  }

  if (els.pauseIcon !== null) {
    els.pauseIcon.style.display = state.running ? "" : "none";
  }

  if (els.jumpButton !== null) {
    els.jumpButton.hidden = !state.running && state.elapsedMs >= slowestMs;
  }

  els.playButton?.setAttribute("aria-pressed", String(state.running));
  const motionOff = reducedMotion();

  for (const btn of els.speedButtons) {
    btn.disabled = motionOff;
    btn.setAttribute(
      "aria-pressed",
      String(Number(btn.dataset.speed) === state.speed)
    );
  }
};

const bindReplayControls = (
  panel: HTMLElement,
  lanes: readonly HTMLElement[]
): ReplayController => {
  const maxMs = Number(panel.dataset.maxMs ?? "1000");
  const slowestMs = Number(panel.dataset.slowestMs ?? String(maxMs));
  const unit = panel.dataset.unit === "min" ? "min" : "s";
  const els = queryReplayElements(panel);

  const state: ReplayState = {
    elapsedMs: slowestMs,
    frame: 0,
    lastNow: 0,
    running: false,
    speed: Number(panel.dataset.defaultSpeed ?? "1"),
  };

  const updateControls = () => {
    syncReplayControls(els, state, slowestMs);
  };

  const renderAt = (currentMs: number) => {
    const clamped = Math.min(slowestMs, Math.max(0, currentMs));
    const headPct = Math.min(100, (clamped / maxMs) * 100);
    const finished = clamped >= slowestMs;

    if (els.clockEl !== null) {
      els.clockEl.textContent = formatClock(clamped, unit);
      els.clockEl.dataset.active = state.running ? "true" : "false";
    }

    for (const head of els.playheads) {
      head.style.left = `${headPct}%`;
      head.style.opacity = state.running || !finished ? "1" : "0";
    }

    let okDone = 0;
    let errDone = 0;
    let inFlight = 0;

    for (const lane of lanes) {
      const outcome = updateLaneAt(panel, lane, clamped, maxMs, headPct, unit);

      if (outcome === "ok") {
        okDone += 1;
      } else if (outcome === "error") {
        errDone += 1;
      } else {
        inFlight += 1;
      }
    }

    setText(
      els.statusEl,
      formatReplayStatus(okDone, errDone, inFlight, finished)
    );
  };

  const stop = () => {
    state.running = false;
    cancelAnimationFrame(state.frame);
    updateControls();
  };

  const jumpToEnd = () => {
    stop();
    state.elapsedMs = slowestMs;
    renderAt(state.elapsedMs);
    updateControls();
  };

  const step = (now: number) => {
    if (!state.running) {
      return;
    }

    const delta = Math.min(100, now - state.lastNow);
    state.lastNow = now;
    state.elapsedMs = Math.min(
      slowestMs,
      state.elapsedMs + delta * state.speed
    );
    renderAt(state.elapsedMs);

    if (state.elapsedMs >= slowestMs) {
      stop();

      return;
    }

    state.frame = requestAnimationFrame(step);
  };

  const start = (fromStart: boolean) => {
    if (reducedMotion()) {
      jumpToEnd();

      return;
    }

    if (fromStart || state.elapsedMs >= slowestMs) {
      state.elapsedMs = 0;
    }

    state.running = true;
    state.lastNow = performance.now();
    renderAt(state.elapsedMs);
    updateControls();
    state.frame = requestAnimationFrame(step);
  };

  els.playButton?.addEventListener("click", () => {
    if (state.running) {
      stop();
      renderAt(state.elapsedMs);
    } else {
      start(state.elapsedMs >= slowestMs);
    }
  });

  els.jumpButton?.addEventListener("click", jumpToEnd);

  for (const btn of els.speedButtons) {
    btn.addEventListener("click", () => {
      state.speed = Number(btn.dataset.speed ?? "1");
      updateControls();
    });
  }

  renderAt(slowestMs);
  updateControls();

  return { stop };
};

const bindViewToggle = (panel: HTMLElement): void => {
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

  for (const btn of viewButtons) {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.viewMode === "raw" ? "raw" : "normalized";
      setViewMode(mode);
    });
  }
};

const bindRawPicker = (panel: HTMLElement): void => {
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

const createProviderSelector =
  (panel: HTMLElement, lanes: readonly HTMLElement[]) =>
  (providerId: string): void => {
    for (const lane of lanes) {
      const selected = lane.dataset.providerId === providerId;
      lane.dataset.selected = String(selected);

      if (lane.tagName === "BUTTON") {
        lane.setAttribute("aria-pressed", String(selected));
      }
    }

    for (const el of panel.querySelectorAll<HTMLElement>(
      "[data-extract-col]"
    )) {
      el.dataset.selected = String(el.dataset.extractCol === providerId);
    }

    for (const el of panel.querySelectorAll<HTMLElement>(
      "[data-provider-chip]"
    )) {
      el.setAttribute(
        "aria-pressed",
        String(el.dataset.providerChip === providerId)
      );
    }

    for (const el of panel.querySelectorAll<HTMLElement>(
      "[data-provider-panel]"
    )) {
      el.hidden = el.dataset.providerPanel !== providerId;
    }

    for (const el of panel.querySelectorAll<HTMLElement>("[data-read-card]")) {
      el.setAttribute(
        "aria-pressed",
        String(el.dataset.readCard === providerId)
      );
    }

    for (const el of panel.querySelectorAll<HTMLElement>(
      "[data-read-preview]"
    )) {
      el.hidden = el.dataset.readPreview !== providerId;
    }
  };

const bindSearchDetail = (
  panel: HTMLElement,
  selectProvider: (id: string) => void
): void => {
  const searchCells = [
    ...panel.querySelectorAll<HTMLButtonElement>("[data-search-cell]"),
  ];

  if (searchCells.length === 0) {
    return;
  }

  const detailProvider = panel.querySelector<HTMLElement>(
    "[data-detail-provider]"
  );

  const detailRank = panel.querySelector<HTMLElement>("[data-detail-rank]");
  const detailScore = panel.querySelector<HTMLElement>("[data-detail-score]");
  const detailTitle = panel.querySelector<HTMLElement>("[data-detail-title]");
  const detailUrl = panel.querySelector<HTMLAnchorElement>("[data-detail-url]");

  const detailSnippet = panel.querySelector<HTMLElement>(
    "[data-detail-snippet]"
  );

  const detailDate = panel.querySelector<HTMLElement>("[data-detail-date]");
  const detailAvg = panel.querySelector<HTMLElement>("[data-detail-avg]");

  const highlightSameHost = (host: string | undefined) => {
    for (const cell of searchCells) {
      const same =
        host !== undefined &&
        host !== "" &&
        cell.dataset.host === host &&
        cell.getAttribute("aria-pressed") !== "true";

      cell.dataset.sameHostActive = String(same);
    }
  };

  const hostState = { current: searchCells[0]?.dataset.host };
  highlightSameHost(hostState.current);

  for (const cell of searchCells) {
    cell.addEventListener("mouseenter", () => {
      highlightSameHost(cell.dataset.host);
    });
    cell.addEventListener("mouseleave", () => {
      highlightSameHost(hostState.current);
    });
    cell.addEventListener("click", () => {
      for (const other of searchCells) {
        other.setAttribute("aria-pressed", String(other === cell));
      }

      hostState.current = cell.dataset.host;
      highlightSameHost(hostState.current);
      selectProvider(cell.dataset.providerId ?? "");
      setText(detailProvider, cell.dataset.providerLabel ?? "");
      setText(detailRank, cell.dataset.rankLabel ?? "");
      setText(detailScore, cell.dataset.score ?? "");
      setText(detailTitle, cell.dataset.title ?? "");

      if (detailUrl !== null) {
        const href = cell.dataset.url ?? "#";
        detailUrl.href = href;
        detailUrl.textContent = href.replace(/^https?:\/\//u, "");
      }

      const snippet = cell.dataset.snippet ?? "";
      setText(
        detailSnippet,
        snippet === "" ? "No snippet returned (titles and URLs only)." : snippet
      );
      setText(detailDate, cell.dataset.date ?? "No date returned");
      setText(detailAvg, cell.dataset.avg ?? "");
    });
  }
};

const bindCapabilityPanel = (panel: HTMLElement): ReplayController => {
  const lanes = [...panel.querySelectorAll<HTMLElement>("[data-lane]")];
  const controller = bindReplayControls(panel, lanes);
  const selectProvider = createProviderSelector(panel, lanes);

  bindViewToggle(panel);
  bindRawPicker(panel);
  bindSearchDetail(panel, selectProvider);

  for (const lane of lanes) {
    if (lane.dataset.ok !== "true") {
      continue;
    }

    lane.addEventListener("click", () => {
      const id = lane.dataset.providerId ?? "";

      if (id === "") {
        return;
      }

      selectProvider(id);

      const firstCell = panel.querySelector<HTMLButtonElement>(
        `[data-search-cell][data-provider-id="${id}"]`
      );

      firstCell?.click();
    });
  }

  for (const chip of panel.querySelectorAll<HTMLButtonElement>(
    "[data-provider-chip]"
  )) {
    chip.addEventListener("click", () => {
      const id = chip.dataset.providerChip ?? "";

      if (id !== "") {
        selectProvider(id);
      }
    });
  }

  for (const card of panel.querySelectorAll<HTMLButtonElement>(
    "[data-read-card]"
  )) {
    card.addEventListener("click", () => {
      const id = card.dataset.readCard ?? "";

      if (id !== "") {
        selectProvider(id);
      }
    });
  }

  for (const moreBtn of panel.querySelectorAll<HTMLButtonElement>(
    "[data-show-more-results]"
  )) {
    moreBtn.addEventListener("click", () => {
      const container = moreBtn.closest<HTMLElement>("[data-provider-panel]");

      if (container === null) {
        return;
      }

      for (const extra of container.querySelectorAll<HTMLElement>(
        "[data-extra-result]"
      )) {
        extra.hidden = false;
      }

      moreBtn.hidden = true;
    });
  }

  return controller;
};

export const initCompareApp = (): void => {
  bindAll("[data-compare-app]", (root) => {
    const tabs = [
      ...root.querySelectorAll<HTMLButtonElement>("[data-cap-tab]"),
    ];

    const panels = [...root.querySelectorAll<HTMLElement>("[data-cap-panel]")];
    const controllers = new Map<string, { stop: () => void }>();

    for (const panel of panels) {
      const cap = panel.dataset.capPanel ?? "";
      controllers.set(cap, bindCapabilityPanel(panel));
    }

    const activate = (cap: string, updateUrl: boolean) => {
      if (!panels.some((panel) => panel.dataset.capPanel === cap)) {
        return;
      }

      for (const ctrl of controllers.values()) {
        ctrl.stop();
      }

      for (const tab of tabs) {
        const active = tab.dataset.capTab === cap;
        tab.setAttribute("aria-selected", String(active));
        tab.tabIndex = active ? 0 : -1;
      }

      for (const panel of panels) {
        panel.hidden = panel.dataset.capPanel !== cap;
      }

      if (updateUrl) {
        const url = new URL(window.location.href);
        url.searchParams.set("cap", cap);
        window.history.replaceState(null, "", url.toString());
      }
    };

    for (const [index, tab] of tabs.entries()) {
      tab.addEventListener("click", () => {
        activate(tab.dataset.capTab ?? "", true);
      });
      tab.addEventListener("keydown", (event) => {
        const nextIdx = new Map([
          ["ArrowLeft", (index - 1 + tabs.length) % tabs.length],
          ["ArrowRight", (index + 1) % tabs.length],
          ["End", tabs.length - 1],
          ["Home", 0],
        ]).get(event.key);

        if (nextIdx === undefined) {
          return;
        }

        event.preventDefault();
        const next = tabs[nextIdx];

        if (next !== undefined) {
          activate(next.dataset.capTab ?? "", true);
          next.focus();
        }
      });
    }

    const params = new URLSearchParams(window.location.search);

    const requested =
      params.get("cap") ?? window.location.hash.replace(/^#/u, "");

    if (
      requested !== "" &&
      panels.some((panel) => panel.dataset.capPanel === requested)
    ) {
      activate(requested, false);
      const selected = tabs.find((tab) => tab.dataset.capTab === requested);
      const strip = selected?.parentElement;

      if (selected && strip) {
        strip.scrollLeft =
          selected.offsetLeft - (strip.clientWidth - selected.offsetWidth) / 2;
      }
    }
  });
};
