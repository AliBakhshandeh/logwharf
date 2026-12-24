---
title: "0012. Redact URL credentials up to the last @"
sidebar:
  order: 12
---
Status: accepted · 2026-12-24

## Before

Redaction looked for credentials up to the first `@`, and only without `/`, `?` or `#`. A connection string written by hand often holds these characters unencoded, so `postgres://user:p#ss@host` was logged in full.

## Decision

Credentials run from `://` to the last `@` before a space or a quote. A URL that starts with a plain host is left alone: `://host` followed by `/`, `?` or `#`, and also `host:port` for `http` and `ws`.

We did not redact up to the last `@` in every URL. Stacks are full of paths such as `/@vite/client` and `/pkg@1.2.3/`, and without the host and path `createStackMapper` cannot map a frame.

## After

- Passwords with special characters no longer reach the log.
- Sometimes more than the password is hidden: `postgres://host:5432/db?email=a@b` loses its host.
- A password that looks like a port and a path is still missed for `http` and `ws`: `https://user:12/3@host`. So is a secret without a colon before its `/`: `redis://abc/def@host`.
