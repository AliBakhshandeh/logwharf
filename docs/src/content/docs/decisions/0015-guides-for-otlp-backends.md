---
title: "0015. A guide, not a module, for each OTLP backend"
sidebar:
  order: 15
---
Status: accepted · 2026-12-29

## Before

- `logwharf/otlp` could reach Sentry, SigNoz and Axiom, but nobody had tried it, and each app had to find the endpoint and the headers.
- The reference named Datadog and New Relic as backends. Their documentation asks for protobuf, and the stream sends JSON.

## Decision

- **Sentry, SigNoz and Axiom get a guide with a setup to copy**, not `logwharf/sentry` and so on. Each one is a URL and one or two headers on `createOtlpStream`: a module would add an entry to keep, and nothing to its behavior. [PostHog](/logwharf/decisions/0014-posthog-over-otlp/) keeps its module.
- **The guides turn `flattenAttributes` on.** Sentry's Relay 26.4.0 empties objects nested more than one level, and SigNoz stores a nested object as one JSON text. The default stays `false`, for the reason in 0014.
- **No protobuf.** It needs a dependency or an encoder of our own. For Datadog and New Relic, a Collector translates.
- **Sentry covers Logs only.** Issues need stack parsing and grouping, which the Sentry SDK does.

## After

- Three guides, and no new code or dependency.
- The Sentry setup was tested against a real Relay with a stand-in for the rest of Sentry, and the SigNoz setup against its real collector and ClickHouse. Axiom has no local version, so its guide follows the documentation only.
- These tests were run by hand. CI does not run them, so a change on the side of a service is not noticed here.
