export type LogLevel = "trace" | "debug" | "info" | "warn" | "error" | "fatal";
export type LogDeviceType = "mobile" | "desktop";

/** Limits for a log line that comes from a browser (it is untrusted input). */
export type ClientLogLimits = {
  maxBodyBytes: number;
  maxStringLength: number;
  /** For values under a `stack` key, which are useless when cut too early. */
  maxStackLength: number;
  maxMsgLength: number;
  maxKeys: number;
  maxArrayItems: number;
  maxDepth: number;
};

/** Resolved configuration (output of `defineLoggerConfig`). Browser code shares it: never put a secret here. */
export type LoggerConfig = {
  /** The `service` field of every server line. */
  service: string;
  /** Lowest level that is written. In the browser it also decides what is sent to the server. */
  level: LogLevel;
  /** Path prefix of the app ("" when it is served at the root), for example the Next.js `basePath`. */
  basePath: string;
  /** Extra keys to redact, on top of the built-in list. Case-insensitive, matched at any depth. */
  redactKeys: string[];
  clientLogs: {
    /** Where the browser sends its logs: a route of this app without `basePath`, or a full URL of another server. */
    path: string;
    limits: ClientLogLimits;
    /** Per client and server instance. The browser also stops sending above it, and counts what it held back. */
    rateLimit: { limit: number; windowMs: number };
    /** Browser: log uncaught errors and unhandled promise rejections through the shared `logger`. Off by default. */
    captureErrors: boolean;
    /** Route: sites whose pages may send logs, such as `https://shop.example.com`. `"*"`: any site. */
    allowedOrigins: "*" | string[];
    /** Browser: lines kept while the browser is offline, sent again when it is back online. `0` keeps none. */
    offlineQueue: number;
    /** Browser: share of the lines of a level that are sent, from `0` to `1`. A level not listed sends all. */
    sampleRates: Partial<Record<LogLevel, number>>;
    /**
     * Browser: how many of the last lines before an error are sent with it, as `breadcrumbs`. `0`, the default, keeps none.
     * On, lines below `level` are kept for this too, without being printed or sent.
     */
    breadcrumbs: number;
    /**
     * Browser: sends a line that repeats (same level, message and error message) once per `rateLimit.windowMs`.
     * The next one sent carries the repeats it stood for as `repeated`. Off by default.
     */
    dedupe: boolean;
  };
};

/** What the app passes to `defineLoggerConfig`. Everything is optional. */
export type LoggerConfigInput = Omit<Partial<LoggerConfig>, "clientLogs"> & {
  clientLogs?: {
    path?: string;
    limits?: Partial<ClientLogLimits>;
    rateLimit?: Partial<LoggerConfig["clientLogs"]["rateLimit"]>;
    captureErrors?: boolean;
    allowedOrigins?: "*" | string[];
    offlineQueue?: number;
    sampleRates?: Partial<Record<LogLevel, number>>;
    breadcrumbs?: number;
    dedupe?: boolean;
  };
};

/** Receives every finished, redacted JSON line on the server. `createLokiStream` returns one. */
export interface LogStream {
  write(line: string): void;
}

export type EventLogOutcome = "success" | "failure";

export type EventLogContext = {
  category: string;
  action: string;
  outcome?: EventLogOutcome;
};

export type UrlLogContext = {
  host?: string;
  pathname: string;
  search?: string;
  full?: string;
};

export type LogConnectionInfo = {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
};

export type ClientLogContext = {
  /** Random id of the browser tab: lines with the same id come from the same tab. */
  sessionId?: string;
  userAgent?: string;
  device?: LogDeviceType;
  online?: boolean;
  visibility?: DocumentVisibilityState;
  connection?: LogConnectionInfo;
};

export type ErrorLogContext = {
  name: string;
  message: string;
  stack?: string;
  status?: number;
  code?: string;
  errno?: string | number;
  syscall?: string;
  errors?: Record<string, string[]> | unknown[];
  cause?: ErrorLogContext;
};

export type HttpRequestLogContext = {
  method: string;
  endpoint?: string;
  hasAuthHeader?: boolean;
  hasBody?: boolean;
  skipAuth?: boolean;
};

export type HttpResponseLogContext = {
  status?: number;
  requestId?: string;
  durationMs?: number;
  code?: string;
  retryAfter?: number;
};
