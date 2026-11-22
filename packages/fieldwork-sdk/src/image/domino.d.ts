// domino ships a declaration for the module name "domino", not the
// "@mixmark-io/domino" it is published as; this names the one function used.

declare module "@mixmark-io/domino" {
  /** Parses HTML into a document, as a browser's parser does with scripting off. */
  export function createDocument(
    html?: string,
    force?: boolean
    // oxlint-disable-next-line typescript/consistent-type-imports -- an ambient module cannot import by relative path
  ): import("./collect.js").CollectDocument;
}
