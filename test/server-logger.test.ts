import assert from "node:assert/strict";
import { test } from "node:test";
import { createLogger, defineLoggerConfig } from "../src/index.ts";

function setup() {
  const lines: string[] = [];
  const logger = createLogger(defineLoggerConfig({ service: "shop", level: "warn" }), { streams: [{ write: (line) => void lines.push(line) }] });
  return { logger, lines, last: () => JSON.parse(lines.at(-1) ?? "null") };
}

test("writes service, level name and fields, and filters by level", () => {
  const { logger, lines, last } = setup();
  logger.info({ msg: "hidden" });
  assert.equal(lines.length, 0);
  logger.warn({ msg: "shown", orderId: 7 });
  assert.equal(last().level, "warn");
  assert.equal(last().service, "shop");
  assert.equal(last().orderId, 7);
});

test("redacts fields and child bindings", () => {
  const { logger, last } = setup();
  logger.child({ token: "t", requestId: "r1" }).error({ msg: "x", headers: { Cookie: "sid=1" } });
  assert.equal(last().token, "[REDACTED]");
  assert.equal(last().headers.Cookie, "[REDACTED]");
  assert.equal(last().requestId, "r1");
});

test("accepts circular objects and BigInt", () => {
  const { logger, last } = setup();
  const value: Record<string, unknown> = { msg: "c", big: 1n };
  value.self = value;
  logger.error(value);
  assert.equal(last().msg, "c");
});
