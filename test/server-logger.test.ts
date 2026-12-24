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

test("adds the context fields to every line, after the call's own fields and before redaction", () => {
  const lines: string[] = [];
  let requestId = "r1";
  const logger = createLogger(defineLoggerConfig({ service: "shop" }), {
    streams: [{ write: (line) => void lines.push(line) }],
    context: () => ({ requestId, trace_id: "t1", token: "secret" }),
  });
  const last = () => JSON.parse(lines.at(-1) ?? "null");

  logger.error({ msg: "a" });
  assert.deepEqual([last().requestId, last().trace_id, last().token], ["r1", "t1", "[REDACTED]"]);
  requestId = "r2";
  logger.error({ msg: "b", trace_id: "own" });
  assert.deepEqual([last().requestId, last().trace_id], ["r2", "own"]);
  logger.child({ requestId: "child" }).error({ msg: "c" });
  assert.equal(lines.at(-1)?.match(/"requestId"/g)?.length, 1);
  assert.equal(last().requestId, "child");
});

test("writes the line without the context when the context function throws", () => {
  const lines: string[] = [];
  const logger = createLogger(defineLoggerConfig(), {
    streams: [{ write: (line) => void lines.push(line) }],
    context: () => {
      throw new Error("no store");
    },
  });
  logger.error({ msg: "still here" });
  assert.equal(JSON.parse(lines[0] ?? "null").msg, "still here");
});

test("never throws when a stream or a getter throws, and still writes to the other streams", () => {
  const lines: string[] = [];
  const failingStream = {
    write: () => {
      throw new Error("bad stream");
    },
  };
  const logger = createLogger(defineLoggerConfig(), { streams: [failingStream, { write: (line) => void lines.push(line) }, failingStream] });
  assert.doesNotThrow(() => logger.error("first"));
  assert.doesNotThrow(() => logger.child({ requestId: "r1" }).fatal("second"));
  assert.deepEqual(lines.map((line) => JSON.parse(line).msg), ["first", "second"]);

  const fieldsWithFailingGetter = {
    get orderId() {
      throw new Error("bad getter");
    },
  };
  assert.doesNotThrow(() => logger.error(fieldsWithFailingGetter, "third"));
});
