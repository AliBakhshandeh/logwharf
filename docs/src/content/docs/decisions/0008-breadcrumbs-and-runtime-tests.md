---
title: "0008. Breadcrumbs, and tests on other runtimes"
sidebar:
  order: 8
---
Status: accepted · 2026-12-21

## Before

- An error line said what failed, not what the user did before it. Lowering `level` to `info` shows that, but sends every `info` line of every user.
- The docs said logwharf works on edge runtimes such as Cloudflare Workers, but CI tested Node.js only. Deno and Bun were never run.

## Decision

- **`clientLogs.breadcrumbs`, a number, `0` by default.** Off unless the app turns it on, like `captureErrors`. On, the browser logger takes every level and its writer keeps the last lines below `error` in memory, printing and sending only those at or above `level`. The next `error` or `fatal` line that is sent carries them, and the list starts again, so one trail is not sent twice.
- **No new route code.** Breadcrumbs are a field of the line, so the route's limits (`maxArrayItems`, `maxDepth`, `maxBodyBytes`) and its redaction already bound them.
- **One scenario, four runtimes.** `test/runtimes/scenario.ts` logs a server line and posts browser lines to the route, with `allowedOrigins`. Node.js, Deno and Bun run it from source; workerd runs it bundled with the conditions Wrangler uses, so pino resolves to the build a real Worker gets.
- **miniflare is installed in CI only**, with `--no-save` and a fixed version. It downloads workerd, which nobody else needs for `npm ci`.

## After

- Apps that turn on breadcrumbs see the steps before an error. Others see no change.
- A change that breaks Deno, Bun or Workers fails the `runtimes` CI job.
