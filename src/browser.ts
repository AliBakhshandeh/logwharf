import { pino } from "pino";
import { createRateLimiter } from "./rate-limit.ts";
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

const SESSION_KEY = "logwharf.session";
let sessionId: string | undefined;

/** One id per browser tab: it survives reloads and ends with the tab. It is random and says nothing about the user. */
function getSessionId(): string {
  if (sessionId) return sessionId;
  // randomUUID exists only on HTTPS and localhost; getRandomValues exists everywhere.
  const create = () =>
    crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  try {
    sessionId = sessionStorage.getItem(SESSION_KEY) ?? undefined;
    if (!sessionId) {
      sessionId = create();
      sessionStorage.setItem(SESSION_KEY, sessionId);
    }
  } catch {
    // No sessionStorage (blocked, or not a browser): the id lasts as long as the page.
    sessionId ??= create();
  }
  return sessionId;
}

export function getClientLogContext(): { client?: ClientLogContext } {
  if (typeof window === "undefined" || typeof navigator === "undefined") return {};
  return {
    client: {
      sessionId: getSessionId(),
      userAgent: navigator.userAgent,
      device: detectLogDevice(navigator.userAgent),
      online: navigator.onLine,
      visibility: typeof document === "undefined" ? undefined : document.visibilityState,
      connection: getConnection(),
    },
  };
}

/** The server rejects a body over the limit, so a large line is cut down to its message, error and counts instead of being lost. */
function toBody(config: LoggerConfig, payload: Record<string, unknown>): Blob {
  const { limits } = config.clientLogs;
  const body = new Blob([safeStringify(payload)], { type: "application/json" });
  if (body.size <= limits.maxBodyBytes) return body;
  const { breadcrumbs } = payload;
  if (Array.isArray(breadcrumbs) && breadcrumbs.length > 0) return toBody(config, { ...payload, breadcrumbs: breadcrumbs.slice(1) });

  const { level, msg, type, stack, error, err, client, dropped, repeated, delayedMs } = payload;
  const small = sanitizeClientLog({ level, msg, type, stack, error, err, client, dropped, repeated, delayedMs }, limits);
  return new Blob([safeStringify({ level, msg: small?.msg, ...small?.fields, truncated: true })], { type: "application/json" });
}

type HeldLine = { config: LoggerConfig; payload: Record<string, unknown>; heldAt: number };

// One queue per page, shared by every logger: the `online` event is per page too.
let held: HeldLine[] = [];
let heldDropped = 0;
let listening = false;

/** Keeps a line that could not leave the browser, up to `offlineQueue` lines; the oldest go first. */
function hold(config: LoggerConfig, payload: Record<string, unknown>) {
  const max = config.clientLogs.offlineQueue;
  if (max <= 0) return;
  held.push({ config, payload, heldAt: Date.now() - Number(payload.delayedMs ?? 0) });
  while (held.length > max) {
    held.shift();
    heldDropped += 1;
  }
  if (!listening && typeof window.addEventListener === "function") {
    listening = true;
    window.addEventListener("online", sendHeld);
  }
}

/** Sends the held lines once the browser is online, or a later request succeeds. `delayedMs` says how late each one is. */
function sendHeld() {
  const lines = held;
  held = [];
  for (const [index, { config, payload, heldAt }] of lines.entries()) {
    const dropped = Number(payload.dropped ?? 0) + (index === 0 ? heldDropped : 0);
    send(config, { ...payload, delayedMs: Date.now() - heldAt, ...(dropped ? { dropped } : {}) });
  }
  heldDropped = 0;
}

function send(config: LoggerConfig, payload: Record<string, unknown>) {
  if (navigator.onLine === false) {
    hold(config, payload);
    return;
  }
  const { path } = config.clientLogs;
  const body = toBody(config, payload);
  const retryLater = () => hold(config, payload);
  const sendHeldAfterSuccess = (response: Response) => {
    if (response.ok) sendHeld();
  };

  // Another origin: sendBeacon always sends cookies, which a plain CORS setup refuses.
  if (/^https?:\/\//i.test(path)) {
    fetch(path, { method: "POST", body, keepalive: true, credentials: "omit" }).then(sendHeldAfterSuccess, retryLater);
    return;
  }

  const url = `${config.basePath}${path}`;

  // sendBeacon returns false when the browser refuses to queue the request.
  if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon(url, body)) return;
  fetch(url, { method: "POST", body, keepalive: true }).then(sendHeldAfterSuccess, retryLater);
}

/** `error` and `fatal` use `console.warn`: they must not open the error overlay of a dev server. */
function print(level: LogLevel, line: object) {
  const method = level === "trace" || level === "debug" ? "debug" : level === "info" ? "info" : "warn";
  console[method]("[client]", { ...line, level });
}

/**
 * pino `browser.write`: gets the merged line (child bindings and message included), prints it and sends it to the server.
 * A line left out by `clientLogs.sampleRates` is only printed. Above `clientLogs.rateLimit` it is only printed too: the
 * route would refuse it anyway, and the next line sent carries the number held back as `dropped`.
 * With `clientLogs.breadcrumbs`, the lines below `error` are kept too, and the next error sent carries them.
 * With `clientLogs.dedupe`, a line that repeats is sent once per rate-limit window, and then carries `repeated`.
 */
export function createBrowserWriter(
  config: LoggerConfig,
  redact: (line: string) => string,
  readContext: () => object = () => ({}),
) {
  const limiter = createRateLimiter(config.clientLogs.rateLimit);
  const maxCrumbs = Math.min(config.clientLogs.breadcrumbs, config.clientLogs.limits.maxArrayItems);
  const lowest = pino.levels.values[config.level] ?? Number.POSITIVE_INFINITY;
  const crumbs: Record<string, unknown>[] = [];
  const seen = new Map<string, { until: number; repeated: number }>();
  let dropped = 0;

  /** False for a repeat inside the window; otherwise the repeats the line stands for. */
  const firstOf = (level: LogLevel, line: Record<string, unknown>): { repeated?: number } | false => {
    const error = line.error as { message?: unknown } | undefined;
    const key = `${level}\n${line.msg}\n${error?.message ?? ""}`;
    const now = Date.now();
    const last = seen.get(key);
    if (last && now < last.until) {
      last.repeated += 1;
      return false;
    }
    seen.delete(key);
    seen.set(key, { until: now + config.clientLogs.rateLimit.windowMs, repeated: 0 });
    if (seen.size > 100) seen.delete(seen.keys().next().value as string); // the oldest
    return last?.repeated ? { repeated: last.repeated } : {};
  };

  return (entry: object) => {
    try {
      const line = JSON.parse(redact(safeStringify({ ...readContext(), ...entry }))) as Record<string, unknown>;
      const value = Number(line.level);
      const level = (pino.levels.labels[value] ?? "info") as LogLevel;
      const isError = value >= 50; // error and fatal
      if (maxCrumbs > 0 && !isError) {
        crumbs.push({ ...line, level });
        if (crumbs.length > maxCrumbs) crumbs.shift();
      }
      if (value < lowest) return; // only a breadcrumb
      print(level, line);
      if (Math.random() >= (config.clientLogs.sampleRates[level] ?? 1)) return;
      const repeats = config.clientLogs.dedupe ? firstOf(level, line) : {};
      if (!repeats) return;
      if (!limiter.allow("browser")) {
        dropped += 1;
        return;
      }
      const trail = isError && crumbs.length ? { breadcrumbs: crumbs.splice(0) } : {};
      send(config, { ...getClientLogContext(), ...line, level, ...repeats, ...(dropped ? { dropped } : {}), ...trail });
      dropped = 0;
    } catch {
      // Logging must never break the app.
    }
  };
}
