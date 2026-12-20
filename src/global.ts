import { defineLoggerConfig } from "./config.ts";
import { createLogger, type CreateLoggerOptions, type Logger } from "./logger.ts";
import type { LoggerConfig, LoggerConfigInput } from "./types.ts";

type State = { config: LoggerConfig; options: CreateLoggerOptions; instance?: Logger };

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
  return current.config;
}

/** The configuration of the shared `logger`: the defaults until `configureLogger` is called. */
export function getLoggerConfig(): LoggerConfig {
  return state().config;
}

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
