import assert from "node:assert/strict";
import { test } from "node:test";
import { configureLogger, getLoggerConfig, logger } from "../src/index.ts";
import { createClientLogHandler } from "../src/server/index.ts";

function capture() {
  const lines: string[] = [];
  return { lines, streams: [{ write: (line: string) => void lines.push(line) }], last: () => JSON.parse(lines.at(-1) ?? "null") };
}

test("uses the defaults until it is configured", () => {
  assert.equal(getLoggerConfig().service, "app");
  assert.equal(logger.level, "error");
});

test("follows the last configureLogger call", () => {
  const first = capture();
  configureLogger({ service: "shop", level: "info" }, { streams: first.streams });
  logger.info({ msg: "one" });
  assert.deepEqual([first.last().service, first.last().msg], ["shop", "one"]);

  const second = capture();
  configureLogger({ service: "shop-2", level: "warn" }, { streams: second.streams });
  logger.info({ msg: "hidden" });
  logger.warn({ msg: "two" });
  assert.equal(second.lines.length, 1);
  assert.equal(second.last().service, "shop-2");
  assert.equal(first.lines.length, 1);
});

test("behaves like a pino logger", () => {
  const { streams, last } = capture();
  configureLogger({ service: "shop", level: "info" }, { streams });
  const { info } = logger;
  info({ msg: "detached call" });
  assert.equal(last().msg, "detached call");
  logger.child({ requestId: "r1" }).info({ msg: "child" });
  assert.equal(last().requestId, "r1");
  assert.ok(logger.isLevelEnabled("info"));
  logger.level = "error";
  assert.equal(logger.isLevelEnabled("info"), false);
});

test("every copy of the package shares the configuration", async () => {
  const { streams, last } = capture();
  configureLogger({ service: "shared" }, { streams });
  // A second module instance, as a bundler that loads the package twice would create.
  const copy: typeof import("../src/index.ts") = await import(`../src/index.ts?copy=${Date.now()}`);
  assert.equal(copy.getLoggerConfig().service, "shared");
  copy.logger.error({ msg: "from the copy" });
  assert.equal(last().msg, "from the copy");
});

test("the route handler uses the shared logger and its configuration, read at the first request", async () => {
  const handler = createClientLogHandler();
  const { streams, last } = capture();
  configureLogger({ service: "shop", level: "info", clientLogs: { limits: { maxMsgLength: 3 } } }, { streams });

  const response = await handler(new Request("https://h.test/api/client-logs", { method: "POST", body: '{"level":"warn","msg":"hello"}' }));
  assert.equal(response.status, 200);
  assert.deepEqual([last().service, last().msg, last().source], ["shop", "[client] hel", "browser"]);
});
