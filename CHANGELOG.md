# Changelog

All notable changes to this project. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [semver](https://semver.org).

## Unreleased

## 0.5.0 - 2026-12-29

### Added

- `logwharf/posthog`: `createPostHogStream` sends lines to [PostHog Logs](https://posthog.com/docs/logs), with batches, retries and a memory limit like the Loki stream. Nested fields become dotted keys, such as `error.message`. See [the PostHog guide](https://alibakhshandeh.github.io/logwharf/guides/posthog/). It follows the documentation of PostHog and was tested against a local server, not yet against PostHog itself.
- `stdout: false` in the second argument of `configureLogger` and `createLogger` writes server lines to `streams` only. Without a stream they still go to stdout.
- `createOtlpStream` takes `flattenAttributes: true`, which writes nested fields as dotted keys and arrays as JSON text.
- Guides to send logs to [Sentry](https://alibakhshandeh.github.io/logwharf/guides/sentry/), [SigNoz](https://alibakhshandeh.github.io/logwharf/guides/signoz/) and [Axiom](https://alibakhshandeh.github.io/logwharf/guides/axiom/) with `createOtlpStream`. Tested against a local Sentry Relay and a self-hosted SigNoz, not against sentry.io or SigNoz Cloud. The Axiom setup follows its documentation and is untested.

## 0.4.2 - 2026-12-24

### Fixed

- Redaction finds a password with `@`, `#`, `/` or `?` in a URL, such as `postgres://user:p#ss@host`, and secret parameters inside an encoded URL, such as `?next=%2Fcb%3Ftoken%3D…`. Before, they were logged in full or in part.
- `createOtlpStream` sends a whole number too large for 64 bits, such as `1e30`, as a double. Before, a collector could refuse the whole batch because of one such number, which any browser can send.
- The plain Node.js example passes the address of the socket to the rate limit. Before, a client of a server without a proxy could avoid the limit with its own `x-forwarded-for`. If you copied the example and have no proxy, change your code:

  ```ts
  // Before
  headers: req.headers as Record<string, string>,
  // After
  headers: { ...req.headers, "x-forwarded-for": req.socket.remoteAddress ?? "unknown" } as Record<string, string>,
  ```
- `logwharf/loki` and `logwharf/otlp`: a field named `time` or `level` in a log call no longer replaces the timestamp and the level of the line. The timestamp is now the moment the stream receives the line, and Loki's `level` label is always a level name or `unknown`.

- `requestContext` works in Next.js: lines written while a route runs carry its `requestId`. Before, they had none, because Next.js loads the package once for `instrumentation.ts` and once for the routes.
- `createStackMapper` maps the scripts of a Turbopack build, the default of Next.js 16, where the `.map` file has another name than its script.
- A server line is on stdout before the log call returns. Before, a process that was killed lost its last lines, and the lines just before `logger.fatal` or `process.exit` could come out of order.

## 0.4.1 - 2026-12-24

### Fixed

- `clientLogs.rateLimit.limit: 0` lets no line through, on the route and in the browser. Before, one line per window passed.
- `createOtlpStream` accepts trace and span ids in capitals, keeps an id it cannot use as an attribute, and writes a `msg` that is not text as JSON. Before, all of these were lost.
- A browser line that is cut down to fit `limits.maxBodyBytes` keeps the `type` and `stack` of `logger.error(error)`, and the `dropped`, `repeated` and `delayedMs` counts.
- `captureLogs`: a field of a child logger wins over the same field of `context`, as in the line that is really written.
- `errorToLogContext` keeps the `message`, `code` and other known fields of a plain object, which was logged as `Unknown error`, and describes each error in the `errors` of an `AggregateError`, which was written as `{}`. The type of `ErrorLogContext.errors` now also allows an array.
- `createStackMapper` maps scripts whose path has encoded characters or parentheses, such as the `[id]` and `(group)` folders of Next.js.
- The browser sends the lines it kept after a failed request once a later `fetch` succeeds, not only on the `online` event. `delayedMs` counts from the first attempt when a line fails more than once.
- `clientLogs.breadcrumbs`: the browser keeps the newest breadcrumbs up to `limits.maxArrayItems`, where the route kept the oldest. When a line is over `limits.maxBodyBytes`, the oldest breadcrumbs are dropped before any field of the error.
- `logRequests` logs the errors that Next.js `redirect()` and `notFound()` throw with their own status, such as `307` at `info`, not as a `500` with a stack.
- An `undefined` value in `clientLogs.limits` or `clientLogs.rateLimit` keeps the default. Before, `maxBodyBytes: undefined` removed the body limit of the route.
- On a Node.js server, a stream that throws, or a log object with a getter that throws, no longer makes the log call throw into the app. The other streams and stdout still get the line when one stream throws, on edge runtimes too.

## 0.4.0 - 2026-12-21

### Added

- `clientLogs.breadcrumbs`, off by default: the browser sends the last lines before an error with it, as `breadcrumbs`, including lines below `level`, which it does not print or send on their own.
- CI checks the package on Deno, Bun and Cloudflare Workers (workerd), next to Node.js.
- `clientLogs.dedupe`, off by default: the browser sends a repeated line once per rate-limit window, and the next one sent carries `repeated`.
- `logwharf/node`, for Node.js servers: `logRequests` and `requestLogMiddleware` write one line per request (`requestId`, `method`, `path`, `status`, `durationMs`), and `requestContext` gives every line of the request its `requestId`.
- `createStackMapper` in `logwharf/node`, and the `mapStack` option of `createClientLogHandler`: browser stacks show positions in your source instead of the minified bundle.
- `logwharf/otlp`: `createOtlpStream` sends lines to an OpenTelemetry Collector or any OTLP/HTTP backend, with trace ids.
- `logwharf/testing`: `captureLogs` collects what the shared logger writes, for your tests.

## 0.3.0 - 2026-12-21

### Added

- `context` works in the browser too, through `configureLogger` or the new `context` prop of `LogwharfProvider`: for example the release of the bundle or the signed-in user.
- `clientLogs.allowedOrigins`: the route refuses, with `403`, a page from a site that is not listed. The default, `"*"`, accepts every site as before.
- `clientLogs.offlineQueue` (default `20`): the browser keeps lines it could not send, offline or after a failed request, and sends them when it is back online, with `delayedMs`.
- `clientLogs.sampleRates`: the browser sends only a share of the lines of a level, such as `{ info: 0.1 }`.

### Fixed

- The browser console shows the level name, such as `error`, instead of pino's number.

## 0.2.0 - 2026-12-20

### Added

- `clientLogs.captureErrors`: when it is `true`, the browser logs uncaught errors and unhandled promise rejections through the shared `logger`. Off by default.
- The browser stops sending above `clientLogs.rateLimit`, the same limit the route enforces, and still prints those lines to the console. The next line it sends carries `dropped`, the number it held back.
- Every browser line has `client.sessionId`, a random id of the browser tab, so the lines of one tab can be found together.
- `context` option of `configureLogger` and `createLogger`: a function whose fields are added to every server and edge line, such as a request id from `AsyncLocalStorage` or the OpenTelemetry trace id.

### Fixed

- The docs' Loki shutdown example no longer keeps a plain Node.js process from exiting on `SIGTERM`.

## 0.1.1 - 2026-12-20

### Fixed

- The "How it works" diagram in the README shows on npm too, as an image instead of a mermaid code block.
- The npm page links its homepage to the documentation site.

## 0.1.0 - 2026-12-20

First release.

### Added

- One logger for server, browser and edge runtimes, built on pino.
- A shared `logger`: configure it once with `configureLogger` and import it anywhere with `import { logger } from "logwharf"`. No logger file of your own is needed. See [ADR 0002](https://alibakhshandeh.github.io/logwharf/decisions/0002-shared-logger-on-globalthis/).
- `getLoggerConfig` returns the config of the shared logger.
- `LogwharfProvider` from `logwharf/react` configures the browser at the root of a React app.
- Browser logs reach the server log: the browser sends them to a route of your app, and `createClientLogHandler` from `logwharf/server` receives them, with size and rate limits. With no options it uses the shared logger and its config.
- Redaction of secrets in every line, at any depth, in URL parameters and in URL credentials.
- `createLokiStream` from `logwharf/loki` sends lines to Grafana Loki.
- A documentation site at [alibakhshandeh.github.io/logwharf](https://alibakhshandeh.github.io/logwharf/), with every option and default, guides per framework and the decision records.
