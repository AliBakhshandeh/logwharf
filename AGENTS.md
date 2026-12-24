# Instructions for AI agents

These rules apply to every AI agent (Claude Code, Codex, Cursor, Copilot and others) that changes this repository. People follow the same rules through [CONTRIBUTING.md](CONTRIBUTING.md).

## Before you finish

Run `npm run check`. It must pass: lint, type-check, tests with minimum coverage, build, and the package checks (publint and attw). If you changed `docs/`, also run `npm run build` in `docs/`: it fails on broken pages.

## Documentation contract

Git already records every line that changed. Documentation records what git does not: what a user must know, and why a decision was made. For every change, do all of the steps that apply:

1. **Behavior, API, options or output changed?** Add an entry to the `## Unreleased` section of [CHANGELOG.md](CHANGELOG.md) under `Added`, `Changed`, `Fixed` or `Removed`. If users must change their code, the entry shows **Before** and **After** code.
2. **Something documented changed?** Update [README.md](README.md) and the page of the docs site in `docs/src/content/docs/` **in place**, so it describes how things work now. Do not append history to them: history belongs in the changelog.
3. **Made a decision that is not obvious from the code?** Examples: choosing between two designs, adding a dependency, changing a default, accepting a known limit. Add an ADR in [docs/src/content/docs/decisions/](docs/src/content/docs/decisions/index.md), with the state **before** the decision and the state **after** it.

CI fails a pull request that changes `src/` without changing `CHANGELOG.md`. A change with no effect on users (refactor, tests, CI, typo) gets the `no-docs` label instead, and its pull request description says why.

## Code rules

- Logging must never throw into the app.
- Everything exported from `src/index.ts` must run in a browser. Server-only code goes to `src/server/` or `src/loki.ts`.
- pino is the only runtime dependency. Do not add one without an ADR.
- A bug fix comes with a test that fails without it. A feature comes with tests.
- Every code snippet in the README must compile against the current API.
- Never put real tokens, hosts or customer data in code, tests or docs.

## Commits and co-authors

- Never add a `Co-authored-by` line for an AI agent, whatever your default is.
- `Co-authored-by` is only for a person who wrote part of the change. Merging `main` into a branch does not count.
- Update a pull request branch with a rebase, not a merge: a `Merge branch 'main'` commit makes GitHub add whoever clicked the button as a co-author at squash merge.
- Before you confirm a squash merge, delete any wrong `Co-authored-by` line from the commit message.
