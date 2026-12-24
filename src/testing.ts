import { pino } from "pino";
import { getLoggerConfig, getLoggerOptions, swapLoggerInstance } from "./global.ts";
import { type Logger, omitKeys } from "./logger.ts";
import { createLineRedactor } from "./redact.ts";
import { safeStringify } from "./stringify.ts";
import type { LogLevel } from "./types.ts";

/** One line as it would be written: `level` as a name, redacted, with the context fields. */
export type CapturedLine = { level: LogLevel; msg?: string; [field: string]: unknown };

export interface CapturedLogs {
  /** The lines written since `captureLogs`, oldest first. */
  lines: CapturedLine[];
  /** Puts the logger that was in place back. */
  restore(): void;
}

/**
 * For your tests: the shared `logger` writes to `lines` instead of stdout, the console or the route.
 * It keeps the service, redaction and `context` of the current configuration. A child logger made before
 * the call keeps writing where it did, so make children inside the code under test.
 */
export function captureLogs({ level = "trace" }: { level?: LogLevel } = {}): CapturedLogs {
  const config = getLoggerConfig();
  const { context } = getLoggerOptions();
  const redact = createLineRedactor(config.redactKeys);
  const lines: CapturedLine[] = [];
  const readContext = () => {
    try {
      // A copy: pino writes the line's fields into what mixin returns, such as a request's store.
      return { ...context?.() };
    } catch {
      return {};
    }
  };
  // Node.js build: JSON written to this stream. Browser build (browser test runners): `browser.write`.
  const keep = (line: string) => void lines.push(JSON.parse(redact(line)) as CapturedLine);
  const instance = pino(
    {
      level,
      base: { service: config.service },
      formatters: { level: (label) => ({ level: label }) },
      mixin: (_fields: object, _level: number, child: Logger) => omitKeys(readContext(), child.bindings()),
      browser: {
        asObject: true,
        serialize: true,
        write: (entry) => {
          const { level: value, ...fields } = entry as Record<string, unknown>;
          keep(safeStringify({ level: pino.levels.labels[Number(value)], service: config.service, ...readContext(), ...fields }));
        },
      },
    },
    { write: keep },
  );
  const previous = swapLoggerInstance(instance);
  return { lines, restore: () => void swapLoggerInstance(previous) };
}
