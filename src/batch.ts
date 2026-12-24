export interface BatchOptions<Entry> {
  /** Entries per push. */
  batchSize: number;
  /** Longest time an entry waits before it is sent. */
  intervalMs: number;
  /** Entries kept in memory while the target is unreachable. Above it the oldest are dropped. */
  maxQueue: number;
  /** Sends one batch. False when it is worth sending again. */
  push(batch: Entry[]): Promise<boolean>;
  report(message: string): void;
}

const MAX_BACKOFF_MS = 30_000;

/** The queue behind the Loki and OTLP streams: batches, retries with backoff, and never keeps the process alive. */
export function createBatcher<Entry>({ batchSize, intervalMs, maxQueue, push, report }: BatchOptions<Entry>) {
  let queue: Entry[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sending: Promise<void> | undefined;
  let failures = 0;
  let dropped = 0;

  function trim() {
    const extra = queue.length - maxQueue;
    if (extra <= 0) return;
    queue = queue.slice(extra);
    dropped += extra; // reported once per push, not once per entry
  }

  function schedule() {
    if (timer || sending) return;
    timer = setTimeout(() => {
      timer = undefined;
      void drain();
    }, Math.min(intervalMs * 2 ** failures, MAX_BACKOFF_MS));
    (timer as { unref?: () => void }).unref?.(); // never keep the process alive for logs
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
    add(entry: Entry) {
      queue.push(entry);
      trim();
      if (queue.length >= batchSize && failures === 0) void drain();
      else schedule();
    },
    flush: drain,
  };
}

/** POSTs a JSON body. False when it is worth sending again: a network error, a timeout, 429 or 5xx. */
export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: string,
  { timeoutMs, count, report }: { timeoutMs: number; count: number; report: (message: string) => void },
): Promise<boolean> {
  try {
    const response = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(timeoutMs) });
    const detail = (await response.text()).slice(0, 300);
    if (response.ok) return true;
    const retry = response.status === 429 || response.status >= 500;
    report(`push failed with ${response.status}, ${retry ? "will retry" : `dropped ${count} log line(s)`}: ${detail}`);
    return !retry;
  } catch (error) {
    report(`push failed, will retry: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

/** Calls `onError` without letting it throw into the logger. */
export const reporter = (onError: (error: Error) => void) => (message: string) => {
  try {
    onError(new Error(message));
  } catch {
    // Logging must never break the app.
  }
};

const LEVEL_AT_LINE_START = /^\{"level":"(trace|debug|info|warn|error|fatal)"/;

const LEVELS = new Set<unknown>(["trace", "debug", "info", "warn", "error", "fatal"]);

/** The level of a line of the logger, or undefined when it has none of the six level names. */
export function readLineLevel(line: string): string | undefined {
  const atStart = LEVEL_AT_LINE_START.exec(line)?.[1];
  if (atStart) return atStart;
  try {
    // Redaction writes the line again, and JavaScript puts integer-like keys before `level`.
    const { level } = JSON.parse(line) as { level?: unknown };
    return LEVELS.has(level) ? (level as string) : undefined;
  } catch {
    return undefined; // not JSON
  }
}
