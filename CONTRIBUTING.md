# Contributing

Thanks for helping. For a bug or a small fix, open a pull request directly. For a new feature, open an issue first so we can agree on it before you spend time. Please follow the [code of conduct](CODE_OF_CONDUCT.md).

## Setup

You need Node 22.18 or newer (the tests run TypeScript directly).

```sh
npm ci
npm run check   # lint, type-check, tests with coverage, build, package checks
```

## Where things are

| Path | What it does |
|---|---|
| `src/logger.ts` | `createLogger`: picks the server, browser or edge setup |
| `src/browser.ts` | browser: prints a line and sends it to the server |
| `src/redact.ts` | removes secrets from a finished line |
| `src/sanitize.ts` | bounds an untrusted browser line |
| `src/fields.ts` | helpers that build `error`, `url`, `http` and `event` fields |
| `src/global.ts` | the shared `logger` and `configureLogger` |
| `src/react.ts` | `LogwharfProvider` |
| `src/server/` | route handler and rate limiter |
| `src/loki.ts` | batches lines and pushes them to Loki |
| `src/otlp.ts`, `src/posthog.ts` | sends lines as OTLP, and the same with the settings of PostHog Logs |
| `examples/grafana/` | local Loki and Grafana with a dashboard |

## Rules

- Logging must never throw into the app.
- Everything exported from `src/index.ts` must run in a browser. Server-only code goes to `src/server/`.
- pino is the only runtime dependency. A new one needs a good reason in the issue.
- A bug fix comes with a test that fails without it. A new feature comes with tests and a README change.
- Never put real tokens, hosts or customer data in tests, issues or examples.

## Documenting changes

Every change follows the documentation contract in [AGENTS.md](AGENTS.md), for people and AI agents alike: user-facing changes go into [CHANGELOG.md](CHANGELOG.md) with Before/After code when users must adapt, docs are updated in place, and non-obvious decisions get a record in [docs/src/content/docs/decisions/](docs/src/content/docs/decisions/index.md). CI checks the changelog part.

## Docs site

The site at [alibakhshandeh.github.io/logwharf](https://alibakhshandeh.github.io/logwharf/) is built with [Starlight](https://starlight.astro.build) from `docs/`. Pages are Markdown or MDX files in `docs/src/content/docs/`; the folder decides the sidebar group. It is deployed when `main` changes.

```sh
cd docs
npm install
npm run dev     # http://localhost:4321/logwharf/
```

## Tests

```sh
npm test
node --test test/redact.test.ts   # one file
```

`npm run test:coverage` runs the tests with coverage. It fails under 95% of lines, 85% of branches or 85% of functions in `src/`, so new code comes with tests.

Import `test/browser-build.ts` first to test against the pino build that browsers get.

`test/browser/` runs the browser code in a real Chromium against a real route. It is not part of `npm run check`; CI runs it in its own job:

```sh
npx playwright install chromium
npm run test:browser
```

`test/runtimes/` runs one scenario on other runtimes. CI runs it on Deno, Bun and Cloudflare Workers:

```sh
node test/runtimes/smoke.ts
deno run -A test/runtimes/smoke.ts
bun test/runtimes/smoke.ts
```

For Workers, `npm ci --prefix test/runtimes/workers`, then `node test/runtimes/workers/run.mjs`.

`test/fuzz.test.ts` checks rules that must hold for any input, with input made up by [fast-check](https://fast-check.dev). A failure prints the smallest input that fails: fix the code, and add that input as a normal test.

The Loki integration test is skipped unless `LOKI_URL` is set. CI always runs it.

`npm run check` ends with `npm run size`: it fails when the browser bundle of a typical app grows past the budget in `scripts/bundle-size.ts`. If the growth is worth it, raise the budget in the same pull request and say why.

```sh
docker compose -f examples/grafana/docker-compose.yml up -d loki
LOKI_URL=http://localhost:3100 npm test
```

## Pull requests

Keep one topic per pull request and make sure `npm run check` passes. `main` accepts changes only through pull requests, and a pull request can be merged only when CI passes. Versions follow [semver](https://semver.org).

To bring your branch up to date, rebase it on `main` (on GitHub: **Update with rebase**), do not merge `main` into it. The rules for `Co-authored-by` lines are in [AGENTS.md](AGENTS.md#commits-and-co-authors).

## Releasing

Maintainers release in two steps:

1. A pull request sets the new `version` in `package.json` (and `package-lock.json`), and moves the `Unreleased` entries of `CHANGELOG.md` under that version with the date.
2. After it is merged, push a tag for that version on `main`:

   ```sh
   git switch main && git pull --ff-only
   git tag v0.1.2 && git push origin v0.1.2
   ```

The [Release workflow](.github/workflows/release.yml) checks that the tag is on `main` and matches `package.json`, runs `npm run check`, and stages the version on npm with [trusted publishing](https://docs.npmjs.com/trusted-publishers): no npm token, and npm shows where the package was built. Nobody publishes from their own machine.

3. A maintainer opens the package on npmjs.com, checks the staged version and approves it with their 2FA. Only then can people install it. A staged version that is wrong is rejected, and nothing is published.
4. The workflow also drafts a GitHub release with that version's changelog. Once the version is live on npm, open **Releases**, check the draft and publish it: people who watch the releases, and Dependabot pull requests, get these notes. If the version was rejected, delete the draft.
