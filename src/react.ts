"use client";

import { useState, type ReactNode } from "react";
import { configureLogger } from "./global.ts";
import type { CreateLoggerOptions } from "./logger.ts";
import type { LoggerConfigInput } from "./types.ts";

/**
 * Configures the shared `logger` in the browser before any child renders. Put it at the root of the app.
 * It does nothing during server rendering: configure the server with `configureLogger` at startup.
 * The config and `context` are read once; changing them later has no effect. `context` itself runs for every line.
 */
export function LogwharfProvider({
  config,
  context,
  children,
}: {
  config: LoggerConfigInput;
  context?: CreateLoggerOptions["context"];
  children?: ReactNode;
}): ReactNode {
  useState(() => {
    if (typeof window !== "undefined") configureLogger(config, { context });
  });
  return children;
}
