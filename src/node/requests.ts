import { AsyncLocalStorage } from "node:async_hooks";
import type { IncomingMessage, ServerResponse } from "node:http";
import { errorToLogContext } from "../fields.ts";
import { logger as sharedLogger } from "../global.ts";
import type { Logger } from "../logger.ts";
import type { LogLevel } from "../types.ts";

export interface RequestLogOptions {
  /** Default: the shared `logger`. */
  logger?: Pick<Logger, LogLevel>;
  /** Header that carries the request id, read from the request and set on the response. Default: `x-request-id`. */
  header?: string;
}

type RequestStore = { requestId: string };

// On globalThis, not in this module: a bundler may load this package more than once (Next.js does, for
// `instrumentation.ts` and for the routes), and `requestContext` of one copy must see a request of another.
const STORE = Symbol.for("logwharf.requests");
const holder = globalThis as typeof globalThis & { [STORE]?: AsyncLocalStorage<RequestStore> };
holder[STORE] ??= new AsyncLocalStorage<RequestStore>();
const store = holder[STORE];

/**
 * The request id of the request being handled, for `configureLogger(config, { context: requestContext })`:
 * then every line written while a request runs carries its `requestId`.
 */
export const requestContext = (): RequestStore | undefined => store.getStore();

// An id from outside is kept only if it is short and plain: it ends up in every line of the request.
const SAFE_ID = /^[\w.:-]{1,128}$/;
const toRequestId = (incoming: string | null | undefined) => (incoming && SAFE_ID.test(incoming) ? incoming : crypto.randomUUID());

/** 5xx is an error, 4xx a warning, the rest info. */
const levelOf = (status: number): LogLevel => (status >= 500 ? "error" : status >= 400 ? "warn" : "info");

/** The path without the query string, which can hold tokens. */
const pathOf = (url: string) => url.split("?")[0] ?? url;

const NEXT_STATUS_DIGEST = /^NEXT_(?:REDIRECT|HTTP_ERROR_FALLBACK);(?:.*;)?(\d{3});?$/;

function readNextResponseStatus(error: unknown): number | undefined {
  const digest = (error as { digest?: unknown } | null | undefined)?.digest;
  if (typeof digest !== "string") return undefined;
  if (digest === "NEXT_NOT_FOUND") return 404;
  const status = NEXT_STATUS_DIGEST.exec(digest)?.[1];
  return status === undefined ? undefined : Number(status);
}

/**
 * Wraps a fetch-style handler, `(request) => Response`, such as a Next.js route, Hono's `app.fetch` or a Worker.
 * It runs the handler with a request id and writes one line when the response is ready:
 * `{ requestId, method, path, status, durationMs }`. A handler that throws is logged with status 500 and the error, then rethrown.
 * The errors that Next.js `redirect()` and `notFound()` throw are logged with their own status, without the error.
 */
export function logRequests<Args extends unknown[]>(
  handler: (request: Request, ...rest: Args) => Response | Promise<Response>,
  { logger = sharedLogger, header = "x-request-id" }: RequestLogOptions = {},
): (request: Request, ...rest: Args) => Promise<Response> {
  return (request, ...rest) => {
    const requestId = toRequestId(request.headers.get(header));
    const start = performance.now();
    const fields = { requestId, method: request.method, path: pathOf(new URL(request.url).pathname) };
    return store.run({ requestId }, async () => {
      try {
        const response = await handler(request, ...rest);
        logger[levelOf(response.status)]({ ...fields, status: response.status, durationMs: Math.round(performance.now() - start) }, "request");
        try {
          response.headers.set(header, requestId);
        } catch {
          // Some responses, such as Response.redirect(), have read-only headers.
        }
        return response;
      } catch (error) {
        const nextStatus = readNextResponseStatus(error);
        const status = nextStatus ?? 500;
        const errorField = nextStatus === undefined ? { error: errorToLogContext(error) } : {};
        logger[levelOf(status)]({ ...fields, status, durationMs: Math.round(performance.now() - start), ...errorField }, "request");
        throw error;
      }
    });
  };
}

/**
 * Middleware for Node.js `http` servers, Express and Connect: `app.use(requestLogMiddleware())`.
 * Same line as `logRequests`, written when the response is closed. A response the client left before it finished
 * gets `aborted: true`.
 */
export function requestLogMiddleware({ logger = sharedLogger, header = "x-request-id" }: RequestLogOptions = {}) {
  return (request: IncomingMessage & { originalUrl?: string }, response: ServerResponse, next: (error?: unknown) => void) => {
    const incoming = request.headers[header.toLowerCase()];
    const requestId = toRequestId(Array.isArray(incoming) ? incoming[0] : incoming);
    const start = performance.now();
    if (!response.headersSent) response.setHeader(header, requestId);
    response.once("close", () => {
      const status = response.statusCode;
      logger[levelOf(status)](
        {
          requestId,
          method: request.method,
          path: pathOf(request.originalUrl ?? request.url ?? "/"),
          status,
          durationMs: Math.round(performance.now() - start),
          ...(response.writableFinished ? {} : { aborted: true }),
        },
        "request",
      );
    });
    store.run({ requestId }, () => next());
  };
}
