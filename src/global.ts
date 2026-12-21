import { defineLoggerConfig } from "./config.ts";
import { errorToLogContext } from "./fields.ts";
import { createLogger, type CreateLoggerOptions, type Logger } from "./logger.ts";
import type { LoggerConfig, LoggerConfigInput } from "./types.ts";

type State = { config: LoggerConfig; options: CreateLoggerOptions; instance?: Logger; capturing?: boolean };

// On globalThis, not in this module: a bundler may load this package more than once (Next.js does,
// once per server layer), and every copy must see the same configuration.
const STATE = Symbol.for("logwharf.state");

function state(): State {
  const holder = globalThis as typeof globalThis & { [STATE]?: State };
  holder[STATE] ??= { config: defineLoggerConfig(), options: {} };
  return holder[STATE];
}

/**
 * Sets the configuration of the shared `logger`. Call it once per runtime, before the first log:
 * on the server at startup (Next.js: `instrumentation.ts`), in the browser through `LogwharfProvider`
 * or at the top of the entry file. Returns the resolved configuration.
 */
export function configureLogger(input: LoggerConfigInput = {}, options: CreateLoggerOptions = {}): LoggerConfig {
  const current = state();
  current.config = defineLoggerConfig(input);
  current.options = options;
  current.instance = undefined;
  if (current.config.clientLogs.captureErrors) captureBrowserErrors(current);
  return current.config;
}

/**
 * Listens once per page. Each event reads the current config, so a later `configureLogger` with
 * `captureErrors: false` stops the capture. The browser rate limit bounds an error loop.
 */
function captureBrowserErrors(current: State) {
  if (current.capturing || typeof window === "undefined" || typeof window.addEventListener !== "function") return;
  current.capturing = true;

  window.addEventListener("error", (event: ErrorEvent) => {
    if (!state().config.clientLogs.captureErrors) return;
    const location = event.filename ? { file: event.filename, line: event.lineno, column: event.colno } : undefined;
    logger.error({ uncaught: "error", error: errorToLogContext(event.error ?? event.message), location }, "Uncaught error");
  });
  window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
    if (!state().config.clientLogs.captureErrors) return;
    logger.error({ uncaught: "promise", error: errorToLogContext(event.reason) }, "Unhandled promise rejection");
  });
}

/** The configuration of the shared `logger`: the defaults until `configureLogger` is called. */
export function getLoggerConfig(): LoggerConfig {
  return state().config;
}

/** Puts `instance` in place of the shared logger until the next `configureLogger`, and returns the one it replaced. For `logwharf/testing`. */
export function swapLoggerInstance(instance: Logger | undefined): Logger | undefined {
  const current = state();
  const previous = current.instance;
  current.instance = instance;
  return previous;
}

/** The options of the last `configureLogger` call. */
export const getLoggerOptions = (): CreateLoggerOptions => state().options;

function getInstance(): Logger {
  const current = state();
  current.instance ??= createLogger(current.config, current.options);
  return current.instance;
}

/**
 * The shared logger. Import it anywhere; it follows the last `configureLogger` call.
 * A child made with `logger.child()` keeps the configuration of the moment it was made.
 */
export const logger: Logger = new Proxy({} as Logger, {
  get(_target, key) {
    const instance = getInstance();
    const value = Reflect.get(instance, key, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
  set: (_target, key, value) => Reflect.set(getInstance(), key, value),
  has: (_target, key) => Reflect.has(getInstance(), key),
});
