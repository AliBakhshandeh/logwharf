import { pino, type Logger } from "pino";
import { createBrowserWriter } from "./browser.ts";
import { createLineRedactor } from "./redact.ts";
import { safeStringify } from "./stringify.ts";
import type { LoggerConfig, LogStream } from "./types.ts";

export type { Logger };

export const omitKeys = (fields: object, taken: object) => Object.fromEntries(Object.entries(fields).filter(([key]) => !(key in taken)));

const isolateStream = (stream: LogStream & { flushSync?: () => void }) => ({
  write(line: string) {
    try {
      stream.write(line);
    } catch {}
  },
  flushSync: () => stream.flushSync?.(),
});

export interface CreateLoggerOptions {
  /** Server only: extra places every line goes to, next to stdout. */
  streams?: LogStream[];
  /**
   * Server only: `false` keeps the lines out of stdout and writes them to `streams` alone. Without a stream they still
   * go to stdout, so that no line is lost. Default: `true`.
   */
  stdout?: boolean;
  /**
   * Fields added to every line, read when the line is written. Server and edge: a request id kept in
   * `AsyncLocalStorage`, or the OpenTelemetry trace id. Browser: the release, the user id or the current route.
   * Fields of the log call and of a child logger win over these. If it throws, the line is written without them.
   */
  context?: () => object | undefined;
}

/**
 * The one logger of an app: create it once and share it.
 * Server: JSON lines on stdout (unless `stdout` is `false`) and on every `streams` entry.
 * Browser: console, and a copy of each line to `config.clientLogs.path` (a route or a full URL).
 */
export function createLogger(config: LoggerConfig, { streams = [], stdout = true, context }: CreateLoggerOptions = {}): Logger {
  const { level, service } = config;
  const redact = createLineRedactor(config.redactKeys);
  const isolatedStreams = streams.map(isolateStream);
  const useStdout = stdout || streams.length === 0;
  const readContext = () => {
    try {
      return context?.() ?? {};
    } catch {
      return {}; // Logging must never break the app.
    }
  };

  if (typeof window !== "undefined") {
    // Breadcrumbs need the lines below `level` too: the writer keeps them and does not print or send them.
    const lowest = config.clientLogs.breadcrumbs > 0 ? "trace" : level;
    return pino({ level: lowest, browser: { asObject: true, serialize: true, write: createBrowserWriter(config, redact, readContext) } });
  }

  // Edge runtimes get pino's browser build: no `destination`, no `base`, and levels as numbers.
  if (typeof pino.destination !== "function") {
    const write = (entry: object) => {
      try {
        const { level: value, time, ...fields } = entry as Record<string, unknown>;
        const line = redact(safeStringify({ level: pino.levels.labels[Number(value)], time, service, ...readContext(), ...fields }));
        if (useStdout) console.log(line);
        for (const stream of isolatedStreams) stream.write(line);
      } catch {
        // Logging must never break the app.
      }
    };
    return pino({ level, browser: { asObject: true, serialize: true, write } });
  }

  // Synchronous: with pino's default, a `fatal` line or an exit overtakes lines that are still being written.
  const stdoutStreams = useStdout ? [pino.destination({ dest: 1, sync: true })] : [];
  return pino(
    {
      level,
      base: { service },
      formatters: { level: (label) => ({ level: label }) },
      hooks: {
        streamWrite: redact,
        logMethod(logArguments, writeLog) {
          try {
            writeLog.apply(this, logArguments);
          } catch {}
        },
      },
      // A key that a child logger also sets would appear twice in the line: the child's binding wins.
      ...(context ? { mixin: (_fields: object, _level: number, child: Logger) => omitKeys(readContext(), child.bindings()) } : {}),
    },
    // The logger already filters by level, so the streams take everything.
    streams.length ? pino.multistream([...stdoutStreams, ...isolatedStreams].map((stream) => ({ stream, level: "trace" }))) : stdoutStreams[0],
  );
}
