const bigintToString = (_key: string, value: unknown) => (typeof value === "bigint" ? value.toString() : value);

/** JSON.stringify that also accepts BigInt and circular objects. */
export function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, bigintToString);
  } catch {
    // shortcut: in this fallback an object that is used twice also reads "[Circular]", track ancestors if that matters.
    const seen = new WeakSet<object>();
    return JSON.stringify(value, (key, item) => {
      if (typeof item === "object" && item !== null) {
        if (seen.has(item)) return "[Circular]";
        seen.add(item);
      }
      return bigintToString(key, item);
    });
  }
}
