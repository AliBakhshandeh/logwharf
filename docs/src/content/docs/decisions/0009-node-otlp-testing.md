---
title: "0009. Request logs, source maps, OTLP, a test helper and a bundle budget"
sidebar:
  order: 9
---
Status: accepted · 2026-12-21

## Before

- Every server app wired its own `AsyncLocalStorage` for a request id, and wrote its own request line.
- Browser stacks pointed to the minified bundle.
- Lines could go to Loki only, or through a collector that reads stdout.
- Apps checked what they log by mocking the console or reading stdout.
- An error in a loop used up the browser rate limit and hid the other errors.
- Nothing stopped the browser bundle from growing.

## Decision

- **A Node.js-only entry, `logwharf/node`,** for what needs `node:` modules: the request log (`node:async_hooks`) and the stack mapper (`node:fs`, `node:module`). `logwharf/server` stays importable from edge runtimes, which the `runtimes` CI job checks.
- **Request ids from outside are kept only when plain** (`[\w.:-]`, up to 128): they go into every line. The path is logged without its query string, which can hold tokens.
- **The stack mapper uses `node:module`'s `SourceMap`**, not a dependency. The script path comes from the browser, so it may only resolve to a `.map` file inside `dir`. Parsed maps are cached, up to 100.
- **OTLP over HTTP with JSON**, not protobuf: no dependency, and every collector takes it. Loki and OTLP share one batcher (`src/batch.ts`), so they retry and drop the same way.
- **`captureLogs` swaps the shared logger's instance** until `restore()`, and keeps the service, redaction and context, so a test sees the line that would be written.
- **`clientLogs.dedupe` is off by default**, like `captureErrors` and `breadcrumbs`: it changes which lines arrive. Its window is the rate-limit window, so there is no new number to tune.
- **A bundle budget in `npm run check`**: 9 KB gzip for a typical app (`configureLogger` and `logger`), 8.6 KB at this change.
- **OpenSSF Scorecard** runs weekly and on `main`, and publishes its score.

## After

- `logwharf` has three new entries: `logwharf/node`, `logwharf/otlp` and `logwharf/testing`.
- A pull request that grows the browser bundle past the budget fails until the budget is raised on purpose.
