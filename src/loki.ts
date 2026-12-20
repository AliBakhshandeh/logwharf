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

const MAX_BACKOFF_MS = 30_000;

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

  let queue: Entry[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sending: Promise<void> | undefined;
  let failures = 0;
  let sequence = 0;
  let dropped = 0;

  const report = (message: string) => {
    try {
      onError(new Error(message));
    } catch {
      // Logging must never break the app.
    }
  };

  function trim() {
    const extra = queue.length - maxQueue;
    if (extra <= 0) return;
    queue = queue.slice(extra);
    dropped += extra; // reported once per push, not once per line
  }

  function schedule() {
    if (timer || sending) return;
    timer = setTimeout(() => {
      timer = undefined;
      void drain();
    }, Math.min(intervalMs * 2 ** failures, MAX_BACKOFF_MS));
    (timer as { unref?: () => void }).unref?.(); // never keep the process alive for logs
  }

  /** False when the batch is worth sending again. */
  async function push(batch: Entry[]): Promise<boolean> {
    const streams = new Map<string, [string, string][]>();
    for (const { level, timestamp, line } of batch) {
      const values = streams.get(level) ?? [];
      values.push([timestamp, line]);
      streams.set(level, values);
    }
    const body = JSON.stringify({
      streams: [...streams].map(([level, values]) => ({ stream: { ...labels, level }, values })),
    });

    try {
      const response = await fetch(endpoint, { method: "POST", headers, body, signal: AbortSignal.timeout(timeoutMs) });
      const detail = (await response.text()).slice(0, 300);
      if (response.ok) return true;
      const retry = response.status === 429 || response.status >= 500;
      report(`push failed with ${response.status}, ${retry ? "will retry" : `dropped ${batch.length} log line(s)`}: ${detail}`);
      return !retry;
    } catch (error) {
      report(`push failed, will retry: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  async function sendAll() {
    if (dropped) {
      report(`queue is full, dropped ${dropped} log line(s)`);
      dropped = 0;
    }
    while (queue.length) {
      const batch = queue.splice(0, batchSize);
      if (await push(batch)) {
        failures = 0;
        continue;
      }
      failures += 1;
      queue = [...batch, ...queue];
      trim();
      return;
    }
  }

  function drain(): Promise<void> {
    clearTimeout(timer);
    timer = undefined;
    sending ??= sendAll().finally(() => {
      sending = undefined;
      if (queue.length) schedule();
    });
    return sending;
  }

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
      queue.push({ level, timestamp: `${time}${String(sequence).padStart(6, "0")}`, line });
      trim();

      if (queue.length >= batchSize && failures === 0) void drain();
      else schedule();
    },
    flush: drain,
  };
}
