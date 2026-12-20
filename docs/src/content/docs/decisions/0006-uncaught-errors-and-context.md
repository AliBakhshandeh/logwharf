---
title: "0006. Capture uncaught browser errors only on request, limit the browser, and add context with a function"
sidebar:
  order: 6
---
Status: accepted · 2026-12-20

## Before

- The browser logged only what the app passed to `logger`. An error nobody caught never reached the server log.
- The browser sent every line. Only the route limited them, so a page in an error loop kept sending requests that the route refused.
- Nothing tied lines together: not the lines of one browser tab, and not the lines of one server request, unless the app passed a child logger everywhere.

## Decision

- **`clientLogs.captureErrors`, off by default.** On, the shared logger listens to `error` and `unhandledrejection` on `window`. It is off because many apps already send these errors to another tool, and turning it on adds traffic. It works only through `configureLogger`, which knows the shared logger; the listeners are added once per page and read the current config at each event, so they can be turned off again.
- **The browser uses the route's rate limit.** We did not add a separate browser option: lines above the route's limit are refused anyway. The browser still prints them, and reports how many it held back as `dropped`, so a gap in the log is visible. We did not add batching or dropping of repeated lines; the limit already stops the flood.
- **`client.sessionId` in `sessionStorage`.** One id per tab, which survives reloads. Not a cookie, and not shared between tabs, so it does not follow the user.
- **`context: () => fields` instead of built-in request tracking.** The package does not import `node:async_hooks` or OpenTelemetry: the main entry must run in a browser, and pino stays the only dependency. On Node.js it is pino's `mixin`.

## After

- Apps turn on error capture with one option. Without it, nothing changes.
- A browser in an error loop sends at most `rateLimit.limit` lines per window.
- Browser lines are a little larger (`sessionId`, about 50 bytes).
- Request ids and trace ids take a few lines of app code, shown in the reference. On Node.js each line with a child logger reads the child's bindings once, to leave out the context keys the child already sets.
