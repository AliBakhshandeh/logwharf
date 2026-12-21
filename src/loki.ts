import { createBatcher, postJson, reporter } from "./batch.ts";
import type { LogStream } from "./types.ts";

export interface LokiOptions {
  /** Base URL, for example `http://loki:3100`. */
  url: string;
  /** Fixed labels such as `{ service, env }`. Keep them few: ids and urls belong in the line. `level` is added for you. */
  labels: Record<string, string>;
  /** Grafana Cloud: the instance id as `username` and an access policy token as `password`. Server only. */
  auth?: { username: string; password: string };
  /** `X-Scope-OrgID` of a multi-tenant Loki. */
  tenantId?: string;
  /** Lines per request. */
  batchSize?: number;
  /** Longest time a line waits before it is sent. */
  intervalMs?: number;
  /** Lines kept in memory while Loki is unreachable. Above it the oldest are dropped. */
  maxQueue?: number;
  timeoutMs?: number;
  /** Called when a push fails or lines are dropped. Do not log through the same logger here. Default: `console.error`. */
  onError?: (error: Error) => void;
}

export interface LokiStream extends LogStream {
  /** Sends what is waiting. Call it before the process exits. */
  flush(): Promise<void>;
}

type Entry = { level: string; timestamp: string; line: string };

/** Batches log lines and pushes them to the Loki HTTP API. It never throws into the caller. */
export function createLokiStream({
  url,
  labels,
  auth,
  tenantId,
  batchSize = 500,
  intervalMs = 2_000,
  maxQueue = 10_000,
  timeoutMs = 10_000,
  onError = (error) => console.error("[loki]", error.message),
}: LokiOptions): LokiStream {
  const endpoint = `${url.replace(/\/$/, "")}/loki/api/v1/push`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (auth) headers.Authorization = `Basic ${Buffer.from(`${auth.username}:${auth.password}`).toString("base64")}`;
  if (tenantId) headers["X-Scope-OrgID"] = tenantId;
  const report = reporter(onError);
  let sequence = 0;

  const batcher = createBatcher<Entry>({
    batchSize,
    intervalMs,
    maxQueue,
    report,
    push(batch) {
      const streams = new Map<string, [string, string][]>();
      for (const { level, timestamp, line } of batch) {
        const values = streams.get(level) ?? [];
        values.push([timestamp, line]);
        streams.set(level, values);
      }
      const body = JSON.stringify({
        streams: [...streams].map(([level, values]) => ({ stream: { ...labels, level }, values })),
      });
      return postJson(endpoint, headers, body, { timeoutMs, count: batch.length, report });
    },
  });

  return {
    write(raw) {
      const line = raw.trimEnd();
      let level = "unknown";
      let time = Date.now();
      try {
        const parsed = JSON.parse(line) as { level?: unknown; time?: unknown };
        if (typeof parsed.level === "string") level = parsed.level;
        if (typeof parsed.time === "number") time = parsed.time;
      } catch {
        // Not JSON: keep the line as it is.
      }
      // Loki takes nanoseconds and drops equal lines with an equal time, so a counter fills the digits below the millisecond.
      sequence = (sequence + 1) % 1_000_000;
      batcher.add({ level, timestamp: `${time}${String(sequence).padStart(6, "0")}`, line });
    },
    flush: batcher.flush,
  };
}
