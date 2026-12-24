---
title: "0013. Write to stdout synchronously"
sidebar:
  order: 13
---
Status: accepted · 2026-12-24

## Before

The server logger used `pino.destination(1)`, which writes in the background. Two things went wrong:

- A process that was killed, for example for using too much memory, lost the lines still waiting: 49 of 50 in a test that logs 50 lines and is killed at once. The docs said that a crash loses nothing.
- `logger.fatal` and `process.exit` write what is waiting at once, and could overtake a line already on its way. The last lines before a crash, the ones that matter most, came out of order.

## Decision

Lines go to stdout with `sync: true`: the log call returns when the line is written. `console.log` does the same for files, and for pipes on Linux.

Not taken: an option to choose. The default would still have to be the safe one, and nobody has asked for the other.

## After

- Lines are complete and in order, however the process ends.
- A log call waits for a slow reader of stdout. Before, the lines piled up in memory instead.
- The cost per line on one machine, 100,000 short lines: 2.5 µs instead of 4.1 µs to a file, 6.9 µs instead of 4.1 µs to a pipe.
