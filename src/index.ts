/** Safe to import from browser code. */
export { createLogger, type CreateLoggerOptions, type Logger } from "./logger.ts";
export { DEFAULT_LOGGER_CONFIG, defineLoggerConfig } from "./config.ts";
export { configureLogger, getLoggerConfig, logger } from "./global.ts";
export { detectLogDevice, getClientLogContext } from "./browser.ts";
export {
  errorToLogContext,
  getApiClientErrorLogLevel,
  getClientRequestLogContext,
  getEventLogContext,
  getHttpLogContext,
  getRequestLogContext,
  getUrlLogContext,
} from "./fields.ts";
export type * from "./types.ts";
