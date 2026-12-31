// domino ships a declaration for the module name "domino", not the
// "@mixmark-io/domino" it is published as; this names the one function used,
// and the parts of its document used by image collection and Markdown.

declare module "@mixmark-io/domino" {
  /** A parsed element. */
  interface DominoElement {
    readonly nodeName: string;
    readonly parentNode: DominoElement | null;
    readonly textContent: string | null;
    readonly children: ArrayLike<DominoElement>;
    readonly previousElementSibling: DominoElement | null;
    closest: (selectors: string) => DominoElement | null;
    querySelector: (selectors: string) => DominoElement | undefined;
    innerHTML: string;
    getAttribute: (name: string) => string | null;
    remove: () => void;
    removeAttribute: (name: string) => void;
    setAttribute: (name: string, value: string) => void;
    querySelectorAll: (selectors: string) => ArrayLike<DominoElement>;
  }

  /** A parsed document. */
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
