import type { ClientLogLimits } from "./types.ts";

/** Fields the server sets itself: a browser may not write them. */
const RESERVED_KEYS = new Set(["level", "time", "pid", "hostname", "service", "env", "name", "v", "msg", "source"]);

function clean(key: string, value: unknown, depth: number, limits: ClientLogLimits): unknown {
  if (typeof value === "string") return value.slice(0, key === "stack" ? limits.maxStackLength : limits.maxStringLength);
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean" || value === null) return value;
  if (depth >= limits.maxDepth) return undefined;

  if (Array.isArray(value)) return value.slice(0, limits.maxArrayItems).map((item) => clean("", item, depth + 1, limits));

  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [childKey, item] of Object.entries(value).slice(0, limits.maxKeys)) {
      if (childKey === "__proto__") continue;
      const cleaned = clean(childKey, item, depth + 1, limits);
      if (cleaned !== undefined) out[childKey] = cleaned;
    }
    return out;
  }
  return undefined; // functions, symbols, undefined, bigint
}

export interface SanitizedClientLog {
  level: unknown;
  msg: string;
  fields: Record<string, unknown>;
}

/** Bounded copy of a browser log body: capped sizes, no reserved server fields, plain JSON values only. */
export function sanitizeClientLog(body: unknown, limits: ClientLogLimits): SanitizedClientLog | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { level, msg, ...rest } = body as Record<string, unknown>;

  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rest).slice(0, limits.maxKeys)) {
    if (RESERVED_KEYS.has(key) || key === "__proto__") continue;
    const cleaned = clean(key, value, 1, limits);
    if (cleaned !== undefined) fields[key] = cleaned;
  }
  return {
    level,
    msg: typeof msg === "string" ? msg.slice(0, limits.maxMsgLength) : "client log",
    fields,
  };
}
