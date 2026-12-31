// HTML rendered by a browser. No further requests are made.
import { createDocument } from "@mixmark-io/domino";
import type { DominoElement } from "@mixmark-io/domino";
import TurndownService from "turndown";

import { FieldworkError } from "./errors.js";
import type { Meta } from "./types.js";

const OMIT = ["title", "script", "style", "noscript", "template", "iframe"];
const LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);

/** Resolve a link or image before Markdown loses the page's base URL. */
const resolveLink = (node: DominoElement, base: string) => {
  const attribute = node.nodeName === "A" ? "href" : "src";
  const value = node.getAttribute(attribute)?.trim();

  if (value === undefined || value === "" || value.startsWith("#")) {
    return;
  }

  const target = URL.parse(value, base);

  if (target !== null && LINK_PROTOCOLS.has(target.protocol)) {
    node.setAttribute(attribute, target.href);
  } else {
    node.removeAttribute(attribute);
  }
};

/** Keep a single main landmark when the page declares one. Never guess between sections. */
const mainContentOf = (html: string, url: string) => {
  const document = createDocument(html);

  // A script in an otherwise empty main element is not page text.
  const omitted = document.querySelectorAll(OMIT.join(","));

  for (let index = omitted.length - 1; index >= 0; index -= 1) {
    omitted[index]?.remove();
  }

  const mains = document.querySelectorAll('main, [role="main"]');
  const main = mains.length === 1 ? mains[0] : undefined;

  const root =
    main?.closest("[hidden]") === null && (main.textContent ?? "").trim() !== ""
      ? main
      : document.body;

  if (root === null) {
    return "";
  }

  const href = document.querySelector("base[href]")?.getAttribute("href");
  const base = URL.parse(href ?? "", url)?.href ?? url;

  const links = root.querySelectorAll("a[href], img[src]");

  for (let index = links.length - 1; index >= 0; index -= 1) {
    const node = links[index];

    if (node !== undefined) {
      resolveLink(node, base);
    }
  }

  return root;
};

/** Keep cells on their row. Turndown otherwise turns each one into a paragraph. */
const tables = (service: TurndownService) => {
  service.addRule("cell", {
    filter: ["th", "td"],
    replacement: (text) =>
      ` ${text.trim().replaceAll(/\n+/gu, " ").replaceAll("|", "\\|")} |`,
  });
  service.addRule("row", {
    filter: "tr",
    replacement: (text, row: DominoElement) => {
      const heading =
        row.previousElementSibling === null &&
        row.querySelector("td") === undefined;

      const rule = heading ? `\n|${" --- |".repeat(row.children.length)}` : "";

      return `\n|${text}${rule}\n`;
    },
  });
  service.addRule("section", {
    filter: ["thead", "tbody", "tfoot"],
    replacement: (text) => text,
  });
};

interface RenderedPage {
  provider: string;
  url: string;
  meta?: Meta;
  mainContent?: boolean;
}

/** Keep article headers and asides but drop site navigation and non-page content. */
export const renderedMarkdown = (
  html: string,
  { mainContent, meta, provider, url }: RenderedPage
): string => {
  const service = new TurndownService({
    bulletListMarker: "-",
    codeBlockStyle: "fenced",
    headingStyle: "atx",
  });

  service.remove(
    (node: DominoElement) =>
      ["NAV", "HEADER", "FOOTER", "ASIDE"].includes(node.nodeName) &&
      node.closest('main, article, [role="main"]') === null
  );

  try {
    if (mainContent === true) {
      service.use(tables);

      return service.turndown(mainContentOf(html, url)).trim();
    }

    service.remove(OMIT);

    return service.turndown(html).trim();
  } catch (error) {
    // Turndown recurses through the tree, so a deeply nested page overflows the stack.
    if (!(error instanceof RangeError)) {
      throw error;
    }

    throw new FieldworkError(
      "ProviderError",
      `${provider} rendered ${url} but its HTML is nested too deeply to convert to Markdown; read it with format: "raw"`,
      { cause: error, meta, provider }
    );
  }
};
