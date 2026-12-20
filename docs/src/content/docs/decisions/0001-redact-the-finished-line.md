---
title: "0001. Redact the finished JSON line"
sidebar:
  order: 1
---
Status: accepted · 2026-12-16

## Before

Redaction used pino's `redact` paths: a fixed list of key paths up to three levels deep. Keys four levels deep, keys in another letter case (`Authorization`), tokens inside URLs, and the browser payload sent to the server were not covered.

## Decision

Redact the finished JSON line instead, in one function used by the server (pino's `streamWrite` hook), the browser writer and the edge writer. A cheap regular expression first checks whether the line has a sensitive key at all; only then is the line parsed and rewritten. URL parameters and credentials in URLs are replaced with a regular expression.

Not taken: more pino paths, which cannot express "any depth" or "any case"; a recursive walk over the log arguments, which misses child bindings.

## After

Any depth, any case, child bindings and URLs are covered, and nothing leaves the browser unredacted. A line with a sensitive key is parsed and serialized once more. A secret inside a JSON string that is logged as one value is still not found; the README says so.
