# Changelog

All notable changes to this project. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [semver](https://semver.org).

## Unreleased

### Added

- A shared `logger`: configure it once with `configureLogger` and import it anywhere with `import { logger } from "logwharf"`. No logger file of your own is needed. See [ADR 0002](https://alibakhshandeh.github.io/logwharf/decisions/0002-shared-logger-on-globalthis/).
- `LogwharfProvider` from `logwharf/react` configures the browser at the root of a React app.
- `getLoggerConfig` returns the config of the shared logger.
- A documentation site at [alibakhshandeh.github.io/logwharf](https://alibakhshandeh.github.io/logwharf/), with every option and default, guides per framework and the decision records.

### Changed

- `createClientLogHandler` takes one options object, and with no options it uses the shared logger and its config.

  Before:

  ```ts
  export const POST = createClientLogHandler(logger, loggerConfig, { getClientKey });
  ```

  After:

  ```ts
  export const POST = createClientLogHandler({ getClientKey }); // shared logger
  export const POST = createClientLogHandler({ logger, config: loggerConfig, getClientKey }); // a logger of your own
  ```

## 0.1.0

First version: one pino logger for server, browser and edge runtimes, a route handler for browser logs, redaction, and a Loki stream.
