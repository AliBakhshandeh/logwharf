---
title: "0003. Browser logs go through a route of the app"
sidebar:
  order: 3
---
Status: accepted · 2026-12-16

## Before

Browser errors stayed in the user's console. Sending them straight to Loki would need Loki credentials in the browser bundle, readable by anyone.

## Decision

The browser sends each line to a route of the app (`clientLogs.path`) with `sendBeacon`, falling back to `fetch` with `keepalive`. The route, `createClientLogHandler`, bounds the input and writes it to the server log, which then goes to Loki like any server line.

## After

No credentials in the browser, and one log for both sides. Because the route is public, it limits body size, fields, depth and request rate, and a browser cannot set `service`, `time` or `source`. Apps without a server of their own need a backend for this route.
