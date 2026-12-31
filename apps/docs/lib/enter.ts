/// <reference lib="dom" />

import { reducedMotion } from "./reveal";

/** A click made with a pointer. A key press on a button also fires one, with no detail. */
export const byPointer = (event: MouseEvent) => event.detail !== 0;

/**
 * Brings in content a click has just shown, each element a beat after the
 * last. Not for the keyboard, where the change should be instant. With reduced
 * motion the content fades without moving.
 */
export const enter = (...elements: Element[]) => {
  const from = reducedMotion() ? "none" : "translateY(6px)";

  for (const [index, element] of elements.entries()) {
    element.animate(
      [
        { opacity: 0, transform: from },
        { opacity: 1, transform: "none" },
      ],
      {
        delay: Math.min(index, 8) * 40,
        duration: 240,
        easing: "cubic-bezier(0.23, 1, 0.32, 1)",
        fill: "backwards",
      }
    );
  }
};
