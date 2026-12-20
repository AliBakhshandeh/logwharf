---
title: "0004. Lint with Biome, and block merges that fail CI"
sidebar:
  order: 4
---
Status: accepted · 2026-12-20

## Before

CI ran the type-check, the tests and the build, but nothing linted the code, and a pull request could be merged into `main` while CI failed.

## Decision

Lint with [Biome](https://biomejs.dev), a dev dependency only: one binary, no plugins, and fast enough to run on every save. It runs its recommended rules, and warnings fail too (`--error-on-warnings`), so they do not pile up. Tests may use `any` and `!`. The formatter is off, so adding the linter did not rewrite every file.

`npm run check` runs the linter first, and CI runs `npm run check`. A ruleset on `main` requires a pull request and passing checks before a merge.

## After

Lint problems fail CI, and a failing pull request cannot be merged. ESLint would offer more rules and plugins, at the cost of several dependencies and a larger config. Code style is still kept by `.editorconfig` and review, not by a tool.
