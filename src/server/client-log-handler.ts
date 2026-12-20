import { detectLogDevice } from "../browser.ts";
import type { Logger } from "../logger.ts";
import { sanitizeClientLog } from "../sanitize.ts";
import type { LoggerConfig, LogLevel } from "../types.ts";
import { createRateLimiter } from "./rate-limit.ts";

const LEVELS: readonly LogLevel[] = ["trace", "debug", "info", "warn", "error", "fatal"];

export interface ClientLogHandlerOptions {
  /** Identifies the sender for the rate limit. Default: the last `x-forwarded-for` entry, then `x-real-ip`. */
  getClientKey?: (request: Request) => string;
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

const reply = (status: number) => Response.json({ ok: status === 200 }, { status });

/** Route handler that writes browser logs to the server log. It is open to guests, so its input is bounded. */
export function createClientLogHandler(
  logger: Pick<Logger, LogLevel>,
  config: LoggerConfig,
  { getClientKey = defaultClientKey }: ClientLogHandlerOptions = {},
): (request: Request) => Promise<Response> {
  const { limits, rateLimit } = config.clientLogs;
  const limiter = createRateLimiter(rateLimit);

  return async (request) => {
    if (!limiter.allow(getClientKey(request))) return reply(429);

    try {
      const text = await readText(request, limits.maxBodyBytes);
      if (text === null) return reply(413);

      const log = sanitizeClientLog(JSON.parse(text), limits);
      if (!log) return reply(400);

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
