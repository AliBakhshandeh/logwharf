# Contributing

Thanks for helping. For a bug or a small fix, open a pull request directly. For a new feature, open an issue first so we can agree on it before you spend time.

## Setup

You need Node 22.18 or newer (the tests run TypeScript directly).

```sh
npm ci
npm run check   # type-check, tests, build
```

## Where things are

| Path | What it does |
|---|---|
| `src/logger.ts` | `createLogger`: picks the server, browser or edge setup |
| `src/browser.ts` | browser: prints a line and sends it to the server |
| `src/redact.ts` | removes secrets from a finished line |
| `src/sanitize.ts` | bounds an untrusted browser line |
| `src/fields.ts` | helpers that build `error`, `url`, `http` and `event` fields |
| `src/server/` | route handler and rate limiter |
| `src/loki.ts` | batches lines and pushes them to Loki |
| `examples/grafana/` | local Loki and Grafana with a dashboard |

## Rules

- Logging must never throw into the app.
- Everything exported from `src/index.ts` must run in a browser. Server-only code goes to `src/server/`.
- pino is the only runtime dependency. A new one needs a good reason in the issue.
- A bug fix comes with a test that fails without it. A new feature comes with tests and a README change.
- Never put real tokens, hosts or customer data in tests, issues or examples.

## Tests

```sh
npm test
node --test test/redact.test.ts   # one file
```

Import `test/browser-build.ts` first to test against the pino build that browsers get.

The Loki integration test is skipped unless `LOKI_URL` is set. CI always runs it.

```sh
docker compose -f examples/grafana/docker-compose.yml up -d loki
LOKI_URL=http://localhost:3100 npm test
```

## Pull requests

Keep one topic per pull request and make sure `npm run check` passes. Versions follow [semver](https://semver.org); maintainers change the version when they release.
