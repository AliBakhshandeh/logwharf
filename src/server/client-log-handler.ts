import { detectLogDevice } from "../browser.ts";
import type { Logger } from "../logger.ts";
import { getLoggerConfig, logger as sharedLogger } from "../global.ts";
import { sanitizeClientLog } from "../sanitize.ts";
import type { ClientLogLimits, LoggerConfig, LogLevel } from "../types.ts";
import { createRateLimiter, type RateLimiter } from "../rate-limit.ts";

const LEVELS: readonly LogLevel[] = ["trace", "debug", "info", "warn", "error", "fatal"];

export interface ClientLogHandlerOptions {
  /** Default: the shared `logger`. */
  logger?: Pick<Logger, LogLevel>;
  /** Default: the configuration of the shared `logger`, read at the first request. */
  config?: LoggerConfig;
  /** Identifies the sender for the rate limit. Default: the last `x-forwarded-for` entry, then `x-real-ip`. */
  getClientKey?: (request: Request) => string;
  /**
   * Rewrites every `stack` of a line before it is written, such as `createStackMapper` from `logwharf/node`, which
   * puts the source positions in place of the minified ones. If it throws, the stack stays as it is.
   */
  mapStack?: (stack: string) => string;
}

/** Applies `mapStack` to each `stack` string in the fields, such as `error.stack` and those of its `cause` chain. */
function mapStacks(value: unknown, mapStack: (stack: string) => string, depth = 0): void {
  if (depth > 8 || !value || typeof value !== "object") return;
  for (const [key, item] of Object.entries(value)) {
    if (key !== "stack" || typeof item !== "string") mapStacks(item, mapStack, depth + 1);
    else {
      try {
        (value as Record<string, unknown>)[key] = mapStack(item);
      } catch {
        // Keep the stack as it came.
      }
    }
  }
}

/** The last entry is the one the nearest proxy wrote; the first ones come from the client and can be forged. */
function defaultClientKey(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || request.headers.get("x-real-ip") || "unknown";
}

/** Reads the body, or returns null as soon as it passes `maxBytes`. */
async function readText(request: Request, maxBytes: number): Promise<string | null> {
  if (!request.body) return "";
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > maxBytes) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

/** `https://shop.example.com/` and `https://shop.example.com` are the same origin. */
const toOrigin = (value: string) => (URL.canParse(value) ? new URL(value).origin : value);

const reply = (status: number) => Response.json({ ok: status === 200 }, { status });

/** Route handler that writes browser logs to the server log. It is open to guests, so its input is bounded. */
export function createClientLogHandler({
  logger = sharedLogger,
  config,
  getClientKey = defaultClientKey,
  mapStack,
}: ClientLogHandlerOptions = {}): (request: Request) => Promise<Response> {
  // Read at the first request: the route module may load before the app calls configureLogger.
  let settings: { limits: ClientLogLimits; limiter: RateLimiter; origins: "*" | Set<string> } | undefined;

  return async (request) => {
    if (!settings) {
      const { limits, rateLimit, allowedOrigins } = (config ?? getLoggerConfig()).clientLogs;
      const origins = allowedOrigins === "*" ? "*" : new Set(allowedOrigins.map(toOrigin));
      settings = { limits, limiter: createRateLimiter(rateLimit), origins };
    }
    const { limits, limiter, origins } = settings;
    // Browsers always send Origin on a POST; a request without it is not from a page, and a page check cannot stop it.
    const origin = request.headers.get("origin");
    if (origins !== "*" && origin !== null && !origins.has(origin)) return reply(403);
    if (!limiter.allow(getClientKey(request))) return reply(429);

    try {
      const text = await readText(request, limits.maxBodyBytes);
      if (text === null) return reply(413);

      const log = sanitizeClientLog(JSON.parse(text), limits);
      if (!log) return reply(400);

      if (mapStack) mapStacks(log.fields, mapStack);
      const level = LEVELS.find((l) => l === log.level) ?? "info";
      const client = (log.fields.client && typeof log.fields.client === "object" ? log.fields.client : {}) as Record<string, unknown>;
      const userAgent = client.userAgent || request.headers.get("user-agent") || undefined;

      logger[level]({
        ...log.fields,
        msg: `[client] ${log.msg}`,
        source: "browser",
        client: { ...client, userAgent, device: client.device || detectLogDevice(String(userAgent ?? "")) },
      });
      return reply(200);
    } catch {
      return reply(400);
    }
  };
}
