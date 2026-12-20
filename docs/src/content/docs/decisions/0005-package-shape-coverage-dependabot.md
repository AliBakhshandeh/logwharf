---
title: "0005. Check the package shape and coverage, and update dependencies with Dependabot"
sidebar:
  order: 5
---
Status: accepted · 2026-12-20

## Before

CI built the package but never checked what users install: a wrong path in `exports` or a type file that does not resolve would only show up in a user's app. Nothing failed when new code had no tests. Dependencies and GitHub Actions were updated by hand, and the workflows used action tags such as `@v7`, which can be moved to other code.

## Decision

`npm run check` now also runs:

- `npm run test:coverage`: the tests with Node's built-in coverage, so no extra tool. It fails under 95% of lines, 85% of branches or 85% of functions in `src/`. Coverage was 98.6%, 91.9% and 92.1% when this was set, so the thresholds leave room for a small change but catch a file with no tests.
- `npm run lint:package`: [publint](https://publint.dev) checks `package.json` and the packed files, and [Are the types wrong?](https://arethetypeswrong.github.io) (`attw`) checks that every entry point resolves, with its types, in Node and in bundlers. It uses the `esm-only` profile, because the package is ESM only and does not support `require` or the old `node10` resolution.

Dependabot opens a pull request each week for the package's dependencies, the docs site's dependencies and the GitHub Actions, with the updates of each grouped into one pull request. Security updates and alerts are on in the repository settings. The workflows pin each action to a commit SHA, with the version in a comment, and Dependabot updates both.

## After

A broken `exports` map, a missing type file or a drop in coverage fails CI. Contributors who add code without tests may need to add some to pass. Dependency pull requests arrive each week and still go through CI and review before a merge.
