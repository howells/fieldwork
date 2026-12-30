/// <reference lib="dom" />

// Re-renders a code sample in place, in the markup components/home/code.astro
// draws on the server, for samples that change as the reader works them.
// Lines that were not in the previous sample are marked so they can flash.

import { tokenizeLine } from "./code";

const line = (text: string, fresh: boolean) => {
  const tokens = tokenizeLine(text);
  const [first] = tokens;

  const lead =
    first?.kind === "plain" ? (/^ +/u.exec(first.text)?.[0].length ?? 0) : 0;

  const outer = document.createElement("span");
  outer.className = fresh ? "flex code-line-fresh" : "flex";
  const body = document.createElement("span");
  body.className = "min-w-0 flex-1";
  const wrap = document.createElement("span");
  wrap.className = "code-wrap-line block";

  if (lead > 0) {
    wrap.style.setProperty("--indent", `${lead}ch`);
  }

  const content = document.createElement("span");

  if (tokens.length === 0) {
    content.textContent = " ";
  }

  for (const [index, token] of tokens.entries()) {
    const span = document.createElement("span");
    span.className = `tok-${token.kind}`;
    span.textContent =
      index === 0 && lead > 0 ? token.text.slice(lead) : token.text;
    content.append(span);
  }

  wrap.append(content);
  body.append(wrap);
  outer.append(body);

  return outer;
};

/** Replaces the lines of `code`, marking each line the previous sample lacked. */
export const renderCode = (
  code: HTMLElement,
  sample: string,
  previous: string
) => {
  const before = new Set(previous.split("\n"));
  code.replaceChildren(
    ...sample
      .split("\n")
      .map((text) => line(text, text.trim() !== "" && !before.has(text)))
  );
};
