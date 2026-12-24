export interface RateLimiter {
  /** True when the key may proceed; counts the call. */
  allow(key: string): boolean;
}

/**
 * Fixed-window limiter in memory. On the server it is per instance (each pod counts on its own),
 * which is enough to stop one browser from flooding the log. The browser uses it too, before sending.
 */
export function createRateLimiter({
  limit,
  windowMs,
  maxKeys = 10_000,
  now = Date.now,
}: {
  limit: number;
  windowMs: number;
  maxKeys?: number;
  now?: () => number;
}): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();

  return {
    allow(key) {
      const time = now();
      if (windows.size >= maxKeys) {
        for (const [k, w] of windows) if (time - w.start >= windowMs) windows.delete(k);
        if (windows.size >= maxKeys) windows.clear(); // under attack: forget, never grow
      }
      const current = windows.get(key);
      if (!current || time - current.start >= windowMs) {
        windows.set(key, { start: time, count: 1 });
        return limit > 0;
      }
      current.count += 1;
      return current.count <= limit;
    },
  };
}
