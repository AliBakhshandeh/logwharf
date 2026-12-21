---
title: "0007. Browser context, allowed origins, offline queue and sampling"
sidebar:
  order: 7
---
Status: accepted · 2026-12-21

## Before

- `context` worked on the server and the edge only, so a browser line could not say which release or user it came from.
- Any site could make its visitors' browsers post to the route.
- A line that could not be sent, offline or after a failed request, was lost.
- Every line of an enabled level was sent, which is a lot of traffic for `info` in a busy app.
- Browser tests ran in Node with a fake `window` and a fake `sendBeacon`.

## Decision

- **Values go in the config, functions in the options.** `allowedOrigins`, `offlineQueue` and `sampleRates` are plain values, so they live in `clientLogs` next to the other limits and can come from the same config on both sides. `context` is a function, so it stays in the second argument of `configureLogger`, and `LogwharfProvider` gets a `context` prop.
- **`allowedOrigins` defaults to `"*"`.** "Same site only" would need the public address of the app, which a server behind a proxy often does not see; a wrong guess would drop every browser line. The docs tell production apps to set it. A request without `Origin` is accepted, because it does not come from a page and a page check cannot stop it.
- **The offline queue is in memory, 20 lines by default.** Lines held when the page closes are lost; `localStorage` would keep them, but it is synchronous, shared between tabs and can be full. Sent-late lines carry `delayedMs`, because the route writes its own `time`.
- **Sampling per level, before the rate limit,** with `Math.random`. A level that is not listed sends everything, so `error` is never sampled unless asked.
- **A real browser test with Playwright and esbuild**, both dev dependencies. It runs in its own CI job, not in `npm run check`, because it needs a downloaded browser.

## After

- Browser lines can carry the release and the user, and held-back or late lines are marked (`dropped`, `delayedMs`).
- Apps that set `allowedOrigins` stop other sites from writing to their log.
- `npm ci` installs two more dev dependencies; CI downloads Chromium for the browser job.
