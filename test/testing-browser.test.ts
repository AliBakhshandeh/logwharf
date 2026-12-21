import "./browser-build.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

const { configureLogger, logger } = await import("../src/index.ts");
const { captureLogs } = await import("../src/testing.ts");

test("captures with pino's browser build too, as browser test runners load it", () => {
  configureLogger({ service: "web" }, { context: () => ({ route: "/cart" }) });
  const logs = captureLogs();
  logger.child({ step: 2 }).error({ password: "p" }, "pay failed");
  logs.restore();
  const [line] = logs.lines;
  assert.deepEqual(line && [line.level, line.msg, line.service, line.route, line.step, line.password], ["error", "pay failed", "web", "/cart", 2, "[REDACTED]"]);
});
