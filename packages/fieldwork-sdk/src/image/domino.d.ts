// domino ships a declaration for the module name "domino", not the
// "@mixmark-io/domino" it is published as; this names the one function used,
// and the parts of its document the collector reads (see `CollectDocument`).

declare module "@mixmark-io/domino" {
  /** A parsed element: the parts the collector reads. */
  interface DominoElement {
    readonly nodeName: string;
    readonly parentNode: DominoElement | null;
    readonly textContent: string | null;
    innerHTML: string;
    getAttribute: (name: string) => string | null;
    querySelectorAll: (selectors: string) => ArrayLike<DominoElement>;
  }

  /** A parsed document: the parts the collector reads. */
  interface DominoDocument {
    readonly body: DominoElement | null;
    readonly implementation: {
      createHTMLDocument: (title: string) => DominoDocument;
    };
    /** The first match, or undefined (not null, as in a browser) when none matches. */
    querySelector: (selectors: string) => DominoElement | undefined;
    querySelectorAll: (selectors: string) => ArrayLike<DominoElement>;
  }

  /** Parses HTML into a document, as a browser's parser does with scripting off. */
  export function createDocument(
    html?: string,
    force?: boolean
  ): DominoDocument;
}
