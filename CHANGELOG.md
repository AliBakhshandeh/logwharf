# Changelog

All notable changes to this project. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [semver](https://semver.org).

## Unreleased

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
