import assert from "node:assert/strict";
import { test } from "node:test";
import { configureLogger, logger } from "../src/index.ts";
import { captureLogs } from "../src/testing.ts";

function pay(amount: number) {
  if (amount <= 0) logger.child({ module: "pay" }).warn({ amount, token: "SECRET" }, "refused amount");
}

test("captures what the shared logger writes, redacted and with the context", () => {
  configureLogger({ service: "shop", level: "error" }, { context: () => ({ release: "1.0.0" }) });
  const logs = captureLogs();
  pay(0);
  logs.restore();
  assert.equal(logs.lines.length, 1);
  assert.deepEqual(logs.lines[0] && [logs.lines[0].level, logs.lines[0].msg, logs.lines[0].service], ["warn", "refused amount", "shop"]);
  assert.deepEqual(logs.lines[0] && [logs.lines[0].module, logs.lines[0].token, logs.lines[0].release], ["pay", "[REDACTED]", "1.0.0"]);
});

test("takes a level, and restore puts the logger back", () => {
  configureLogger({ level: "error" });
  const outer = captureLogs({ level: "warn" });
  const inner = captureLogs();
  logger.info("inner only");
  inner.restore();
  logger.info("not captured");
  logger.warn("captured");
  outer.restore();
  assert.deepEqual([inner.lines.map((line) => line.msg), outer.lines.map((line) => line.msg)], [["inner only"], ["captured"]]);
});

test("a field of a child logger wins over the same field of the context, as in the real line", () => {
  configureLogger({ service: "shop" }, { context: () => ({ requestId: "context", service: "context" }) });
  const logs = captureLogs();
  logger.child({ requestId: "child" }).info("m");
  logger.info("without a child");
  logs.restore();
  assert.deepEqual(logs.lines.map((line) => [line.requestId, line.service]), [["child", "shop"], ["context", "shop"]]);
});
