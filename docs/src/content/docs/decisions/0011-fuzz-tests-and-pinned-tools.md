---
title: "0011. Fuzz tests, and CI tools pinned by hash"
sidebar:
  order: 11
---
Status: accepted · 2026-12-24

## Before

- The tests covered inputs that someone thought of. Redaction, the browser log route and "logging never throws" must hold for any input.
- CI installed miniflare, and the release workflow installed the npm that publishes, by version only. Nothing in the repository checked that the bytes were the same as before.

## Decision

- **fast-check, a dev dependency.** `test/fuzz.test.ts` states rules, and fast-check makes up the input and shrinks a failure to a small one. It runs with the other tests on every pull request. We did not take a coverage-guided fuzzer such as Jazzer.js: it needs its own long-running job.
- **miniflare has its own lockfile** in `test/runtimes/workers/`, installed with `npm ci`. It is still not a dev dependency of the package.
- **The release workflow downloads the npm tarball and checks its sha512.** We did not take a lockfile here: it lists the packages bundled inside npm, and their advisories, which only a new npm release can fix, would show up as ours.

## After

- Users see no change: nothing here is in the published package.
- A fuzz test can fail on a pull request that did not cause the bug, because the input is random. The failure prints the seed and the input.
- To change the npm version, change its version and its hash in `release.yml` together. Dependabot does not do it.
