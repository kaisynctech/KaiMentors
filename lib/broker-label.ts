/**
 * How to name an academy's verification in copy, so nothing says "XM" for an
 * academy that uses another broker (or none). One broker: its name. Several:
 * "your broker". None: null, and callers talk about being approved instead.
 */
export function brokerLabel(names: ReadonlyArray<string | null | undefined>): string | null {
  const unique = [...new Set(names.map((name) => name?.trim()).filter((name): name is string => Boolean(name)))];
  if (unique.length === 0) return null;
  return unique.length === 1 ? unique[0] : "your broker";
}
