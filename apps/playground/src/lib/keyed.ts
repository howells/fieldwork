/** Repeated snippets, citations and variants have no IDs. Count only identical siblings. */
export const keyed = <T>(
  items: readonly T[],
  identify: (item: T) => string
) => {
  const occurrences = new Map<string, number>();

  return items.map((item) => {
    const name = identify(item);
    const copy = occurrences.get(name) ?? 0;
    occurrences.set(name, copy + 1);

    return { item, key: `${copy}:${name}` };
  });
};
