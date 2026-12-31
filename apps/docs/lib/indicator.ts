/// <reference lib="dom" />

/**
 * Drives the highlight of a strip of tabs or toggles: one shape that slides
 * to the selected item (theme.css, .tab-indicator). Returns the function that
 * places it, to call after each selection. It slides for the pointer, and
 * jumps for the keyboard and on resize, where motion would only lag behind.
 */
export const bindIndicator = (strip: HTMLElement) => {
  const indicator = strip.querySelector<HTMLElement>(".tab-indicator");

  if (indicator === null) {
    throw new Error("the strip has no indicator");
  }

  const place = (animate: boolean) => {
    const current = strip.querySelector<HTMLElement>(
      ':scope > :is([aria-selected="true"], [aria-pressed="true"])'
    );

    if (current === null) {
      return;
    }

    indicator.style.transitionDuration = animate ? "" : "0s";
    indicator.style.width = `${current.offsetWidth}px`;
    indicator.style.height = `${current.offsetHeight}px`;
    indicator.style.transform = `translate(${current.offsetLeft}px, ${current.offsetTop}px)`;
  };

  new ResizeObserver(() => {
    place(false);
  }).observe(strip);
  strip.dataset.indicatorReady = "";

  return place;
};
