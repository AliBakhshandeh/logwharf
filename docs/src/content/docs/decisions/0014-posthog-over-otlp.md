---
title: "0014. PostHog Logs over OTLP, and stdout as an option"
sidebar:
  order: 14
---
Status: accepted · 2026-12-29

## Before

- PostHog Logs takes OTLP, so `createOtlpStream` could reach it, but each app had to find the path and the header, and nested fields such as `error.message` arrived as nested values instead of plain attributes to filter on.
- Every server line went to stdout, also when a stream already stored it.

## Decision

- **`logwharf/posthog` is a thin layer over `logwharf/otlp`**: it sets the endpoint, the header and the resource. No second queue, and no dependency on `posthog-node`.
- **Dotted keys are an option of the OTLP stream**, `flattenAttributes`, off by default: other backends read nested attributes, and turning it on for them would rename their fields.
- **The browser does not send to PostHog itself**, through `posthog-js` or otherwise. Its lines go through the route, as in [0003](/logwharf/decisions/0003-browser-logs-go-through-the-app/), with the same redaction and limits. An app that runs `posthog-js` adds the person and session ids with `context`.
- **`host` has no default**: it decides in which region the logs are stored.
- **`stdout: false` is in the options next to `streams`**, not in the config that the browser shares. It is ignored when there is no stream, so an app without a key does not lose its log.

## After

- One more entry, `logwharf/posthog`. The browser bundle does not change.
- With `stdout: false`, a crash loses the lines that were not sent yet. This gives up what [0013](/logwharf/decisions/0013-write-stdout-synchronously/) protects, so it is off unless asked for.
- The tests run against a local server that answers like PostHog, not against PostHog itself.
