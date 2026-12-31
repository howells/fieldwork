/// <reference lib="dom" />

// Drives the router patch bay (components/home/router.astro): choose a
// capability, then a provider that offers it, and the wires and router.ts
// follow. Which providers can take a capability comes from the SDK through
// the bay's data, so the bay never offers a route router() would refuse.

import { renderCode } from "./code-dom";
import { byPointer } from "./enter";
import { onReveal, reducedMotion } from "./reveal";
import { INITIAL_FOCUS, routerCode } from "./router-code";

interface BayData {
  /** Every capability, in the SDK's order. */
  capabilities: string[];
  initial: [string, string][];
  /** Adapter name to display label. */
  labels: Record<string, string>;
  /** Capability to the adapter names that offer it. */
  offers: Record<string, string[]>;
}

interface Bay {
  data: BayData;
  bay: HTMLElement;
  wires: SVGSVGElement;
  code: HTMLElement;
  caption: HTMLElement;
  reset: HTMLButtonElement;
  capabilities: Map<string, HTMLButtonElement>;
  providers: Map<string, HTMLButtonElement>;
  routes: Map<string, string>;
  /** The capability being routed. */
  chosen: string | null;
  /** The capability router.ts's last two lines ask about. */
  focus: string;
  /** A capability or provider under the pointer. */
  previewed: string | null;
  sample: string;
  /** The wires on screen, by capability, with the provider each lands on. */
  drawn: Map<string, { name: string; path: SVGPathElement }>;
  /** Not yet in view, so the first wires have still to draw in. */
  waiting: boolean;
}

const SVG = "http://www.w3.org/2000/svg";

const need = <T extends Element>(
  root: Element,
  selector: string,
  type: abstract new () => T
): T => {
  const element = root.querySelector(selector);

  if (!(element instanceof type)) {
    throw new TypeError(`the router bay is missing ${selector}`);
  }

  return element;
};

const buttons = (root: Element, attribute: string) =>
  new Map(
    [...root.querySelectorAll<HTMLButtonElement>(`[data-${attribute}]`)].map(
      (button) => [button.getAttribute(`data-${attribute}`) ?? "", button]
    )
  );

/** The bay's data, read back from the buttons the server rendered. */
const dataOf = (
  capabilities: Map<string, HTMLButtonElement>,
  providers: Map<string, HTMLButtonElement>
): BayData => ({
  capabilities: [...capabilities.keys()],
  initial: [...capabilities].flatMap(([capability, button]) =>
    button.dataset.initial === undefined
      ? []
      : [[capability, button.dataset.initial] satisfies [string, string]]
  ),
  labels: Object.fromEntries(
    [...providers].map(([name, button]) => [name, button.textContent.trim()])
  ),
  offers: Object.fromEntries(
    [...capabilities].map(([capability, button]) => [
      capability,
      (button.dataset.offers ?? "").split(" ").filter(Boolean),
    ])
  ),
});

const bayOf = (root: HTMLElement): Bay => {
  const capabilities = buttons(root, "capability");
  const providers = buttons(root, "provider");
  const data = dataOf(capabilities, providers);
  const routes = new Map(data.initial);

  return {
    bay: need(root, ".bay", HTMLElement),
    capabilities,
    caption: need(root, "[data-bay-caption]", HTMLElement),
    chosen: null,
    code: need(
      need(root, "[data-bay-code]", HTMLElement),
      "pre > code",
      HTMLElement
    ),
    data,
    drawn: new Map(),
    focus: INITIAL_FOCUS,
    previewed: null,
    providers,
    reset: need(root, "[data-bay-reset]", HTMLButtonElement),
    routes,
    sample: routerCode(routes, INITIAL_FOCUS),
    waiting: false,
    wires: need(root, "[data-bay-wires]", SVGSVGElement),
  };
};

const label = ({ data }: Bay, name: string) => data.labels[name] ?? name;

const offers = ({ data }: Bay, capability: string | null) =>
  data.offers[capability ?? ""] ?? [];

/** Routes kept in the SDK's capability order, so the code reads the way the list does. */
const ordered = ({ data }: Bay, routes: Map<string, string>) => {
  const next = new Map<string, string>();

  for (const capability of data.capabilities) {
    const name = routes.get(capability);

    if (name !== undefined) {
      next.set(capability, name);
    }
  }

  return next;
};

const portOf = (state: Bay, button: HTMLButtonElement) => {
  const port = need(button, "[data-port]", HTMLElement).getBoundingClientRect();
  const box = state.bay.getBoundingClientRect();

  return {
    x: port.left + port.width / 2 - box.left,
    y: port.top + port.height / 2 - box.top,
  };
};

const curve = (state: Bay, capability: string, name: string) => {
  const from = state.capabilities.get(capability);
  const to = state.providers.get(name);

  if (from === undefined || to === undefined) {
    throw new Error(`the router bay cannot draw ${capability} to ${name}`);
  }

  const a = portOf(state, from);
  const b = portOf(state, to);
  const bend = (b.x - a.x) * 0.5;

  return `M${a.x} ${a.y}C${a.x + bend} ${a.y} ${b.x - bend} ${b.y} ${b.x} ${b.y}`;
};

/**
 * Runs a wire out from its capability, or back into it, from however much of
 * it is showing.
 */
const run = (
  path: SVGPathElement,
  way: "back" | "out",
  options: KeyframeAnimationOptions
) => {
  const length = path.getTotalLength();
  const current = path.getAnimations().find((item) => item.id === "run");

  const showing =
    current === undefined
      ? Number(way === "back")
      : 1 -
        Number(getComputedStyle(path).strokeDashoffset.replace("px", "")) /
          length;

  current?.cancel();

  const at = (shown: number) => ({
    strokeDasharray: `${length}`,
    strokeDashoffset: `${length * (1 - shown)}`,
  });

  return path.animate([at(showing), at(Number(way === "out"))], {
    easing: "cubic-bezier(0.23, 1, 0.32, 1)",
    fill: "both",
    id: "run",
    ...options,
  });
};

/** Takes a wire off the board, back into its capability when `animate` is set. */
const unwire = (state: Bay, capability: string, animate: boolean) => {
  const path = state.drawn.get(capability)?.path;
  state.drawn.delete(capability);

  if (path === undefined) {
    return;
  }

  if (!animate) {
    path.remove();

    return;
  }

  run(path, "back", { duration: 220 }).addEventListener("finish", () => {
    path.remove();
  });
};

/**
 * Brings the wires on screen in line with the routes. A wire that stays keeps
 * its element, so its weight and opacity ease between states; one that is made
 * or removed runs along its length when `animate` is set.
 */
const drawWires = (state: Bay, animate: boolean) => {
  if (state.waiting) {
    return;
  }

  const moves = animate && !reducedMotion();
  const spotlight = state.chosen ?? state.previewed;
  let made = 0;

  for (const [capability, { name }] of state.drawn) {
    if (state.routes.get(capability) !== name) {
      unwire(state, capability, moves);
    }
  }

  for (const [capability, name] of state.routes) {
    const existing = state.drawn.get(capability)?.path;
    const path = existing ?? document.createElementNS(SVG, "path");
    const hot = capability === spotlight || name === spotlight;
    path.dataset.wire = capability;
    path.setAttribute("d", curve(state, capability, name));
    path.toggleAttribute("data-hot", spotlight !== null && hot);
    path.toggleAttribute("data-dim", spotlight !== null && !hot);

    if (existing === undefined) {
      state.wires.append(path);
      state.drawn.set(capability, { name, path });

      if (moves) {
        run(path, "out", { delay: made * 80, duration: 520 }).addEventListener(
          "finish",
          (event) => {
            // Leave the wire undashed, so it can stretch when the bay resizes.
            if (event.target instanceof Animation) {
              event.target.cancel();
            }
          }
        );
        made += 1;
      }
    }
  }
};

const renderCapabilities = (state: Bay) => {
  // A provider under the pointer marks the capabilities it could take.
  const takes =
    state.chosen === null && state.providers.has(state.previewed ?? "")
      ? state.previewed
      : null;

  for (const [capability, button] of state.capabilities) {
    const target = state.routes.get(capability);
    button.toggleAttribute("data-routed", target !== undefined);
    button.toggleAttribute(
      "data-can",
      takes !== null && offers(state, capability).includes(takes)
    );
    button.setAttribute("aria-pressed", String(capability === state.chosen));
    button.setAttribute(
      "aria-label",
      `${capability}, ${target === undefined ? "no route" : `routed to ${label(state, target)}`}`
    );
  }
};

const providerLabel = (state: Bay, name: string, offering: boolean) => {
  const { chosen } = state;

  if (chosen === null) {
    return label(state, name);
  }

  if (!offering) {
    return `${label(state, name)} does not offer ${chosen}`;
  }

  return state.routes.get(chosen) === name
    ? `Remove the route from ${chosen} to ${label(state, name)}`
    : `Route ${chosen} to ${label(state, name)}`;
};

const renderProviders = (state: Bay) => {
  const used = new Set(state.routes.values());

  // The chosen capability, or else one under the pointer, marks who offers it.
  const asked =
    state.chosen ??
    (state.capabilities.has(state.previewed ?? "") ? state.previewed : null);

  const offering = new Set(offers(state, asked));

  for (const [name, button] of state.providers) {
    button.toggleAttribute("data-used", used.has(name));
    button.toggleAttribute("data-can", offering.has(name));
    button.setAttribute(
      "aria-disabled",
      String(state.chosen !== null && !offering.has(name))
    );
    button.setAttribute(
      "aria-pressed",
      String(state.chosen !== null && state.routes.get(state.chosen) === name)
    );
    button.setAttribute(
      "aria-label",
      providerLabel(state, name, offering.has(name))
    );
  }
};

const captionText = (state: Bay) => {
  const { chosen } = state;

  if (chosen === null) {
    return "Choose a capability, then a provider that offers it.";
  }

  const names = offers(state, chosen).map((name) => label(state, name));

  const who =
    names.length === 1
      ? `Only ${names[0]} offers ${chosen}.`
      : `${names.length} providers offer ${chosen}.`;

  const target = state.routes.get(chosen);

  return target === undefined
    ? `${who} Select one to route it.`
    : `${who} Routed to ${label(state, target)}. Select it again to remove.`;
};

const render = (state: Bay, animate = false) => {
  state.bay.toggleAttribute("data-choosing", state.chosen !== null);
  renderCapabilities(state);
  renderProviders(state);
  state.caption.textContent = captionText(state);
  const next = routerCode(state.routes, state.focus);

  if (next !== state.sample) {
    renderCode(state.code, next, state.sample);
    state.sample = next;
  }

  const initial = new Map(state.data.initial);
  state.reset.hidden =
    state.routes.size === initial.size &&
    [...state.routes].every(
      ([capability, name]) => initial.get(capability) === name
    );
  drawWires(state, animate);
};

const preview = (state: Bay, button: HTMLButtonElement, key: string) => {
  button.addEventListener("pointerenter", () => {
    state.previewed = key;
    render(state);
  });
  button.addEventListener("pointerleave", () => {
    state.previewed = null;
    render(state);
  });
};

const choose = (state: Bay, capability: string) => {
  state.chosen = state.chosen === capability ? null : capability;
  state.focus = capability;
  render(state);
};

/** Wires the chosen capability to a provider, or unwires it when it already goes there. */
const route = (state: Bay, name: string, animate: boolean) => {
  const { chosen } = state;

  if (chosen === null || !offers(state, chosen).includes(name)) {
    return;
  }

  const next = new Map(state.routes);

  if (next.get(chosen) === name) {
    next.delete(chosen);
  } else {
    next.set(chosen, name);
  }

  state.routes = ordered(state, next);
  render(state, animate);
};

export const bindBay = (root: HTMLElement) => {
  const state = bayOf(root);

  for (const [capability, button] of state.capabilities) {
    button.addEventListener("click", () => {
      choose(state, capability);
    });
    preview(state, button, capability);
  }

  for (const [name, button] of state.providers) {
    button.addEventListener("click", (event) => {
      route(state, name, byPointer(event));
    });
    preview(state, button, name);
  }

  state.reset.addEventListener("click", (event) => {
    state.routes = new Map(state.data.initial);
    state.chosen = null;
    state.focus = INITIAL_FOCUS;
    render(state, byPointer(event));
  });
  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.chosen !== null) {
      state.chosen = null;
      render(state);
    }
  });
  new ResizeObserver(() => {
    drawWires(state, false);
  }).observe(state.bay);

  // The opening routes draw in, one after another, on first view.
  state.waiting = onReveal(state.bay, () => {
    state.waiting = false;
    delete state.bay.dataset.waiting;
    drawWires(state, true);
  });
  state.bay.toggleAttribute("data-waiting", state.waiting);
  render(state);
};
