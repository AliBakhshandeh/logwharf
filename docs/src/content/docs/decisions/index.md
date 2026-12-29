---
title: Decisions
description: Records of the decisions that are not obvious from the code.
sidebar:
  order: 0
  label: Overview
---

Each file records one decision that is not obvious from the code: what was there before, what we chose, and what it costs. They are numbered and never rewritten. If a decision changes, a new record replaces the old one, and the old one gets `Status: replaced by NNNN`.

| | Decision |
|---|---|
| [0001](/logwharf/decisions/0001-redact-the-finished-line/) | Redact the finished JSON line |
| [0002](/logwharf/decisions/0002-shared-logger-on-globalthis/) | Keep the shared logger on `globalThis` |
| [0003](/logwharf/decisions/0003-browser-logs-go-through-the-app/) | Browser logs go through a route of the app |
| [0004](/logwharf/decisions/0004-lint-with-biome/) | Lint with Biome, and block merges that fail CI |
| [0005](/logwharf/decisions/0005-package-shape-coverage-dependabot/) | Check the package shape and coverage, and update dependencies with Dependabot |
| [0006](/logwharf/decisions/0006-uncaught-errors-and-context/) | Capture uncaught browser errors only on request, limit the browser, and add context with a function |
| [0007](/logwharf/decisions/0007-browser-context-origins-offline-sampling/) | Browser context, allowed origins, offline queue and sampling |
| [0008](/logwharf/decisions/0008-breadcrumbs-and-runtime-tests/) | Breadcrumbs, and tests on other runtimes |
| [0009](/logwharf/decisions/0009-node-otlp-testing/) | Request logs, source maps, OTLP, a test helper and a bundle budget |
| [0010](/logwharf/decisions/0010-road-to-1-0-0/) | The road to 1.0.0 |
| [0011](/logwharf/decisions/0011-fuzz-tests-and-pinned-tools/) | Fuzz tests, and CI tools pinned by hash |
| [0012](/logwharf/decisions/0012-credentials-up-to-the-last-at/) | Redact URL credentials up to the last `@` |
| [0013](/logwharf/decisions/0013-write-stdout-synchronously/) | Write to stdout synchronously |
| [0014](/logwharf/decisions/0014-posthog-over-otlp/) | PostHog Logs over OTLP, and stdout as an option |
| [0015](/logwharf/decisions/0015-guides-for-otlp-backends/) | A guide, not a module, for each OTLP backend |

## Template

Add `docs/src/content/docs/decisions/NNNN-short-title.md` with the next number, and a row in the table above:

```md
---
title: "NNNN. Title"
sidebar:
  order: NNNN
---
Status: accepted · YYYY-MM-DD

## Before

How things worked, and the problem.

## Decision

What we do now, and the options we did not take.

## After

What changes for users and contributors, and what it costs.
```
