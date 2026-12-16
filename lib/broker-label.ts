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

/**
 * Words for the account a student gives to be verified: "XM client ID" for an
 * XM academy, "{broker} account number" for another single broker, and a
 * plain "trading account number" otherwise.
 */
export function brokerAccountNoun(names: ReadonlyArray<string | null | undefined>): string {
  const label = brokerLabel(names);
  if (!label || label === "your broker") return "trading account number";
  if (/xm/i.test(label)) return "XM client ID";
  return `${label} account number`;
}

/** Short field label for that account: "XM ID", "{broker} account" or "Trading account". */
export function brokerAccountShortLabel(names: ReadonlyArray<string | null | undefined>): string {
  const label = brokerLabel(names);
  if (!label || label === "your broker") return "Trading account";
  if (/xm/i.test(label)) return "XM ID";
  return `${label} account`;
}
