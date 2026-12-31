// Shapes a tool's result for a model: drops `raw` and cuts long text to a
// shared character budget, prioritizing answers and focused passages across
// the entire result before full page bodies and alternate renderings.

import { isJsonObject, isList, isText } from "../json.js";
import type { JsonObject, JsonValue } from "../json.js";
import { joinPath } from "../path.js";
import type { Capability } from "../types.js";

/** Text of this length or less, such as titles, URLs and snippets, is never cut. */
const SHORT_TEXT = 500;

/**
 * Keys whose contents belong to the caller, the script or the extraction, not
 * to Fieldwork: a key called `raw` inside them is a value, so it stays.
 */
const VERBATIM = new Set([
  "answers",
  "breakdown",
  "data",
  "output",
  "result",
  "values",
]);

/**
 * Priority tier for spending the shared budget across the whole result tree.
 * Answers and focused passages (excerpts, snippets, summaries) are budgeted
 * across every result before full page bodies (markdown, content, text) and
 * alternate renderings (html, rawHtml).
 */
const TIERS: readonly ReadonlySet<string>[] = [
  new Set(["answer", "output"]),
  new Set(["excerpts", "snippet", "summary"]),
  new Set(["markdown", "content", "text"]),
];

const LAST_TIER_KEYS = new Set(["html", "rawHtml"]);
const OTHER_TIER = TIERS.length;
const LAST_TIER = TIERS.length + 1;

const tierOf = (key: string | undefined): number => {
  if (key === undefined) {
    return OTHER_TIER;
  }

  const index = TIERS.findIndex((keys) => keys.has(key));

  if (index !== -1) {
    return index;
  }

  return LAST_TIER_KEYS.has(key) ? LAST_TIER : OTHER_TIER;
};

interface Slot {
  kept: number;
  length: number;
  markdown: boolean;
  tier: number;
}

/** Pass 1: collects every long string slot in tree order, skipping non-verbatim `raw` keys. */
const collect = (
  value: JsonValue | undefined,
  verbatim: boolean,
  key: string | undefined,
  slots: Slot[]
): void => {
  if (isText(value)) {
    if (value.length > SHORT_TEXT) {
      slots.push({
        kept: value.length,
        length: value.length,
        markdown: key === "markdown",
        tier: tierOf(key),
      });
    }

    return;
  }

  if (isList(value)) {
    for (const item of value) {
      collect(item, verbatim, key, slots);
    }

    return;
  }

  if (!isJsonObject(value)) {
    return;
  }

  for (const [entryKey, item] of Object.entries(value)) {
    if (!verbatim && entryKey === "raw") {
      continue;
    }

    collect(item, verbatim || VERBATIM.has(entryKey), entryKey, slots);
  }
};

/** Allocates `budget` across `slots` in priority-tier order, preserving tree order within each tier. */
const allocate = (slots: readonly Slot[], budget: number): void => {
  let remaining = budget;

  for (const slot of slots.toSorted((a, b) => a.tier - b.tier)) {
    const kept = Math.min(slot.length, remaining);
    slot.kept = kept;
    remaining -= kept;
  }
};

/** Share only the space already assigned to batch Markdown. Filling shorter
 * pages first leaves their unused space for the longer ones. The original
 * slots stay in render order, including when providers return partial batches.
 */
const sharePageBodies = (slots: readonly Slot[]): void => {
  const bodies = slots.filter((slot) => slot.markdown);

  if (bodies.length < 2 || bodies.every((slot) => slot.kept === slot.length)) {
    return;
  }

  let remaining = bodies.reduce((sum, slot) => sum + slot.kept, 0);
  bodies.sort((a, b) => a.length - b.length);

  for (const [index, body] of bodies.entries()) {
    const share = Math.ceil(remaining / (bodies.length - index));
    body.kept = Math.min(body.length, share);
    remaining -= body.kept;
  }
};

interface RenderState {
  index: number;
  slots: readonly Slot[];
  truncated: JsonObject[];
}

/** Pass 2: rebuilds the value without `raw`, applying each slot's allocated length. */
const render = (
  value: JsonValue | undefined,
  verbatim: boolean,
  state: RenderState,
  path: readonly (string | number)[]
): JsonValue | undefined => {
  if (isText(value)) {
    if (value.length <= SHORT_TEXT) {
      return value;
    }

    const slot = state.slots[state.index];
    state.index += 1;
    const kept = slot?.kept ?? value.length;

    if (kept === value.length) {
      return value;
    }

    state.truncated.push({
      length: value.length,
      path: joinPath(path),
      shown: kept,
    });

    return `${value.slice(0, kept)}\n\n[cut: ${kept} of ${value.length} characters shown]`;
  }

  if (isList(value)) {
    return value.map(
      (item, index) => render(item, verbatim, state, [...path, index]) ?? null
    );
  }

  if (!isJsonObject(value)) {
    return value;
  }

  const entries = Object.entries(value).filter(
    ([key]) => verbatim || key !== "raw"
  );

  return Object.fromEntries(
    entries.map(([key, item]) => [
      key,
      render(item, verbatim || VERBATIM.has(key), state, [...path, key]),
    ])
  );
};

/**
 * A result as a model should see it: the provider's `raw` response dropped at
 * every depth except inside extracted values, and long text cut to one budget
 * shared across the result. Answers and focused passages (excerpts, snippets,
 * summaries) spend the budget across every item before full page bodies and
 * alternate renderings such as HTML.
 */
export const forModel = (
  result: JsonObject,
  budget: number,
  capability: Capability
): JsonObject => {
  const slots: Slot[] = [];
  collect(result, false, undefined, slots);
  allocate(slots, budget);

  if (capability === "readMany") {
    sharePageBodies(slots);
  }

  const state: RenderState = { index: 0, slots, truncated: [] };
  const shaped = render(result, false, state, []);
  const output = isJsonObject(shaped) ? shaped : {};

  if (state.truncated.length > 0) {
    output.truncated = state.truncated;
  }

  return output;
};
