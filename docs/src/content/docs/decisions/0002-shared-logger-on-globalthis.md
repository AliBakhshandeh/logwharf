---
title: "0002. Keep the shared logger on `globalThis`"
sidebar:
  order: 2
---
Status: accepted · 2026-12-20

## Before

Every app wrote its own `lib/logger.ts` with `createLogger(config)` and imported the logger from there. The package could not offer `import { logger } from "logwharf"`.

## Decision

The package exports one shared `logger`, set up by `configureLogger` (or `LogwharfProvider` in the browser). Its state lives under `Symbol.for("logwharf.state")` on `globalThis`, not in a module variable, because bundlers load a package more than once: Next.js has separate server layers for instrumentation, route handlers and server components. `logger` is a proxy that forwards to the current instance, so a module that imported it before `configureLogger` ran still follows the config.

Not taken: a React context, which route handlers and server code cannot read; a module variable, which each copy of the package would have on its own.

## After

No logger file in the app. Each runtime is configured once: the server at startup, the browser at the root. Costs: a log written before `configureLogger` uses the defaults, and a `logger.child()` keeps the config of the moment it was made. `createLogger` stays for apps that want separate loggers.
