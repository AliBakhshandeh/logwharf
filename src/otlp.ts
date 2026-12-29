import { createBatcher, postJson, readLineLevel, reporter } from "./batch.ts";
import type { LogStream } from "./types.ts";

export interface OtlpOptions {
  /** The OTLP/HTTP endpoint, such as `http://otel-collector:4318`. `/v1/logs` is added unless the URL ends with it. */
  url: string;
  /** Such as `{ Authorization: "Bearer …" }` for a hosted backend. Server only. */
  headers?: Record<string, string>;
  /** Resource attributes of every line, such as `{ "service.name": "shop", "deployment.environment": "production" }`. */
  resource: Record<string, string>;
  /**
   * Writes nested objects as dotted keys (`error.message`) and arrays as JSON text, for a backend that filters only on
   * plain attributes. Default: `false`, nested values stay nested.
   */
  flattenAttributes?: boolean;
  /** Lines per request. */
  batchSize?: number;
  /** Longest time a line waits before it is sent. */
  intervalMs?: number;
  /** Lines kept in memory while the endpoint is unreachable. Above it the oldest are dropped. */
  maxQueue?: number;
  timeoutMs?: number;
  /** Called when a push fails or lines are dropped. Do not log through the same logger here. Default: `console.error`. */
  onError?: (error: Error) => void;
}

export interface OtlpStream extends LogStream {
  /** Sends what is waiting. Call it before the process exits. */
  flush(): Promise<void>;
}

type AnyValue =
  | { stringValue: string }
  | { boolValue: boolean }
  | { intValue: string }
  | { doubleValue: number }
  | { arrayValue: { values: AnyValue[] } }
  | { kvlistValue: { values: KeyValue[] } };
type KeyValue = { key: string; value: AnyValue };
type LogRecord = Record<string, unknown>;

// OpenTelemetry severity numbers: the first of each range.
const SEVERITY: Record<string, number> = { trace: 1, debug: 5, info: 9, warn: 13, error: 17, fatal: 21 };
const HEX_TRACE = /^[0-9a-f]{32}$/;
const HEX_SPAN = /^[0-9a-f]{16}$/;

function toAnyValue(value: unknown, depth = 0): AnyValue {
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { boolValue: value };
  // `intValue` is a 64-bit integer: a collector refuses the whole batch for one that does not fit.
  if (typeof value === "number") return Number.isSafeInteger(value) ? { intValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value) && depth < 8) return { arrayValue: { values: value.map((item) => toAnyValue(item, depth + 1)) } };
  if (value && typeof value === "object" && depth < 8) return { kvlistValue: { values: toKeyValues(value, depth + 1) } };
  return { stringValue: value === null || value === undefined ? "" : JSON.stringify(value) };
}

const toKeyValues = (fields: object, depth = 0): KeyValue[] =>
  Object.entries(fields).map(([key, value]) => ({ key, value: toAnyValue(value, depth) }));

/** `{ http: { method } }` becomes `http.method`. Arrays, empty objects and values too deep become JSON text; `null` is left out. */
function flatten(fields: object, prefix = "", depth = 0, out = new Map<string, unknown>()): Map<string, unknown> {
  for (const [key, value] of Object.entries(fields)) {
    if (value === null) continue;
    const name = prefix + key;
    if (typeof value !== "object") out.set(name, value);
    else if (Array.isArray(value) || depth >= 8 || Object.keys(value).length === 0) out.set(name, JSON.stringify(value));
    else flatten(value, `${name}.`, depth + 1, out);
  }
  return out;
}

const toFlatKeyValues = (fields: object): KeyValue[] => [...flatten(fields)].map(([key, value]) => ({ key, value: toAnyValue(value) }));

/** A JSON line of the logger as an OTLP log record. `trace_id` / `traceId` and `span_id` / `spanId` link it to its trace. */
function toLogRecord(line: string, toAttributes: (fields: object) => KeyValue[]): LogRecord {
  let fields: Record<string, unknown>;
  try {
    fields = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return { timeUnixNano: `${Date.now()}000000`, body: { stringValue: line } };
  }
  const { level: _level, time: _time, msg, ...attributes } = fields;
  const trace = String(attributes.trace_id ?? attributes.traceId ?? "").toLowerCase();
  const span = String(attributes.span_id ?? attributes.spanId ?? "").toLowerCase();
  const isTraceId = HEX_TRACE.test(trace);
  const isSpanId = HEX_SPAN.test(span);
  if (isTraceId) {
    delete attributes.trace_id;
    delete attributes.traceId;
  }
  if (isSpanId) {
    delete attributes.span_id;
    delete attributes.spanId;
  }
  const severityText = readLineLevel(line) ?? "info";
  return {
    timeUnixNano: `${Date.now()}000000`,
    severityNumber: SEVERITY[severityText] ?? 0,
    severityText,
    body: { stringValue: typeof msg === "string" ? msg : msg === undefined ? "" : JSON.stringify(msg) },
    attributes: toAttributes(attributes),
    ...(isTraceId ? { traceId: trace } : {}),
    ...(isSpanId ? { spanId: span } : {}),
  };
}

/** Batches log lines and sends them as OTLP/HTTP JSON, to an OpenTelemetry Collector or any backend that takes OTLP. */
export function createOtlpStream({
  url,
  headers = {},
  resource,
  flattenAttributes = false,
  batchSize = 500,
  intervalMs = 2_000,
  maxQueue = 10_000,
  timeoutMs = 10_000,
  onError = (error) => console.error("[otlp]", error.message),
}: OtlpOptions): OtlpStream {
  const base = url.replace(/\/$/, "");
  const endpoint = base.endsWith("/v1/logs") ? base : `${base}/v1/logs`;
  const allHeaders = { "Content-Type": "application/json", ...headers };
  const resourceAttributes = toKeyValues(resource);
  const toAttributes = flattenAttributes ? toFlatKeyValues : (fields: object) => toKeyValues(fields);
  const report = reporter(onError);

  const batcher = createBatcher<LogRecord>({
    batchSize,
    intervalMs,
    maxQueue,
    report,
    push(batch) {
      const body = JSON.stringify({
        resourceLogs: [{ resource: { attributes: resourceAttributes }, scopeLogs: [{ scope: { name: "logwharf" }, logRecords: batch }] }],
      });
      return postJson(endpoint, allHeaders, body, { timeoutMs, count: batch.length, report });
    },
  });

  return {
    write: (line) => batcher.add(toLogRecord(line.trimEnd(), toAttributes)),
    flush: batcher.flush,
  };
}
