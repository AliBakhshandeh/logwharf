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

test("adds the context fields on an edge runtime too", (t) => {
  t.mock.method(console, "log", () => {});
  const lines: string[] = [];
  const logger = createLogger(defineLoggerConfig(), {
    streams: [{ write: (line) => void lines.push(line) }],
    context: () => ({ requestId: "r9" }),
  });
  logger.error({ msg: "m" });
  assert.equal(JSON.parse(lines[0] ?? "null").requestId, "r9");
  logger.child({ requestId: "child" }).error({ msg: "m" });
  assert.equal(JSON.parse(lines[1] ?? "null").requestId, "child");
});

test("a stream that throws does not keep the line from the other streams", (t) => {
  t.mock.method(console, "log", () => {});
  const lines: string[] = [];
  const failingStream = {
    write: () => {
      throw new Error("bad stream");
    },
  };
  const logger = createLogger(defineLoggerConfig(), { streams: [failingStream, { write: (line) => void lines.push(line) }] });
  assert.doesNotThrow(() => logger.error("m"));
  assert.equal(JSON.parse(lines[0] ?? "null").msg, "m");
});

test("stdout: false keeps the line out of console.log on an edge runtime, unless there is no stream", (t) => {
  const log = t.mock.method(console, "log", () => {});
  const lines: string[] = [];
  createLogger(defineLoggerConfig(), { stdout: false, streams: [{ write: (line) => void lines.push(line) }] }).error("m");
  assert.deepEqual([lines.length, log.mock.callCount()], [1, 0]);
  createLogger(defineLoggerConfig(), { stdout: false }).error("m");
  assert.equal(log.mock.callCount(), 1);
});
