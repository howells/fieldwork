// The router sample on the home page, written from the routes the reader
// has wired. It is the code the SDK accepts: router() rejects two instances
// of one provider, so a provider serving several routes is built once and
// shared. The last two lines ask the finished instance about one capability.

/** Capability name to the adapter name that serves it, in display order. */
export type Routes = ReadonlyMap<string, string>;

/** The routes the section opens with. */
export const INITIAL_ROUTES: [string, string][] = [
  ["search", "parallel"],
  ["read", "firecrawl"],
  ["product", "firecrawl"],
  ["research", "exa"],
];

/** The capability the closing lines ask about before the reader picks one. */
export const INITIAL_FOCUS = "crawl";

const pad = (text: string, width: number) =>
  text + " ".repeat(Math.max(1, width - text.length));

export const routerCode = (routes: Routes, focus: string): string => {
  const uses = new Map<string, number>();

  for (const name of routes.values()) {
    uses.set(name, (uses.get(name) ?? 0) + 1);
  }

  const shared = [...uses].flatMap(([name, count]) =>
    count > 1 ? [name] : []
  );

  const lines: string[] = [];

  if (shared.length > 0) {
    lines.push("// one instance per provider");

    for (const name of shared) {
      lines.push(`const ${name}Adapter = ${name}();`);
    }

    lines.push("");
  }

  lines.push("const web = fieldwork({");

  if (routes.size === 0) {
    lines.push("  adapter: router({}),");
  } else {
    lines.push("  adapter: router({");

    for (const [capability, name] of routes) {
      lines.push(
        `    ${capability}: ${shared.includes(name) ? `${name}Adapter` : `${name}()`},`
      );
    }

    lines.push("  }),");
  }

  lines.push("});", "");
  const provider = routes.get(focus);
  const supports = `web.supports("${focus}");`;
  const providerFor = `web.providerFor("${focus}");`;
  const width = Math.max(supports.length, providerFor.length) + 2;
  lines.push(
    `${pad(supports, width)}// ${provider === undefined ? "false" : "true"}`,
    `${pad(providerFor, width)}// ${provider === undefined ? "undefined" : `"${provider}"`}`
  );

  return lines.join("\n");
};
