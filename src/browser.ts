import { pino } from "pino";
import { sanitizeClientLog } from "./sanitize.ts";
import { safeStringify } from "./stringify.ts";
import type { ClientLogContext, LogConnectionInfo, LogDeviceType, LogLevel, LoggerConfig } from "./types.ts";

/** Tablets count as mobile. An iPad that asks for desktop sites reports itself as a Mac, so it reads as desktop. */
export function detectLogDevice(userAgent: string | null | undefined): LogDeviceType {
  return /Mobi|Android|iPhone|iPad|iPod|Tablet|Kindle|Silk/i.test(userAgent ?? "") ? "mobile" : "desktop";
}

function getConnection(): LogConnectionInfo | undefined {
  const connection = (navigator as Navigator & { connection?: LogConnectionInfo }).connection;
  if (!connection) return undefined;
  const { effectiveType, downlink, rtt, saveData } = connection;
  return { effectiveType, downlink, rtt, saveData };
}

export function getClientLogContext(): { client?: ClientLogContext } {
  if (typeof window === "undefined" || typeof navigator === "undefined") return {};
  return {
    client: {
      userAgent: navigator.userAgent,
      device: detectLogDevice(navigator.userAgent),
      online: navigator.onLine,
      visibility: typeof document === "undefined" ? undefined : document.visibilityState,
      connection: getConnection(),
    },
  };
}

/** The server rejects a body over the limit, so a large line is cut down to its message and error instead of being lost. */
function toBody(config: LoggerConfig, payload: Record<string, unknown>): Blob {
  const { limits } = config.clientLogs;
  const body = new Blob([safeStringify(payload)], { type: "application/json" });
  if (body.size <= limits.maxBodyBytes) return body;

  const { level, msg, error, err, client } = payload;
  const small = sanitizeClientLog({ level, msg, error, err, client }, limits);
  return new Blob([safeStringify({ level, msg: small?.msg, ...small?.fields, truncated: true })], { type: "application/json" });
}

function send(config: LoggerConfig, payload: Record<string, unknown>) {
  const { path } = config.clientLogs;
  const body = toBody(config, payload);

  // Another origin: sendBeacon always sends cookies, which a plain CORS setup refuses.
  if (/^https?:\/\//i.test(path)) {
    fetch(path, { method: "POST", body, keepalive: true, credentials: "omit" }).catch(() => {});
    return;
  }

  const url = `${config.basePath}${path}`;

  // sendBeacon returns false when the browser refuses to queue the request.
  if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon(url, body)) return;
  fetch(url, { method: "POST", body, keepalive: true }).catch(() => {});
}

/** `error` and `fatal` use `console.warn`: they must not open the error overlay of a dev server. */
function print(level: LogLevel, line: object) {
  const method = level === "trace" || level === "debug" ? "debug" : level === "info" ? "info" : "warn";
  console[method]("[client]", line);
}

/** pino `browser.write`: gets the merged line (child bindings and message included), prints it and sends it to the server. */
export function createBrowserWriter(config: LoggerConfig, redact: (line: string) => string) {
  return (entry: object) => {
    try {
      const line = JSON.parse(redact(safeStringify(entry))) as Record<string, unknown>;
      const level = (pino.levels.labels[Number(line.level)] ?? "info") as LogLevel;
      print(level, line);
      send(config, { ...getClientLogContext(), ...line, level });
    } catch {
      // Logging must never break the app.
    }
  };
}
