import "./browser-build.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

const { createLogger, defineLoggerConfig } = await import("../src/index.ts");

test("writes the same JSON line on an edge runtime (pino browser build, no window)", (t) => {
  const log = t.mock.method(console, "log", () => {});
  const lines: string[] = [];
  const logger = createLogger(defineLoggerConfig({ service: "shop" }), { streams: [{ write: (line) => void lines.push(line) }] });
  logger.child({ requestId: "r1" }).error({ msg: "m", token: "t" });

  const line = JSON.parse(lines[0] ?? "null");
  assert.deepEqual([line.level, line.service, line.msg, line.token, line.requestId], ["error", "shop", "m", "[REDACTED]", "r1"]);
  assert.equal(typeof line.time, "number");
  assert.equal(log.mock.calls[0]?.arguments[0], lines[0]);
});
