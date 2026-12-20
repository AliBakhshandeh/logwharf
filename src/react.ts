"use client";

import { useState, type ReactNode } from "react";
import { configureLogger } from "./global.ts";
import type { LoggerConfigInput } from "./types.ts";

/**
 * Configures the shared `logger` in the browser before any child renders. Put it at the root of the app.
 * It does nothing during server rendering: configure the server with `configureLogger` at startup.
 * The config is read once; changing the prop later has no effect.
 */
export function LogwharfProvider({ config, children }: { config: LoggerConfigInput; children?: ReactNode }): ReactNode {
  useState(() => {
    if (typeof window !== "undefined") configureLogger(config);
  });
  return children;
}
