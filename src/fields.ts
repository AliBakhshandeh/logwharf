import { detectLogDevice } from "./browser.ts";
import type {
  ErrorLogContext,
  EventLogContext,
  EventLogOutcome,
  HttpRequestLogContext,
  HttpResponseLogContext,
  LogDeviceType,
  LogLevel,
  UrlLogContext,
} from "./types.ts";

const MAX_CAUSES = 3;

function describeError(error: unknown, causesLeft: number): ErrorLogContext {
  if (!(error instanceof Error)) {
    return { name: "UnknownError", message: typeof error === "string" ? error : "Unknown error" };
  }
  const { name, message, stack, status, code, errno, syscall, errors } = error as Error & ErrorLogContext;
  const cause = error.cause === undefined || causesLeft === 0 ? undefined : describeError(error.cause, causesLeft - 1);
  return { name, message, stack, status, code, errno, syscall, errors, cause };
}

/** Plain fields of an error. An Error under a key of your own (`{ error }`) would be written as `{}`. */
export function errorToLogContext(error: unknown): ErrorLogContext {
  return describeError(error, MAX_CAUSES);
}

/** 5xx are errors; every other failed status is a warning. */
export function getApiClientErrorLogLevel(status: number): LogLevel {
  return status >= 500 ? "error" : "warn";
}

export function getEventLogContext(category: string, action: string, outcome?: EventLogOutcome): { event: EventLogContext } {
  return { event: outcome ? { category, action, outcome } : { category, action } };
}

export function getUrlLogContext(url: URL | { host?: string; pathname: string; search?: string }): { url: UrlLogContext } {
  return {
    url: {
      host: url.host || undefined,
      pathname: url.pathname,
      search: url.search || undefined,
      full: "href" in url ? url.href : undefined,
    },
  };
}

export function getHttpLogContext({ request, response }: { request: HttpRequestLogContext; response?: HttpResponseLogContext }): {
  http: { request: HttpRequestLogContext; response?: HttpResponseLogContext };
} {
  return { http: { request: { ...request, method: request.method.toUpperCase() }, ...(response ? { response } : {}) } };
}

/** For a request the server received. */
export function getRequestLogContext(request: Request): {
  url: UrlLogContext;
  http: { request: HttpRequestLogContext };
  client: { userAgent?: string; device: LogDeviceType };
} {
  const userAgent = request.headers.get("user-agent") ?? undefined;
  return {
    ...getUrlLogContext(new URL(request.url)),
    ...getHttpLogContext({ request: { method: request.method } }),
    client: { userAgent, device: detectLogDevice(userAgent) },
  };
}

/** For a request this code is about to send. `url` may be relative. */
export function getClientRequestLogContext(
  url: string | URL,
  method: string,
): ReturnType<typeof getUrlLogContext> & ReturnType<typeof getHttpLogContext> {
  const parsed = typeof url !== "string" ? url : URL.canParse(url) ? new URL(url) : { pathname: url };
  return { ...getUrlLogContext(parsed), ...getHttpLogContext({ request: { method } }) };
}
