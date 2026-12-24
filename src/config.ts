import type { LoggerConfig, LoggerConfigInput } from "./types.ts";

export const DEFAULT_LOGGER_CONFIG: LoggerConfig = {
  service: "app",
  level: "error",
  basePath: "",
  redactKeys: [],
  clientLogs: {
    path: "/api/client-logs",
    limits: {
      maxBodyBytes: 8 * 1024,
      maxStringLength: 500,
      maxStackLength: 4000,
      maxMsgLength: 200,
      maxKeys: 30,
      maxArrayItems: 20,
      maxDepth: 4,
    },
    rateLimit: { limit: 60, windowMs: 60_000 },
    captureErrors: false,
    allowedOrigins: "*",
    offlineQueue: 20,
    sampleRates: {},
    breadcrumbs: 0,
    dedupe: false,
  },
};

const omitUndefined = <Values extends object>(values: Values = {} as Values) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as Partial<Values>;

/** Fills in the defaults. Call it once in the app and share the result. Nested objects merge key by key. */
export function defineLoggerConfig(input: LoggerConfigInput = {}): LoggerConfig {
  const d = DEFAULT_LOGGER_CONFIG;
  return {
    service: input.service ?? d.service,
    level: input.level ?? d.level,
    basePath: (input.basePath ?? d.basePath).replace(/\/$/, ""),
    redactKeys: input.redactKeys ?? d.redactKeys,
    clientLogs: {
      path: input.clientLogs?.path ?? d.clientLogs.path,
      limits: { ...d.clientLogs.limits, ...omitUndefined(input.clientLogs?.limits) },
      rateLimit: { ...d.clientLogs.rateLimit, ...omitUndefined(input.clientLogs?.rateLimit) },
      captureErrors: input.clientLogs?.captureErrors ?? d.clientLogs.captureErrors,
      allowedOrigins: input.clientLogs?.allowedOrigins ?? d.clientLogs.allowedOrigins,
      offlineQueue: input.clientLogs?.offlineQueue ?? d.clientLogs.offlineQueue,
      sampleRates: { ...d.clientLogs.sampleRates, ...input.clientLogs?.sampleRates },
      breadcrumbs: input.clientLogs?.breadcrumbs ?? d.clientLogs.breadcrumbs,
      dedupe: input.clientLogs?.dedupe ?? d.clientLogs.dedupe,
    },
  };
}
